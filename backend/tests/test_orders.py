import hashlib
import hmac
import json
from copy import deepcopy
from time import time

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from pymongo import ReturnDocument

from lib.auth import get_current_buyer
from models.catalog import OrderCreate
from routers import orders as orders_router
from server import app

BUYER = {"id": "buyer_01", "email": "mina@example.com", "role": "buyer"}


class MemoryProducts:
    def __init__(self, products):
        self.documents = {product["id"]: deepcopy(product) for product in products}

    async def find_one_and_update(self, query, update, return_document):
        product = self.documents.get(query["id"])
        quantity = -update["$inc"]["stock"]
        if (
            product is None
            or product.get("active", True) is False
            or product["stock"] < quantity
        ):
            return None
        product["stock"] -= quantity
        return deepcopy(product)

    async def update_one(self, query, update):
        self.documents[query["id"]]["stock"] += update["$inc"]["stock"]


class MemoryOrders:
    def __init__(self):
        self.documents = []

    async def insert_one(self, document):
        self.documents.append(deepcopy(document))

    async def find_one(self, query):
        return next(
            (
                deepcopy(document)
                for document in self.documents
                if all(document.get(key) == value for key, value in query.items())
            ),
            None,
        )

    async def find_one_and_update(self, query, update, return_document):
        for document in self.documents:
            if all(document.get(key) == value for key, value in query.items()):
                before = deepcopy(document)
                document.update(update["$set"])
                return (
                    deepcopy(document)
                    if return_document == ReturnDocument.AFTER
                    else before
                )
        return None

    async def update_one(self, query, update):
        for document in self.documents:
            if all(document.get(key) == value for key, value in query.items()):
                document.update(update["$set"])
                return

    async def delete_one(self, query):
        self.documents = [
            document
            for document in self.documents
            if not all(document.get(key) == value for key, value in query.items())
        ]


class MemoryDatabase:
    def __init__(self, products):
        self.products = MemoryProducts(products)
        self.orders = MemoryOrders()


@pytest.fixture
def products():
    return [
        {
            "id": "prod_01",
            "title": "Torus Hollow Vessel",
            "price": 20.0,
            "image": "https://example.test/vessel.jpg",
            "stock": 5,
        },
        {
            "id": "prod_02",
            "title": "Unavailable Vessel",
            "price": 80.0,
            "image": "https://example.test/unavailable.jpg",
            "stock": 0,
        },
    ]


@pytest.fixture
def database(monkeypatch, products):
    database = MemoryDatabase(products)
    monkeypatch.setattr(orders_router, "db", database)
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_placeholder")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_test_placeholder")

    async def create_session(order_id, total_amount, email, frontend_url):
        return {
            "id": f"cs_test_{order_id}",
            "url": "https://checkout.stripe.test/session",
        }

    async def expire_session(session_id):
        return {"id": session_id, "status": "expired"}

    monkeypatch.setattr(orders_router, "create_checkout_session", create_session)
    monkeypatch.setattr(orders_router, "expire_checkout_session", expire_session)
    app.dependency_overrides[get_current_buyer] = lambda: BUYER
    yield database
    app.dependency_overrides.pop(get_current_buyer, None)


def order_payload(items, promo_code=None):
    return OrderCreate(
        items=items,
        shipping_details={
            "name": "Mina Ito",
            "email": "mina@example.com",
            "address": "14 Cedar Lane",
            "city": "Brooklyn, NY",
            "shipping_method": "standard",
        },
        promo_code=promo_code,
    )


@pytest.mark.asyncio
async def test_order_uses_catalog_prices_and_reserves_stock(database):
    order = await orders_router.create_order(
        order_payload(
            [{"product_id": "prod_01", "quantity": 2}],
            promo_code="atelier10",
        ),
        BUYER,
    )

    assert order.checkout_url == "https://checkout.stripe.test/session"
    assert database.orders.documents[0]["total_amount"] == 56.97
    assert database.orders.documents[0]["status"] == "pending_payment"
    assert database.products.documents["prod_01"]["stock"] == 3
    assert database.orders.documents[0]["items"][0]["unit_price"] == 20.0
    assert database.orders.documents[0]["promo_code"] == "ATELIER10"


@pytest.mark.asyncio
async def test_insufficient_stock_rolls_back_prior_reservations(database):
    with pytest.raises(HTTPException) as error:
        await orders_router.create_order(
            order_payload(
                [
                    {"product_id": "prod_01", "quantity": 2},
                    {"product_id": "prod_02", "quantity": 1},
                ]
            ),
            BUYER,
        )

    assert error.value.status_code == 409
    assert database.products.documents["prod_01"]["stock"] == 5
    assert database.orders.documents == []


@pytest.mark.asyncio
async def test_paused_listing_cannot_be_purchased(database):
    database.products.documents["prod_01"]["active"] = False

    with pytest.raises(HTTPException) as error:
        await orders_router.create_order(
            order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
        )

    assert error.value.status_code == 409
    assert database.products.documents["prod_01"]["stock"] == 5
    assert database.orders.documents == []


def test_order_rejects_duplicate_product_lines():
    with pytest.raises(ValidationError):
        order_payload(
            [
                {"product_id": "prod_01", "quantity": 1},
                {"product_id": "prod_01", "quantity": 2},
            ]
        )


def test_order_rejects_client_supplied_prices_and_totals():
    with pytest.raises(ValidationError):
        OrderCreate(
            **{
                **order_payload(
                    [{"product_id": "prod_01", "quantity": 1}]
                ).model_dump(),
                "total_amount": 0,
            }
        )

    with pytest.raises(ValidationError):
        OrderCreate(
            **{
                **order_payload(
                    [{"product_id": "prod_01", "quantity": 1}]
                ).model_dump(),
                "items": [
                    {
                        "product_id": "prod_01",
                        "quantity": 1,
                        "unit_price": 0,
                    }
                ],
            }
        )


def test_buyer_order_summary_shows_per_seller_tracking_after_payment():
    pending = {
        "status": "pending_payment",
        "payment_status": "pending_payment",
        "items": [
            {"seller_id": "seller_one", "seller_name": "Quiet Form Studio"}
        ],
    }
    paid = {
        **pending,
        "status": "shipped",
        "payment_status": "paid",
        "seller_fulfillment": {
            "seller_one": {"status": "shipped", "tracking_number": "TRACK-123"}
        },
    }

    assert orders_router._buyer_fulfillments(pending) == []
    assert orders_router._buyer_fulfillments(paid)[0].model_dump() == {
        "seller_name": "Quiet Form Studio",
        "status": "shipped",
        "tracking_number": "TRACK-123",
    }


@pytest.mark.asyncio
async def test_order_lookup_does_not_return_shipping_details(database):
    created = await orders_router.create_order(
        order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
    )

    lookup = await orders_router.get_order(created.order_id, BUYER)

    assert lookup.order_id == created.order_id
    assert not hasattr(lookup, "shipping_details")
    assert lookup.items[0].title == "Torus Hollow Vessel"
    with pytest.raises(HTTPException) as error:
        await orders_router.get_order(
            created.order_id,
            {"id": "different_buyer", "email": "other@example.com"},
        )
    assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_order_identity_and_checkout_email_come_from_buyer_account(database):
    payload = order_payload([{"product_id": "prod_01", "quantity": 1}])
    payload.shipping_details.email = "spoofed@example.com"

    await orders_router.create_order(payload, BUYER)

    order = database.orders.documents[0]
    assert order["buyer_id"] == BUYER["id"]
    assert order["buyer_email"] == BUYER["email"]
    assert order["shipping_details"]["email"] == BUYER["email"]


@pytest.mark.asyncio
async def test_payment_return_confirms_paid_session(database, monkeypatch):
    created = await orders_router.create_order(
        order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
    )
    session_id = database.orders.documents[0]["checkout_session_id"]

    async def retrieve_session(requested_session_id):
        assert requested_session_id == session_id
        return {
            "payment_status": "paid",
            "client_reference_id": created.order_id,
            "amount_total": 3965,
        }

    monkeypatch.setattr(orders_router, "retrieve_checkout_session", retrieve_session)
    result = await orders_router.confirm_checkout(session_id, BUYER)

    assert result.status == "paid"
    assert database.orders.documents[0]["status"] == "paid"
    assert database.orders.documents[0]["stock_reserved"] is False


@pytest.mark.asyncio
async def test_cancelled_checkout_releases_reserved_stock(database):
    created = await orders_router.create_order(
        order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
    )

    cancelled = await orders_router.cancel_checkout(created.order_id, BUYER)

    assert cancelled.status == "expired"
    assert database.products.documents["prod_01"]["stock"] == 5
    assert database.orders.documents[0]["stock_reserved"] is False


@pytest.mark.asyncio
async def test_signed_expiry_webhook_releases_reserved_stock(database):
    created = await orders_router.create_order(
        order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
    )
    session_id = database.orders.documents[0]["checkout_session_id"]
    event = {
        "type": "checkout.session.expired",
        "data": {"object": {"id": session_id}},
    }
    payload = json.dumps(event).encode()
    timestamp = int(time())
    digest = hmac.new(
        b"whsec_test_placeholder",
        str(timestamp).encode() + b"." + payload,
        hashlib.sha256,
    ).hexdigest()

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/orders/webhook",
            content=payload,
            headers={"Stripe-Signature": f"t={timestamp},v1={digest}"},
        )

    assert response.status_code == 200
    assert created.order_id == database.orders.documents[0]["order_id"]
    assert database.orders.documents[0]["status"] == "expired"
    assert database.products.documents["prod_01"]["stock"] == 5


@pytest.mark.asyncio
@pytest.mark.parametrize("missing_variable", ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"])
async def test_checkout_is_unavailable_without_required_stripe_config(
    database, monkeypatch, missing_variable
):
    monkeypatch.delenv(missing_variable)

    with pytest.raises(HTTPException) as error:
        await orders_router.create_order(
            order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
        )

    assert error.value.status_code == 503
    assert database.products.documents["prod_01"]["stock"] == 5


@pytest.mark.asyncio
async def test_stripe_session_failure_restores_stock_and_removes_pending_order(
    database, monkeypatch
):
    async def fail_to_create_session(**kwargs):
        raise orders_router.PaymentGatewayError("Payment provider is unavailable")

    monkeypatch.setattr(orders_router, "create_checkout_session", fail_to_create_session)

    with pytest.raises(HTTPException) as error:
        await orders_router.create_order(
            order_payload([{"product_id": "prod_01", "quantity": 1}]), BUYER
        )

    assert error.value.status_code == 502
    assert database.products.documents["prod_01"]["stock"] == 5
    assert database.orders.documents == []


@pytest.mark.asyncio
async def test_order_api_accepts_only_server_priced_items(database):
    payload = order_payload(
        [{"product_id": "prod_01", "quantity": 1}]
    ).model_dump(mode="json")
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await client.post("/api/orders", json=payload)

    assert response.status_code == 201
    assert response.json()["checkout_url"] == "https://checkout.stripe.test/session"
    assert database.orders.documents[0]["total_amount"] == 39.65
    assert database.products.documents["prod_01"]["stock"] == 4
    assert "shipping_details" not in response.json()

    payload["total_amount"] = 0
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        rejected = await client.post("/api/orders", json=payload)
    assert rejected.status_code == 422
