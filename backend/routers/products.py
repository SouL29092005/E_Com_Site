import re
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pymongo import ReturnDocument

from lib.auth import get_current_seller
from lib.db import db
from models.accounts import SellerProductCreate, SellerProductUpdate
from models.catalog import Product

router = APIRouter(prefix="/products", tags=["products"])

SEED_PRODUCTS = [
    {
        "id": "prod_01", "title": "Torus Hollow Vessel", "category": "Ceramics & Vessels", "price": 185.0,
        "rating": 4.9, "reviews_count": 28, "edition": "Batch 04 / 35 Made", "stock": 6,
        "image": "https://images.unsplash.com/photo-1643569556871-91ec60671ed7?auto=format&fit=crop&w=1200&q=85",
        "materials": "Coarse Sandstone Stoneware, Unglazed Raw Exterior", "dimensions": "28cm H × 24cm W × 8cm D",
        "description": "A geometric contemplation in negative space. The Torus vessel balances hollow architecture with raw mineral tactility, ideal for dried foliage or standalone sculptural display.", "featured": True,
    },
    {
        "id": "prod_02", "title": "Celadon Studio Flagon", "category": "Ceramics & Vessels", "price": 140.0,
        "rating": 4.8, "reviews_count": 19, "edition": "Batch 02 / 50 Made", "stock": 12,
        "image": "https://images.unsplash.com/photo-1481401908818-600b7a676c0d?auto=format&fit=crop&w=1000&q=85",
        "materials": "Reduction Fired Porcelain, Pale Sage Ash Glaze", "dimensions": "32cm H × 14cm Diameter",
        "description": "Graduated cylindrical silhouettes finished in muted celadon and deep olive slips. Fired over 48 hours in a wood-burning reduction kiln for subtle natural variations.",
    },
    {
        "id": "prod_03", "title": "Pinch Tableware Set", "category": "Tableware", "price": 220.0,
        "rating": 5.0, "reviews_count": 42, "edition": "Core Collection", "stock": 8,
        "image": "https://images.unsplash.com/photo-1740478949628-ff562c3c3923?auto=format&fit=crop&w=1000&q=85",
        "materials": "Food-grade White Kaolin Clay, Matte Milk Glaze", "dimensions": "Set of 4 Nesting Bowls (12cm to 26cm)",
        "description": "Formed by intuitive hand-pinching techniques. Every bowl bears the soft impression of the artisan's thumb, creating an intimate tactile ritual during meals.", "featured": True,
    },
    {
        "id": "prod_04", "title": "Arch Solitary Vase", "category": "Ceramics & Vessels", "price": 165.0,
        "rating": 4.7, "reviews_count": 15, "edition": "Batch 03 / 25 Made", "stock": 3,
        "image": "https://images.unsplash.com/photo-1665512594386-051aad8b9f68?auto=format&fit=crop&w=1000&q=85",
        "materials": "Earthy Chamotte Clay, Textured Pumice Slip", "dimensions": "36cm H × 18cm W",
        "description": "An exaggerated organic loop neck holding a single botanic stalk. Designed to create dramatic cast shadows during sunrise and golden hour.",
    },
    {
        "id": "prod_05", "title": "Pour-Over Coffee Brewer", "category": "Tableware", "price": 95.0,
        "rating": 4.9, "reviews_count": 63, "edition": "Studio Essential", "stock": 14,
        "image": "https://images.unsplash.com/photo-1620051524347-854568bb2e0f?auto=format&fit=crop&w=1000&q=85",
        "materials": "Borosilicate Glass, Walnut Collar, Ceramic Dripper", "dimensions": "600ml Capacity / 20cm H",
        "description": "Slow extraction engineered with dual-angle internal spiral ribs for balanced clarity and sweetness in single-origin brews.",
    },
    {
        "id": "prod_06", "title": "Terra Botanical Pot", "category": "Sculptural Decor", "price": 85.0,
        "rating": 4.8, "reviews_count": 31, "edition": "Batch 01 / 60 Made", "stock": 9,
        "image": "https://images.unsplash.com/photo-1597696929736-6d13bed8e6a8?auto=format&fit=crop&w=1000&q=85",
        "materials": "High-iron Natural Terracotta, Porous Breathable Walls", "dimensions": "22cm Diameter × 20cm H",
        "description": "Naturally breathable clay promotes healthy root aeration and moisture regulation. Develops a graceful mineral patina over seasons.",
    },
    {
        "id": "prod_07", "title": "Orb Lunar Night Light", "category": "Ambient Lighting", "price": 135.0,
        "rating": 4.9, "reviews_count": 54, "edition": "Series 02", "stock": 5,
        "image": "https://images.unsplash.com/photo-1695326463222-ddee25d37a3f?auto=format&fit=crop&w=1000&q=85",
        "materials": "Frosted Diffuse Glass, Milled Sandstone Base, Warm 2200K LED", "dimensions": "16cm Spherical Globe",
        "description": "Emits an unhurried, amber glow modeled on harvest moonlight. Includes a 3-stage capacitive brass touch dimmer.",
    },
    {
        "id": "prod_08", "title": "Indigo Ikebana Cylinder", "category": "Ceramics & Vessels", "price": 210.0,
        "rating": 5.0, "reviews_count": 11, "edition": "Master Artisan / 12 Made", "stock": 2,
        "image": "https://images.unsplash.com/photo-1603252711728-c430e4cf5b36?auto=format&fit=crop&w=1000&q=85",
        "materials": "Dark Iron Clay, Hand-painted Cobalt & Wood-Ash", "dimensions": "42cm H × 12cm Diameter",
        "description": "Monumental columnar vessel honoring traditional Ikebana flower arrangement. Deep natural cobalt bloom with crystalline glaze breaks.",
    },
]


async def seed_products_if_empty() -> None:
    if await db.products.count_documents({}) == 0:
        await db.products.insert_many([Product(**item).model_dump() for item in SEED_PRODUCTS])
    await db.products.update_many(
        {"seller_id": {"$exists": False}},
        {"$set": {"seller_id": "atelier-kin", "seller_name": "Atelier Kin", "active": True}},
    )


@router.get("", response_model=list[Product])
async def list_products(
    category: str | None = None,
    search: str | None = None,
    in_stock_only: bool = False,
    sort: str = Query("curated", pattern="^(curated|price_asc|price_desc|rating)$"),
):
    filters: dict = {"active": {"$ne": False}}
    if category and category != "All Works":
        filters["category"] = category
    if search:
        safe_search = re.escape(search.strip())
        filters["$or"] = [
            {"title": {"$regex": safe_search, "$options": "i"}},
            {"materials": {"$regex": safe_search, "$options": "i"}},
            {"category": {"$regex": safe_search, "$options": "i"}},
        ]
    if in_stock_only:
        filters["stock"] = {"$gt": 0}

    sort_map = {"price_asc": [("price", 1)], "price_desc": [("price", -1)], "rating": [("rating", -1)], "curated": [("featured", -1), ("id", 1)]}
    docs = await db.products.find(filters).sort(sort_map[sort]).to_list(100)
    return [Product(**doc) for doc in docs]


@router.get("/mine", response_model=list[Product])
async def list_my_products(seller: dict = Depends(get_current_seller)):
    documents = await db.products.find({"seller_id": seller["id"]}).sort("title", 1).to_list(500)
    return [Product(**document) for document in documents]


@router.get("/{product_id}", response_model=Product)
async def get_product(product_id: str):
    doc = await db.products.find_one({"id": product_id, "active": {"$ne": False}})
    if not doc:
        raise HTTPException(status_code=404, detail="Product not found")
    return Product(**doc)


@router.post("", response_model=Product, status_code=201)
async def create_product(
    product: SellerProductCreate,
    seller: dict = Depends(get_current_seller),
):
    document = {
        **product.model_dump(mode="json"),
        "id": f"seller_{uuid4().hex}",
        "rating": 0.0,
        "reviews_count": 0,
        "featured": False,
        "seller_id": seller["id"],
        "seller_name": seller.get("store_name") or seller["display_name"],
        "active": True,
    }
    await db.products.insert_one(document)
    return Product(**document)


@router.patch("/{product_id}", response_model=Product)
async def update_product(
    product_id: str,
    updates: SellerProductUpdate,
    seller: dict = Depends(get_current_seller),
):
    document = await db.products.find_one_and_update(
        {"id": product_id, "seller_id": seller["id"]},
        {"$set": updates.model_dump(mode="json", exclude_unset=True)},
        return_document=ReturnDocument.AFTER,
    )
    if not document:
        raise HTTPException(status_code=404, detail="Product not found")
    return Product(**document)


@router.delete("/{product_id}", status_code=204)
async def archive_product(
    product_id: str,
    seller: dict = Depends(get_current_seller),
):
    result = await db.products.update_one(
        {"id": product_id, "seller_id": seller["id"], "active": {"$ne": False}},
        {"$set": {"active": False}},
    )
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Product not found")
    return Response(status_code=204)