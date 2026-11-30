from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import logging
import os
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pymongo import ReturnDocument

from lib.auth import get_current_buyer
from lib.db import db
from lib.payments import (
    PaymentConfigurationError,
    PaymentGatewayError,
    create_checkout_session,
    expire_checkout_session,
    retrieve_checkout_session,
    stripe_secret_key,
    stripe_webhook_secret,
    verify_stripe_webhook,
)
from models.catalog import (
    CheckoutSessionResponse,
    OrderCreate,
    OrderHistoryResponse,
    OrderItem,
    OrderResponse,
)
from models.accounts import BuyerFulfillment

router = APIRouter(prefix="/orders", tags=["orders"])
logger = logging.getLogger(__name__)


def _buyer_fulfillments(record: dict) -> list[BuyerFulfillment]:
    if record.get("payment_status", record["status"]) != "paid":
        return []
    seller_names: dict[str, str] = {}
    for item in record.get("items", []):
        seller_id = item.get("seller_id", "atelier-kin")
        seller_names.setdefault(seller_id, item.get("seller_name", "Atelier Kin"))
    current = record.get("seller_fulfillment", {})
    return [
        BuyerFulfillment(
            seller_name=seller_names[seller_id],
            status=current.get(seller_id, {}).get("status", "paid"),
            tracking_number=current.get(seller_id, {}).get("tracking_number"),
        )
        for seller_id in seller_names
    ]


def _money(amount: Decimal) -> Decimal:
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _calculate_total(subtotal: Decimal, promo_code: str | None) -> Decimal:
    discount = (
        _money(subtotal * Decimal("0.10"))
        if (promo_code or "").strip().upper() == "ATELIER10"
        else Decimal("0.00")
    )
    discounted_subtotal = _money(subtotal - discount)
    shipping = Decimal("0.00") if discounted_subtotal >= 300 else Decimal("18.00")
    tax = _money(discounted_subtotal * Decimal("0.0825"))
    return _money(discounted_subtotal + shipping + tax)


def _payment_amount_matches(record: dict, session: dict) -> bool:
    expected_cents = int(round(record["total_amount"] * 100))
    return session.get("amount_total") == expected_cents


async def _restore_stock(reserved: list[tuple[str, int]]) -> None:
    for product_id, quantity in reversed(reserved):
        try:
            await db.products.update_one(
                {"id": product_id}, {"$inc": {"stock": quantity}}
            )
        except Exception:
            logger.exception("Could not restore stock for product %s", product_id)


async def _cleanup_failed_checkout(
    order_id: str,
    reserved: list[tuple[str, int]],
    inserted: bool,
    session_id: str | None,
) -> None:
    if session_id:
        try:
            await expire_checkout_session(session_id)
        except PaymentGatewayError:
            logger.exception("Could not expire checkout session for order %s", order_id)
    if inserted:
        try:
            await db.orders.delete_one({"order_id": order_id})
        except Exception:
            logger.exception("Could not remove incomplete order %s", order_id)
    await _restore_stock(reserved)


@router.post("", response_model=CheckoutSessionResponse, status_code=201)
async def create_order(
    order: OrderCreate,
    current_user: dict = Depends(get_current_buyer),
):
    try:
        stripe_secret_key()
        stripe_webhook_secret()
    except PaymentConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    promo_code = (order.promo_code or "").strip().upper()
    if promo_code and promo_code != "ATELIER10":
        raise HTTPException(status_code=422, detail="Promo code is invalid")

    now = datetime.now(timezone.utc)
    items: list[OrderItem] = []
    product_seller_ids: dict[str, str] = {}
    product_seller_names: dict[str, str] = {}
    reserved: list[tuple[str, int]] = []
    subtotal = Decimal("0.00")
    order_id = f"ATK-{uuid4().hex[:12].upper()}"
    inserted = False
    session_id: str | None = None
    try:
        for requested_item in order.items:
            product = await db.products.find_one_and_update(
                {
                    "id": requested_item.product_id,
                    "active": {"$ne": False},
                    "stock": {"$gte": requested_item.quantity},
                },
                {"$inc": {"stock": -requested_item.quantity}},
                return_document=ReturnDocument.AFTER,
            )
            if product is None:
                raise HTTPException(
                    status_code=409,
                    detail=f"Product {requested_item.product_id} is unavailable or has insufficient stock",
                )
            reserved.append((requested_item.product_id, requested_item.quantity))
            product_seller_ids[product["id"]] = product.get(
                "seller_id", "atelier-kin"
            )
            product_seller_names[product["id"]] = product.get(
                "seller_name", "Atelier Kin"
            )
            items.append(
                OrderItem(
                    product_id=product["id"],
                    quantity=requested_item.quantity,
                    unit_price=product["price"],
                    title=product["title"],
                    image=product["image"],
                )
            )
            subtotal += Decimal(str(product["price"])) * requested_item.quantity

        subtotal = _money(subtotal)
        express = order.shipping_details.shipping_method == "express"
        record = {
            "order_id": order_id,
            "status": "pending_payment",
            "payment_status": "pending_payment",
            "buyer_id": current_user["id"],
            "buyer_email": current_user["email"],
            "estimated_delivery": (
                now + timedelta(days=3 if express else 7)
            ).strftime("%b %d, %Y"),
            "total_amount": float(_calculate_total(subtotal, order.promo_code)),
            "created_at": now,
            "items": [
                {
                    **item.model_dump(),
                    "seller_id": product_seller_ids[item.product_id],
                    "seller_name": product_seller_names[item.product_id],
                }
                for item in items
            ],
            "shipping_details": order.shipping_details.model_copy(
                update={"email": current_user["email"]}
            ).model_dump(mode="json"),
            "promo_code": promo_code or None,
            "stock_reserved": True,
        }
        await db.orders.insert_one(record)
        inserted = True
        session = await create_checkout_session(
            order_id=order_id,
            total_amount=record["total_amount"],
            email=current_user["email"],
            frontend_url=os.environ.get("FRONTEND_URL", "http://localhost:3000").rstrip("/"),
        )
        session_id = session.get("id")
        checkout_url = session.get("url")
        if not session_id or not checkout_url:
            raise PaymentGatewayError("Payment provider returned an invalid checkout session")
        await db.orders.update_one(
            {"order_id": order_id},
            {"$set": {"checkout_session_id": session_id}},
        )
    except PaymentGatewayError as exc:
        await _cleanup_failed_checkout(order_id, reserved, inserted, session_id)
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception:
        await _cleanup_failed_checkout(order_id, reserved, inserted, session_id)
        raise
    return CheckoutSessionResponse(
        order_id=order_id,
        status="pending_payment",
        checkout_url=checkout_url,
    )


@router.get("/checkout/{session_id}", response_model=OrderResponse)
async def confirm_checkout(
    session_id: str,
    current_user: dict = Depends(get_current_buyer),
):
    try:
        stripe_secret_key()
        session = await retrieve_checkout_session(session_id)
    except PaymentConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except PaymentGatewayError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    if session.get("payment_status") != "paid":
        raise HTTPException(status_code=409, detail="Payment has not completed")
    order_id = session.get("client_reference_id")
    record = await db.orders.find_one(
        {
            "order_id": order_id,
            "checkout_session_id": session_id,
            "buyer_id": current_user["id"],
        }
    )
    if not record:
        raise HTTPException(status_code=404, detail="Order not found")
    if not _payment_amount_matches(record, session):
        logger.error("Stripe amount mismatch for order %s", order_id)
        raise HTTPException(status_code=409, detail="Payment total did not match the order")

    updated_record = await db.orders.find_one_and_update(
        {"order_id": order_id, "status": "pending_payment"},
        {
            "$set": {
                "status": "paid",
                "payment_status": "paid",
                "stock_reserved": False,
                "paid_at": datetime.now(timezone.utc),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if updated_record:
        record = updated_record
    else:
        record = await db.orders.find_one(
            {"order_id": order_id, "buyer_id": current_user["id"]}
        )
    return OrderResponse(**record)


@router.get("/mine", response_model=list[OrderHistoryResponse])
async def list_my_orders(current_user: dict = Depends(get_current_buyer)):
    documents = await db.orders.find({"buyer_id": current_user["id"]}).sort(
        "created_at", -1
    ).to_list(100)
    results = []
    for record in documents:
        if record["created_at"].tzinfo is None:
            record["created_at"] = record["created_at"].replace(tzinfo=timezone.utc)
        results.append(
            OrderHistoryResponse(
                **{
                    **record,
                    "payment_status": record.get("payment_status", record["status"]),
                    "fulfillments": _buyer_fulfillments(record),
                }
            )
        )
    return results


@router.post("/{order_id}/cancel", response_model=OrderResponse)
async def cancel_checkout(
    order_id: str,
    current_user: dict = Depends(get_current_buyer),
):
    record = await db.orders.find_one(
        {"order_id": order_id, "buyer_id": current_user["id"]}
    )
    if not record:
        raise HTTPException(status_code=404, detail="Order not found")
    if record.get("payment_status", record["status"]) != "pending_payment":
        return OrderResponse(**record)

    session_id = record.get("checkout_session_id")
    if not session_id:
        raise HTTPException(status_code=409, detail="Checkout session is unavailable")
    try:
        await expire_checkout_session(session_id)
    except PaymentConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except PaymentGatewayError as exc:
        try:
            session = await retrieve_checkout_session(session_id)
        except PaymentConfigurationError as config_error:
            raise HTTPException(status_code=503, detail=str(config_error)) from config_error
        except PaymentGatewayError as retrieval_error:
            raise HTTPException(status_code=502, detail=str(retrieval_error)) from retrieval_error
        if session.get("payment_status") == "paid" and _payment_amount_matches(record, session):
            await db.orders.update_one(
                {"order_id": order_id, "status": "pending_payment"},
                {
                    "$set": {
                        "status": "paid",
                        "payment_status": "paid",
                        "stock_reserved": False,
                        "paid_at": datetime.now(timezone.utc),
                    }
                },
            )
            record["status"] = "paid"
            return OrderResponse(**record)
        if session.get("status") != "expired":
            raise HTTPException(status_code=502, detail=str(exc)) from exc

    expired_order = await db.orders.find_one_and_update(
        {
            "order_id": order_id,
            "status": "pending_payment",
            "stock_reserved": True,
        },
        {
            "$set": {
                "status": "expired",
                "payment_status": "expired",
                "stock_reserved": False,
            }
        },
        return_document=ReturnDocument.BEFORE,
    )
    if expired_order:
        await _restore_stock(
            [
                (item["product_id"], item["quantity"])
                for item in expired_order["items"]
            ]
        )
        record["status"] = "expired"
    else:
        record = await db.orders.find_one({"order_id": order_id})
    return OrderResponse(**record)


@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str | None = Header(default=None, alias="Stripe-Signature"),
):
    try:
        webhook_secret = stripe_webhook_secret()
    except PaymentConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if not stripe_signature:
        raise HTTPException(status_code=400, detail="Missing Stripe signature")
    try:
        event = verify_stripe_webhook(
            await request.body(), stripe_signature, webhook_secret
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    event_type = event.get("type")
    session = event.get("data", {}).get("object", {})
    if event_type == "checkout.session.completed" and session.get("payment_status") == "paid":
        order_id = session.get("client_reference_id")
        if order_id:
            order = await db.orders.find_one({"order_id": order_id})
            if order and _payment_amount_matches(order, session):
                await db.orders.update_one(
                    {"order_id": order_id, "status": "pending_payment"},
                    {
                        "$set": {
                            "status": "paid",
                            "payment_status": "paid",
                            "stock_reserved": False,
                            "checkout_session_id": session.get("id"),
                            "paid_at": datetime.now(timezone.utc),
                        }
                    },
                )
            else:
                logger.error("Stripe amount mismatch or missing order for %s", order_id)
    elif event_type == "checkout.session.expired":
        expired_order = await db.orders.find_one_and_update(
            {
                "checkout_session_id": session.get("id"),
                "status": "pending_payment",
                "stock_reserved": True,
            },
            {
                "$set": {
                    "status": "expired",
                    "payment_status": "expired",
                    "stock_reserved": False,
                },
            },
            return_document=ReturnDocument.BEFORE,
        )
        if expired_order:
            await _restore_stock(
                [
                    (item["product_id"], item["quantity"])
                    for item in expired_order["items"]
                ]
            )
    return {"received": True}


@router.get("/{order_id}", response_model=OrderHistoryResponse)
async def get_order(
    order_id: str,
    current_user: dict = Depends(get_current_buyer),
):
    record = await db.orders.find_one(
        {"order_id": order_id, "buyer_id": current_user["id"]}
    )
    if not record:
        raise HTTPException(status_code=404, detail="Order not found")
    if record["created_at"].tzinfo is None:
        record["created_at"] = record["created_at"].replace(tzinfo=timezone.utc)
    return OrderHistoryResponse(
        **{
            **record,
            "payment_status": record.get("payment_status", record["status"]),
            "fulfillments": _buyer_fulfillments(record),
        }
    )