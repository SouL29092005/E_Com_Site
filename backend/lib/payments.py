import hashlib
import hmac
import json
import logging
import os
import time
from decimal import Decimal, ROUND_HALF_UP
from urllib.parse import quote

import httpx

logger = logging.getLogger(__name__)
STRIPE_API = "https://api.stripe.com/v1"


class PaymentConfigurationError(Exception):
    pass


class PaymentGatewayError(Exception):
    pass


def stripe_secret_key() -> str:
    secret_key = os.environ.get("STRIPE_SECRET_KEY", "").strip()
    if not secret_key:
        raise PaymentConfigurationError("Stripe payments are not configured")
    return secret_key


def stripe_webhook_secret() -> str:
    webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "").strip()
    if not webhook_secret:
        raise PaymentConfigurationError("Stripe webhook is not configured")
    return webhook_secret


async def _stripe_request(
    method: str,
    path: str,
    data: dict | None = None,
    idempotency_key: str | None = None,
) -> dict:
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.request(
                method,
                f"{STRIPE_API}{path}",
                auth=(stripe_secret_key(), ""),
                data=data,
                headers=(
                    {"Idempotency-Key": idempotency_key}
                    if idempotency_key
                    else None
                ),
            )
        response.raise_for_status()
        result = response.json()
    except httpx.HTTPStatusError as exc:
        logger.error("Stripe API returned HTTP %s", exc.response.status_code)
        raise PaymentGatewayError("Payment provider could not process the request") from exc
    except (httpx.HTTPError, ValueError) as exc:
        logger.exception("Could not reach Stripe API")
        raise PaymentGatewayError("Payment provider is unavailable") from exc
    if not isinstance(result, dict):
        raise PaymentGatewayError("Payment provider returned an invalid response")
    return result


async def create_checkout_session(
    order_id: str,
    total_amount: float,
    email: str,
    frontend_url: str,
) -> dict:
    frontend_url = frontend_url.rstrip("/")
    amount_cents = int(
        (Decimal(str(total_amount)) * 100).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
    )
    return await _stripe_request(
        "POST",
        "/checkout/sessions",
        {
            "mode": "payment",
            "payment_method_types[0]": "card",
            "success_url": f"{frontend_url}/?session_id={{CHECKOUT_SESSION_ID}}",
            "cancel_url": f"{frontend_url}/?payment=cancel&order_id={order_id}",
            "client_reference_id": order_id,
            "customer_email": email,
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][product_data][name]": f"Atelier Kin order {order_id}",
            "line_items[0][price_data][unit_amount]": str(amount_cents),
            "line_items[0][quantity]": "1",
        },
        idempotency_key=order_id,
    )


async def retrieve_checkout_session(session_id: str) -> dict:
    return await _stripe_request(
        "GET", f"/checkout/sessions/{quote(session_id, safe='')}"
    )


async def expire_checkout_session(session_id: str) -> dict:
    return await _stripe_request(
        "POST", f"/checkout/sessions/{quote(session_id, safe='')}/expire"
    )


def verify_stripe_webhook(
    payload: bytes, signature_header: str, webhook_secret: str
) -> dict:
    try:
        signature_parts = [
            part.split("=", 1)
            for part in signature_header.split(",")
            if "=" in part
        ]
        timestamp = int(next(value for key, value in signature_parts if key == "t"))
        signatures = [
            value for key, value in signature_parts if key == "v1"
        ]
    except (StopIteration, ValueError) as exc:
        raise ValueError("Invalid Stripe signature") from exc

    if abs(time.time() - timestamp) > 300:
        raise ValueError("Expired Stripe signature")

    signed_payload = str(timestamp).encode() + b"." + payload
    expected_signature = hmac.new(
        webhook_secret.encode(), signed_payload, hashlib.sha256
    ).hexdigest()
    if not any(
        hmac.compare_digest(expected_signature, signature)
        for signature in signatures
    ):
        raise ValueError("Invalid Stripe signature")

    try:
        event = json.loads(payload)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise ValueError("Invalid Stripe event payload") from exc
    if not isinstance(event, dict):
        raise ValueError("Invalid Stripe event payload")
    return event
