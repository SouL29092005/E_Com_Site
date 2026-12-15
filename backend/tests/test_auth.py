from copy import deepcopy
from types import SimpleNamespace

import pytest
from httpx import ASGITransport, AsyncClient
from pymongo.errors import DuplicateKeyError

from lib import auth
from server import app


class MemoryUsers:
    def __init__(self):
        self.documents = []

    async def insert_one(self, document):
        if any(user["email"] == document["email"] for user in self.documents):
            raise DuplicateKeyError("email already exists")
        self.documents.append(deepcopy(document))

    async def find_one(self, query):
        return next(
            (
                deepcopy(user)
                for user in self.documents
                if all(user.get(key) == value for key, value in query.items())
            ),
            None,
        )

    async def update_one(self, query, update):
        for user in self.documents:
            if all(user.get(key) == value for key, value in query.items()):
                for key, value in update.get("$inc", {}).items():
                    user[key] = user.get(key, 0) + value
                user.update(update.get("$set", {}))
                return

    async def delete_one(self, query):
        self.documents = [
            user
            for user in self.documents
            if not all(user.get(key) == value for key, value in query.items())
        ]


@pytest.fixture
def account_database(monkeypatch):
    database = SimpleNamespace(users=MemoryUsers())
    monkeypatch.setattr(auth, "db", database)
    monkeypatch.setenv("JWT_SECRET", "test-secret-with-more-than-32-characters")
    monkeypatch.setenv("FIREBASE_PROJECT_ID", "atelier-kin-test")
    yield database
    app.dependency_overrides.clear()


def test_firebase_id_token_verifier_checks_the_configured_project(monkeypatch):
    claims = {"sub": "firebase-user", "email": "buyer@example.com"}
    verifier_calls = []

    def fake_verify(token, request, audience):
        verifier_calls.append((token, audience))
        return claims

    monkeypatch.setattr(auth.google_id_token, "verify_firebase_token", fake_verify)

    assert auth.verify_firebase_id_token("signed-id-token", "atelier-kin") == claims
    assert verifier_calls == [("signed-id-token", "atelier-kin")]


@pytest.mark.asyncio
async def test_signup_login_cookie_role_protection_and_logout(account_database):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        assert (await client.get("/api/orders/mine")).status_code == 401
        cross_origin = await client.post(
            "/api/auth/signup",
            headers={"Origin": "https://untrusted.example"},
            json={
                "display_name": "Mina Ito",
                "email": "mina@example.com",
                "password": "good-password-123",
                "role": "buyer",
            },
        )
        assert cross_origin.status_code == 403
        assert account_database.users.documents == []
        signup = await client.post(
            "/api/auth/signup",
            json={
                "display_name": "Mina Ito",
                "email": "Mina@example.com",
                "password": "good-password-123",
                "role": "buyer",
            },
        )
        assert signup.status_code == 201
        account = signup.json()
        assert account["role"] == "buyer"
        assert "password_hash" not in account
        assert "httponly" in signup.headers["set-cookie"].lower()
        assert (
            account_database.users.documents[0]["password_hash"] != "good-password-123"
        )

        current = await client.get("/api/auth/me")
        assert current.status_code == 200
        assert current.json()["email"] == "mina@example.com"

        wrong_role = await client.post(
            "/api/auth/login",
            json={
                "email": "mina@example.com",
                "password": "good-password-123",
                "role": "seller",
            },
        )
        assert wrong_role.status_code == 401

        seller_area = await client.get("/api/products/mine")
        assert seller_area.status_code == 403

        login = await client.post(
            "/api/auth/login",
            json={
                "email": "mina@example.com",
                "password": "good-password-123",
                "role": "buyer",
            },
        )
        assert login.status_code == 200
        assert (await client.post("/api/auth/logout")).status_code == 204
        assert (await client.get("/api/auth/me")).status_code == 401


@pytest.mark.asyncio
async def test_signup_rejects_duplicate_email_and_seller_without_store(
    account_database,
):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        payload = {
            "display_name": "Mina Ito",
            "email": "mina@example.com",
            "password": "good-password-123",
            "role": "buyer",
        }
        assert (await client.post("/api/auth/signup", json=payload)).status_code == 201
        assert (await client.post("/api/auth/signup", json=payload)).status_code == 409
        seller = {**payload, "email": "seller@example.com", "role": "seller"}
        response = await client.post("/api/auth/signup", json=seller)
        assert response.status_code == 422


@pytest.mark.asyncio
async def test_firebase_session_provisions_account_and_enforces_saved_role(
    account_database, monkeypatch
):
    claims_by_token = {
        "buyer-token": {
            "sub": "firebase-buyer-1",
            "email": "buyer@example.com",
            "email_verified": True,
            "name": "Buyer Name",
        }
    }

    def verify_token(token, project_id):
        assert project_id == "atelier-kin-test"
        if token not in claims_by_token:
            raise auth.InvalidFirebaseToken
        return claims_by_token[token]

    monkeypatch.setattr(auth, "verify_firebase_id_token", verify_token)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        body = {
            "id_token": "buyer-token",
            "role": "buyer",
            "display_name": "Mina Ito",
        }
        signup = await client.post("/api/auth/firebase/session", json=body)
        assert signup.status_code == 200
        account = signup.json()
        assert account["email"] == "buyer@example.com"
        assert account["role"] == "buyer"
        assert account["display_name"] == "Mina Ito"
        assert "httponly" in signup.headers["set-cookie"].lower()
        assert len(account_database.users.documents) == 1
        assert account_database.users.documents[0]["firebase_uid"] == "firebase-buyer-1"
        assert "password_hash" not in account_database.users.documents[0]

        same_account = await client.post("/api/auth/firebase/session", json=body)
        assert same_account.status_code == 200
        assert same_account.json()["id"] == account["id"]
        assert len(account_database.users.documents) == 1

        wrong_role = await client.post(
            "/api/auth/firebase/session", json={**body, "role": "seller"}
        )
        assert wrong_role.status_code == 403


@pytest.mark.asyncio
async def test_firebase_session_rejects_invalid_tokens_and_unverified_legacy_link(
    account_database, monkeypatch
):
    claims_by_token = {
        "unverified-token": {
            "sub": "firebase-user-2",
            "email": "mina@example.com",
            "email_verified": False,
            "name": "Mina Ito",
        }
    }

    def verify_token(token, project_id):
        if token not in claims_by_token:
            raise auth.InvalidFirebaseToken
        return claims_by_token[token]

    monkeypatch.setattr(auth, "verify_firebase_id_token", verify_token)
    legacy = {
        "id": "legacy-user",
        "email": "mina@example.com",
        "display_name": "Mina Ito",
        "password_hash": "legacy-hash",
        "role": "buyer",
        "store_name": None,
        "created_at": auth.datetime.now(auth.timezone.utc),
        "token_version": 0,
    }
    account_database.users.documents.append(legacy)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        invalid = await client.post(
            "/api/auth/firebase/session",
            json={"id_token": "invalid-token", "role": "buyer"},
        )
        assert invalid.status_code == 401

        unverified = await client.post(
            "/api/auth/firebase/session",
            json={"id_token": "unverified-token", "role": "buyer"},
        )
        assert unverified.status_code == 409
        assert "firebase_uid" not in account_database.users.documents[0]


@pytest.mark.asyncio
async def test_firebase_session_links_a_verified_legacy_account(
    account_database, monkeypatch
):
    monkeypatch.setattr(
        auth,
        "verify_firebase_id_token",
        lambda token, project_id: {
            "sub": "firebase-existing-buyer",
            "email": "mina@example.com",
            "email_verified": True,
        },
    )
    legacy = {
        "id": "legacy-user",
        "email": "mina@example.com",
        "display_name": "Mina Ito",
        "password_hash": "legacy-hash",
        "role": "buyer",
        "store_name": None,
        "created_at": auth.datetime.now(auth.timezone.utc),
        "token_version": 0,
    }
    account_database.users.documents.append(legacy)
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        linked = await client.post(
            "/api/auth/firebase/session",
            json={"id_token": "verified-token", "role": "buyer"},
        )
        assert linked.status_code == 200
        assert linked.json()["id"] == "legacy-user"
        assert (
            account_database.users.documents[0]["firebase_uid"]
            == "firebase-existing-buyer"
        )
