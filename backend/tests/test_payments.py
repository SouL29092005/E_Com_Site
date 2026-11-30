import hashlib
import hmac
import json
import time

import pytest

from lib import payments


class FakeResponse:
    def raise_for_status(self):
        return None

    def json(self):
        return {"id": "cs_test_checkout", "url": "https://checkout.stripe.test"}


@pytest.mark.asyncio
async def test_checkout_session_uses_server_total_and_configured_return_urls(monkeypatch):
    observed = {}

    class FakeClient:
        def __init__(self, timeout):
            assert timeout == 15.0

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc_value, traceback):
            return None

        async def request(self, method, url, auth, data, headers):
            observed.update(method=method, url=url, auth=auth, data=data, headers=headers)
            return FakeResponse()

    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_value")
    monkeypatch.setattr(payments.httpx, "AsyncClient", FakeClient)

    session = await payments.create_checkout_session(
        "ATK-ORDER",
        39.65,
        "mina@example.com",
        "http://localhost:3000/",
    )

    assert session["id"] == "cs_test_checkout"
    assert observed["method"] == "POST"
    assert observed["auth"] == ("sk_test_value", "")
    assert observed["headers"] == {"Idempotency-Key": "ATK-ORDER"}
    assert observed["data"]["payment_method_types[0]"] == "card"
    assert observed["data"]["line_items[0][price_data][unit_amount]"] == "3965"
    assert (
        observed["data"]["success_url"]
        == "http://localhost:3000/?session_id={CHECKOUT_SESSION_ID}"
    )
    assert observed["data"]["customer_email"] == "mina@example.com"


def test_stripe_webhook_requires_a_valid_timestamped_signature():
    secret = "whsec_test_value"
    timestamp = int(time.time())
    payload = json.dumps({"type": "checkout.session.completed"}).encode()
    digest = hmac.new(
        secret.encode(),
        str(timestamp).encode() + b"." + payload,
        hashlib.sha256,
    ).hexdigest()
    event = payments.verify_stripe_webhook(
        payload, f"t={timestamp},v1={digest}", secret
    )

    assert event["type"] == "checkout.session.completed"
    with pytest.raises(ValueError):
        payments.verify_stripe_webhook(
            payload, f"t={timestamp},v1={digest}", "whsec_wrong"
        )
