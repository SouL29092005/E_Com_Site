from datetime import datetime
from typing import Literal, Self

from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator

from models.accounts import BuyerFulfillment


class Product(BaseModel):
    id: str
    title: str
    category: str
    price: float
    rating: float
    reviews_count: int
    edition: str
    stock: int
    image: str
    materials: str
    dimensions: str
    description: str
    featured: bool = False
    seller_id: str = "atelier-kin"
    seller_name: str = "Atelier Kin"
    active: bool = True


class OrderItemRequest(BaseModel):
    product_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)

    model_config = ConfigDict(extra="forbid")


class OrderItem(BaseModel):
    product_id: str
    quantity: int = Field(ge=1, le=99)
    unit_price: float = Field(ge=0)
    title: str
    image: str


class ShippingDetails(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    address: str = Field(min_length=4, max_length=300)
    city: str = Field(min_length=2, max_length=120)
    shipping_method: Literal["standard", "express"] = "standard"

    model_config = {"str_strip_whitespace": True}


class OrderCreate(BaseModel):
    items: list[OrderItemRequest] = Field(min_length=1, max_length=50)
    shipping_details: ShippingDetails
    promo_code: str | None = Field(default=None, max_length=32)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def reject_duplicate_products(self) -> Self:
        product_ids = [item.product_id for item in self.items]
        if len(product_ids) != len(set(product_ids)):
            raise ValueError("Each product may only appear once in an order")
        return self


class OrderResponse(BaseModel):
    order_id: str
    status: Literal[
        "pending_payment", "paid", "processing", "shipped", "delivered", "expired"
    ]
    estimated_delivery: str
    total_amount: float
    created_at: datetime


class OrderHistoryResponse(OrderResponse):
    items: list[OrderItem]
    payment_status: Literal["pending_payment", "paid", "expired"] | None = None
    fulfillments: list[BuyerFulfillment] = Field(default_factory=list)


class CheckoutSessionResponse(BaseModel):
    order_id: str
    status: Literal["pending_payment"]
    checkout_url: str
