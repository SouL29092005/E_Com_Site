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
    yield database
    app.dependency_overrides.clear()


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
