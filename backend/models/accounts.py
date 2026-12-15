from datetime import datetime
from typing import Literal, Self

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, EmailStr, Field, model_validator


class AccountSignup(BaseModel):
    display_name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    role: Literal["buyer", "seller"]
    store_name: str | None = Field(default=None, min_length=2, max_length=120)

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @model_validator(mode="after")
    def validate_password_and_store(self) -> Self:
        if len(self.password.encode("utf-8")) > 72:
            raise ValueError("Password must be at most 72 UTF-8 bytes")
        if self.role == "seller" and not self.store_name:
            raise ValueError("A studio name is required for seller accounts")
        if self.role == "buyer" and self.store_name is not None:
            raise ValueError("Buyer accounts cannot specify a studio name")
        return self


class AccountLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)
    role: Literal["buyer", "seller"]

    model_config = ConfigDict(extra="forbid")


class FirebaseSessionRequest(BaseModel):
    id_token: str = Field(min_length=1, max_length=16384)
    role: Literal["buyer", "seller"]
    display_name: str | None = Field(default=None, min_length=2, max_length=120)
    store_name: str | None = Field(default=None, min_length=2, max_length=120)

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class AccountResponse(BaseModel):
    id: str
    display_name: str
    email: EmailStr
    role: Literal["buyer", "seller"]
    store_name: str | None = None
    created_at: datetime


class SellerProductCreate(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    category: str = Field(min_length=2, max_length=80)
    price: float = Field(gt=0, le=100000)
    stock: int = Field(ge=0, le=100000)
    image: AnyHttpUrl
    materials: str = Field(min_length=2, max_length=500)
    dimensions: str = Field(min_length=2, max_length=200)
    description: str = Field(min_length=10, max_length=5000)
    edition: str = Field(min_length=2, max_length=100)

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SellerProductUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=120)
    category: str | None = Field(default=None, min_length=2, max_length=80)
    price: float | None = Field(default=None, gt=0, le=100000)
    stock: int | None = Field(default=None, ge=0, le=100000)
    image: AnyHttpUrl | None = None
    materials: str | None = Field(default=None, min_length=2, max_length=500)
    dimensions: str | None = Field(default=None, min_length=2, max_length=200)
    description: str | None = Field(default=None, min_length=10, max_length=5000)
    edition: str | None = Field(default=None, min_length=2, max_length=100)
    active: bool | None = None

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    @model_validator(mode="after")
    def require_changes(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Product fields cannot be null")
        return self


class SellerFulfillmentUpdate(BaseModel):
    status: Literal["processing", "shipped", "delivered"]
    tracking_number: str | None = Field(default=None, max_length=100)

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class SellerOrderItem(BaseModel):
    product_id: str
    title: str
    quantity: int
    unit_price: float
    image: str


class SellerOrderResponse(BaseModel):
    order_id: str
    payment_status: Literal["paid"]
    fulfillment_status: Literal["paid", "processing", "shipped", "delivered"]
    tracking_number: str | None = None
    created_at: datetime
    estimated_delivery: str
    buyer_name: str
    buyer_email: EmailStr
    shipping_address: str
    shipping_city: str
    items: list[SellerOrderItem]


class BuyerFulfillment(BaseModel):
    seller_name: str
    status: Literal["paid", "processing", "shipped", "delivered"]
    tracking_number: str | None = None
