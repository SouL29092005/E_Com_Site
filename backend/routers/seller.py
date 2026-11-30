from fastapi import APIRouter, Depends, HTTPException

from lib.auth import get_current_seller
from lib.db import db
from models.accounts import SellerFulfillmentUpdate, SellerOrderResponse

router = APIRouter(prefix="/seller", tags=["seller"])
FULFILLMENT_STEPS = {"paid": 0, "processing": 1, "shipped": 2, "delivered": 3}


def _seller_items(order: dict, seller_id: str) -> list[dict]:
    return [
        item
        for item in order.get("items", [])
        if item.get("seller_id", "atelier-kin") == seller_id
    ]


def _order_view(order: dict, seller_id: str) -> SellerOrderResponse:
    fulfillment = order.get("seller_fulfillment", {}).get(seller_id, {})
    shipping = order.get("shipping_details", {})
    return SellerOrderResponse(
        order_id=order["order_id"],
        payment_status="paid",
        fulfillment_status=fulfillment.get("status", "paid"),
        tracking_number=fulfillment.get("tracking_number"),
        created_at=order["created_at"],
        estimated_delivery=order["estimated_delivery"],
        buyer_name=shipping.get("name", ""),
        buyer_email=shipping["email"],
        shipping_address=shipping.get("address", ""),
        shipping_city=shipping.get("city", ""),
        items=_seller_items(order, seller_id),
    )


def _aggregate_fulfillment(order: dict, changed_seller_id: str, new_status: str) -> str:
    seller_ids = {
        item.get("seller_id", "atelier-kin") for item in order.get("items", [])
    }
    statuses = [
        (
            new_status
            if seller_id == changed_seller_id
            else order.get("seller_fulfillment", {})
            .get(seller_id, {})
            .get("status", "paid")
        )
        for seller_id in seller_ids
    ]
    if statuses and all(status == "delivered" for status in statuses):
        return "delivered"
    if statuses and all(status in {"shipped", "delivered"} for status in statuses):
        return "shipped"
    if any(status != "paid" for status in statuses):
        return "processing"
    return "paid"


@router.get("/orders", response_model=list[SellerOrderResponse])
async def list_seller_orders(seller: dict = Depends(get_current_seller)):
    documents = (
        await db.orders.find(
            {
                "items.seller_id": seller["id"],
                "payment_status": "paid",
            }
        )
        .sort("created_at", -1)
        .to_list(500)
    )
    return [
        _order_view(order, seller["id"])
        for order in documents
        if _seller_items(order, seller["id"])
    ]


@router.patch("/orders/{order_id}", response_model=SellerOrderResponse)
async def update_seller_fulfillment(
    order_id: str,
    update: SellerFulfillmentUpdate,
    seller: dict = Depends(get_current_seller),
):
    order = await db.orders.find_one(
        {
            "order_id": order_id,
            "payment_status": "paid",
            "items.seller_id": seller["id"],
        }
    )
    if not order:
        raise HTTPException(status_code=404, detail="Paid seller order not found")

    previous = (
        order.get("seller_fulfillment", {}).get(seller["id"], {}).get("status", "paid")
    )
    if FULFILLMENT_STEPS[update.status] != FULFILLMENT_STEPS[previous] + 1:
        raise HTTPException(
            status_code=409,
            detail=f"Fulfillment must advance from {previous} to the next step",
        )
    fulfillment = {"status": update.status}
    if update.tracking_number:
        fulfillment["tracking_number"] = update.tracking_number
    await db.orders.update_one(
        {"order_id": order_id},
        {"$set": {f"seller_fulfillment.{seller['id']}": fulfillment}},
    )
    order["seller_fulfillment"] = {
        **order.get("seller_fulfillment", {}),
        seller["id"]: fulfillment,
    }
    aggregate_status = _aggregate_fulfillment(order, seller["id"], update.status)
    await db.orders.update_one(
        {"order_id": order_id, "payment_status": "paid"},
        {"$set": {"status": aggregate_status}},
    )
    order["status"] = aggregate_status
    return _order_view(order, seller["id"])
