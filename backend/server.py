import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException
from pymongo.errors import PyMongoError
from starlette.responses import JSONResponse
from starlette.middleware.cors import CORSMiddleware

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

from lib.db import client, db, ensure_indexes
from routers.orders import router as orders_router
from routers.auth import router as auth_router
from routers.products import router as products_router, seed_products_if_empty
from routers.seller import router as seller_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        await ensure_indexes()
        await seed_products_if_empty()
        yield
    finally:
        client.close()


app = FastAPI(lifespan=lifespan)
api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "Atelier Kin API", "status": "ready"}


@api_router.get("/health")
async def health():
    try:
        await db.command("ping")
    except PyMongoError as exc:
        logger.error("Database health check failed: %s", exc)
        raise HTTPException(status_code=503, detail="Database unavailable") from exc
    return {"status": "ready", "database": "connected"}


api_router.include_router(products_router)
api_router.include_router(orders_router)
api_router.include_router(auth_router)
api_router.include_router(seller_router)

cors_origins = [
    origin.strip()
    for origin in os.environ.get(
        "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def validate_mutation_origin(request, call_next):
    protected_api_request = (
        request.url.path.startswith("/api/")
        and request.url.path != "/api/orders/webhook"
        and request.method in {"POST", "PUT", "PATCH", "DELETE"}
    )
    origin = request.headers.get("origin")
    if protected_api_request and origin and origin not in cors_origins:
        return JSONResponse(
            status_code=403,
            content={"detail": "Cross-origin mutation is not allowed"},
        )
    return await call_next(request)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

# Keep this as the final registration statement: all endpoints are under /api.
app.include_router(api_router)