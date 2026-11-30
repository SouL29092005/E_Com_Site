import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi import Depends, HTTPException, Request, Response
from passlib.context import CryptContext
from pymongo.errors import DuplicateKeyError

from lib.db import db
from models.accounts import AccountResponse, AccountSignup

AUTH_COOKIE_NAME = "atelier_session"
SESSION_DURATION = timedelta(days=7)
password_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class AuthenticationConfigurationError(Exception):
    pass


def _jwt_secret() -> str:
    secret = os.environ.get("JWT_SECRET", "").strip()
    if len(secret) < 32 or secret.lower().startswith("replace_with"):
        raise AuthenticationConfigurationError(
            "Set JWT_SECRET to a random value of at least 32 characters"
        )
    return secret


def _cookie_secure() -> bool:
    return os.environ.get("AUTH_COOKIE_SECURE", "false").strip().lower() == "true"


def _public_account(user: dict) -> AccountResponse:
    return AccountResponse(
        id=user["id"],
        display_name=user["display_name"],
        email=user["email"],
        role=user["role"],
        store_name=user.get("store_name"),
        created_at=user["created_at"],
    )


def _set_session_cookie(response: Response, user: dict) -> None:
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {
            "sub": user["id"],
            "ver": user.get("token_version", 0),
            "iat": now,
            "exp": now + SESSION_DURATION,
        },
        _jwt_secret(),
        algorithm="HS256",
    )
    response.set_cookie(
        AUTH_COOKIE_NAME,
        token,
        max_age=int(SESSION_DURATION.total_seconds()),
        httponly=True,
        secure=_cookie_secure(),
        samesite="lax",
        path="/",
    )


async def register_account(
    account: AccountSignup, response: Response
) -> AccountResponse:
    try:
        _jwt_secret()
    except AuthenticationConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    now = datetime.now(timezone.utc)
    document = {
        "id": uuid4().hex,
        "display_name": account.display_name,
        "email": str(account.email).lower(),
        "password_hash": password_context.hash(account.password),
        "role": account.role,
        "store_name": account.store_name,
        "created_at": now,
        "token_version": 0,
    }
    try:
        await db.users.insert_one(document)
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=409, detail="An account with this email already exists"
        ) from exc
    try:
        _set_session_cookie(response, document)
    except AuthenticationConfigurationError as exc:
        await db.users.delete_one({"id": document["id"]})
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return _public_account(document)


async def login_account(
    email: str,
    password: str,
    role: str,
    response: Response,
) -> AccountResponse:
    try:
        _jwt_secret()
    except AuthenticationConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    user = await db.users.find_one({"email": email.strip().lower()})
    if (
        not user
        or user.get("role") != role
        or not password_context.verify(password, user["password_hash"])
    ):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _set_session_cookie(response, user)
    return _public_account(user)


async def get_current_user(request: Request) -> dict:
    token = request.cookies.get(AUTH_COOKIE_NAME)
    if not token:
        raise HTTPException(status_code=401, detail="Sign in to continue")
    try:
        payload = jwt.decode(token, _jwt_secret(), algorithms=["HS256"])
    except AuthenticationConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="Your session has expired") from exc

    user = await db.users.find_one({"id": payload.get("sub")})
    if not user or payload.get("ver") != user.get("token_version", 0):
        raise HTTPException(status_code=401, detail="Your session has expired")
    return user


async def get_current_buyer(
    user: dict = Depends(get_current_user),
) -> dict:
    if user.get("role") != "buyer":
        raise HTTPException(status_code=403, detail="A buyer account is required")
    return user


async def get_current_seller(
    user: dict = Depends(get_current_user),
) -> dict:
    if user.get("role") != "seller":
        raise HTTPException(status_code=403, detail="A seller account is required")
    return user


async def logout_account(response: Response, user: dict | None = None) -> None:
    if user:
        await db.users.update_one({"id": user["id"]}, {"$inc": {"token_version": 1}})
    response.delete_cookie(
        AUTH_COOKIE_NAME,
        httponly=True,
        secure=_cookie_secure(),
        samesite="lax",
        path="/",
    )
