from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from models.accounts import (
    SellerFulfillmentUpdate,
    SellerProductCreate,
    SellerProductUpdate,
)
from routers import products as products_router
from routers import seller as seller_router

SELLER = {
    "id": "seller_123",
    "display_name": "Mina Ito",
    "email": "mina@example.com",
    "role": "seller",
    "store_name": "Quiet Form Studio",
}
OTHER_SELLER = {**SELLER, "id": "seller_other", "store_name": "Other Studio"}


class MemoryProducts:
    def __init__(self):
        self.documents = []

    async def insert_one(self, document):
        self.documents.append(deepcopy(document))

    async def find_one_and_update(self, query, update, return_document):
        for document in self.documents:
            if self._matches(document, query):
                document.update(update["$set"])
                return deepcopy(document)
        return None

    async def update_one(self, query, update):
        for document in self.documents:
            if self._matches(document, query):
                document.update(update["$set"])
                return SimpleNamespace(matched_count=1, modified_count=1)
        return SimpleNamespace(matched_count=0, modified_count=0)

    @staticmethod
    def _matches(document, query):
        return all(
            (
                document.get(key) != value["$ne"]
                if isinstance(value, dict) and "$ne" in value
                else document.get(key) == value
            )
            for key, value in query.items()
        )


class MemoryOrders:
    def __init__(self, documents):
        self.documents = deepcopy(documents)

    @staticmethod
    def _matches(order, query):
        for key, value in query.items():
            if key == "items.seller_id":
                if not any(item.get("seller_id") == value for item in order["items"]):
                    return False
            elif order.get(key) != value:
                return False
        return True

    async def find_one(self, query):
        return next(
            (
                deepcopy(order)
                for order in self.documents
                if self._matches(order, query)
            ),
            None,
        )

    async def update_one(self, query, update):
        for order in self.documents:
            if self._matches(order, query):
                for key, value in update["$set"].items():
                    if key.startswith("seller_fulfillment."):
                        seller_id = key.split(".", 1)[1]
                        order.setdefault("seller_fulfillment", {})[seller_id] = value
                    else:
                        order[key] = value
                return

    def find(self, query):
        matching = [
            deepcopy(order) for order in self.documents if self._matches(order, query)
        ]
        return MemoryCursor(matching)


class MemoryCursor:
    def __init__(self, documents):
        self.documents = documents

    def sort(self, *_args):
        return self

    async def to_list(self, _limit):
        return self.documents


@pytest.mark.asyncio
async def test_seller_can_create_update_and_archive_only_own_listing(monkeypatch):
    collection = MemoryProducts()
    monkeypatch.setattr(products_router, "db", SimpleNamespace(products=collection))
    product = await products_router.create_product(
        SellerProductCreate(
            title="Quiet Bowl",
            category="Tableware",
            price=42,
            stock=6,
            image="https://example.test/quiet-bowl.jpg",
            materials="Stoneware",
            dimensions="14cm diameter",
            description="A hand-thrown bowl for everyday rituals.",
            edition="Studio original",
        ),
        SELLER,
    )
    assert product.seller_id == SELLER["id"]
    assert product.seller_name == SELLER["store_name"]
    assert product.active is True

    with pytest.raises(HTTPException) as error:
        await products_router.update_product(
            product.id, SellerProductUpdate(stock=12), OTHER_SELLER
        )
    assert error.value.status_code == 404

    updated = await products_router.update_product(
        product.id, SellerProductUpdate(stock=4), SELLER
    )
    assert updated.stock == 4
    assert (
        await products_router.archive_product(product.id, SELLER)
    ).status_code == 204
    assert collection.documents[0]["active"] is False


@pytest.mark.asyncio
async def test_seller_can_only_fulfill_owned_paid_orders_and_must_advance(monkeypatch):
    order = {
        "order_id": "ATK-TEST-ORDER",
        "status": "paid",
        "payment_status": "paid",
        "created_at": "2026-11-30T00:00:00Z",
        "estimated_delivery": "Dec 07, 2026",
        "shipping_details": {
            "name": "Buyer Name",
            "email": "buyer@example.com",
            "address": "14 Cedar Lane",
            "city": "Brooklyn",
        },
        "items": [
            {
                "product_id": "seller_item",
                "seller_id": SELLER["id"],
                "title": "Quiet Bowl",
                "quantity": 2,
                "unit_price": 42.0,
                "image": "https://example.test/quiet-bowl.jpg",
            },
            {
                "product_id": "other_item",
                "seller_id": OTHER_SELLER["id"],
                "title": "Other Studio Piece",
                "quantity": 1,
                "unit_price": 20.0,
                "image": "https://example.test/other.jpg",
            },
        ],
    }
    collection = MemoryOrders([order])
    monkeypatch.setattr(seller_router, "db", SimpleNamespace(orders=collection))

    listings = await seller_router.list_seller_orders(SELLER)
    assert len(listings) == 1
    assert [item.product_id for item in listings[0].items] == ["seller_item"]
    assert listings[0].buyer_email == "buyer@example.com"

    with pytest.raises(HTTPException) as error:
        await seller_router.update_seller_fulfillment(
            order["order_id"], SellerFulfillmentUpdate(status="shipped"), SELLER
        )
    assert error.value.status_code == 409

    updated = await seller_router.update_seller_fulfillment(
        order["order_id"], SellerFulfillmentUpdate(status="processing"), SELLER
    )
    assert updated.fulfillment_status == "processing"
    shipped = await seller_router.update_seller_fulfillment(
        order["order_id"],
        SellerFulfillmentUpdate(status="shipped", tracking_number="TRACK-123"),
        SELLER,
    )
    assert shipped.fulfillment_status == "shipped"
    assert shipped.tracking_number == "TRACK-123"
    assert collection.documents[0]["status"] == "processing"
