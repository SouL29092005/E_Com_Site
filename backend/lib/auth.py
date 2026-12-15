import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi import Depends, HTTPException, Request, Response
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import id_token as google_id_token
from passlib.context import CryptContext
from pymongo.errors import DuplicateKeyError
from requests.exceptions import RequestException
from starlette.concurrency import run_in_threadpool

from lib.db import db
from models.accounts import AccountResponse, AccountSignup, FirebaseSessionRequest

AUTH_COOKIE_NAME = "atelier_session"
SESSION_DURATION = timedelta(days=7)
password_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class AuthenticationConfigurationError(Exception):
    pass


class InvalidFirebaseToken(Exception):
    pass


class FirebaseVerificationUnavailable(Exception):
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


def _firebase_project_id() -> str:
    project_id = os.environ.get("FIREBASE_PROJECT_ID", "").strip()
    if not project_id or project_id.lower().startswith("replace_with"):
        raise AuthenticationConfigurationError(
            "Set FIREBASE_PROJECT_ID to your Firebase project ID"
        )
    return project_id


def verify_firebase_id_token(token: str, project_id: str) -> dict:
    try:
        return google_id_token.verify_firebase_token(
            token, GoogleAuthRequest(), audience=project_id
        )
    except (ValueError, GoogleAuthError) as exc:
        raise InvalidFirebaseToken from exc
    except RequestException as exc:
        raise FirebaseVerificationUnavailable from exc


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
    password_hash = user.get("password_hash") if user else None
    if (
        not user
        or user.get("role") != role
        or not password_hash
        or not password_context.verify(password, password_hash)
    ):
        raise HTTPException(status_code=401, detail="Email or password is incorrect")
    _set_session_cookie(response, user)
    return _public_account(user)


async def firebase_session_account(
    session: FirebaseSessionRequest, response: Response
) -> AccountResponse:
    try:
        _jwt_secret()
        project_id = _firebase_project_id()
    except AuthenticationConfigurationError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    try:
        claims = await run_in_threadpool(
            verify_firebase_id_token, session.id_token, project_id
        )
    except InvalidFirebaseToken as exc:
        raise HTTPException(
            status_code=401, detail="Firebase ID token is invalid"
        ) from exc
    except FirebaseVerificationUnavailable as exc:
        raise HTTPException(
            status_code=503, detail="Firebase token verification is unavailable"
        ) from exc

    firebase_uid = claims.get("sub")
    email = claims.get("email")
    if (
        not isinstance(firebase_uid, str)
        or not firebase_uid
        or not isinstance(email, str)
        or not email.strip()
    ):
        raise HTTPException(
            status_code=401, detail="Firebase account must have a valid email address"
        )

    email = email.strip().lower()
    user = await db.users.find_one({"firebase_uid": firebase_uid})
    if user:
        if user.get("role") != session.role:
            raise HTTPException(
                status_code=403,
                detail="This account is registered with a different role",
            )
        if user.get("email") != email:
            if claims.get("email_verified") is not True:
                raise HTTPException(
                    status_code=403,
                    detail="Verify your Firebase email before changing it",
                )
            try:
                await db.users.update_one(
                    {"id": user["id"]}, {"$set": {"email": email}}
                )
            except DuplicateKeyError as exc:
                raise HTTPException(
                    status_code=409, detail="An account with this email already exists"
                ) from exc
            user["email"] = email
    else:
        user = await db.users.find_one({"email": email})
        if user:
            if user.get("role") != session.role:
                raise HTTPException(
                    status_code=403,
                    detail="This account is registered with a different role",
                )
            if claims.get("email_verified") is not True:
                raise HTTPException(
                    status_code=409,
                    detail="Verify your Firebase email before linking this account",
                )
            if user.get("firebase_uid"):
                raise HTTPException(
                    status_code=409,
                    detail="This email is linked to another Firebase account",
                )
            try:
                await db.users.update_one(
                    {"id": user["id"]}, {"$set": {"firebase_uid": firebase_uid}}
                )
            except DuplicateKeyError as exc:
                raise HTTPException(
                    status_code=409, detail="This Firebase account is already linked"
                ) from exc
            user["firebase_uid"] = firebase_uid
        else:
            display_name = session.display_name or claims.get("name")
            if not isinstance(display_name, str) or len(display_name.strip()) < 2:
                raise HTTPException(
                    status_code=422, detail="A name is required to create your account"
                )
            if session.role == "seller" and not session.store_name:
                raise HTTPException(
                    status_code=422,
                    detail="A studio name is required for seller accounts",
                )
            user = {
                "id": uuid4().hex,
                "firebase_uid": firebase_uid,
                "display_name": display_name.strip(),
                "email": email,
                "role": session.role,
                "store_name": session.store_name if session.role == "seller" else None,
                "created_at": datetime.now(timezone.utc),
                "token_version": 0,
            }
            try:
                await db.users.insert_one(user)
            except DuplicateKeyError as exc:
                raise HTTPException(
                    status_code=409, detail="This account already exists"
                ) from exc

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
