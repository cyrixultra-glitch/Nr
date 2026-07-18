"""
Stripe Payments (Flow A — Emergent-managed claimable sandbox).

Endpoints:
- POST /api/payments/checkout          → create checkout session
- GET  /api/payments/status/{sid}      → poll payment status (unauth)
- POST /api/stripe/webhook             → Stripe webhook receiver
- GET  /api/payments/products          → public list of products for the frontend

Data:
- MongoDB `payment_transactions` collection stores minimal state
  (session_id, lookup_key, amount, currency, status, payment_status,
   optional email/user_id, timestamps). No PII beyond email.
- SEC: `/status/{sid}` returns only session_id/status/payment_status.
"""
from __future__ import annotations
import os
from datetime import datetime, timezone
from typing import Optional

import stripe
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from motor.motor_asyncio import AsyncIOMotorClient

router = APIRouter()

stripe.api_key = os.environ.get("STRIPE_SECRET_KEY") or "sk_test_emergent"
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET", "")

_client = AsyncIOMotorClient(os.environ["MONGO_URL"])
_db = _client[os.environ.get("DB_NAME", "app")]
_txns = _db["payment_transactions"]

# US + digital catalog → full SMP eligibility, but we fall back gracefully
# if Stripe rejects (some sandbox accounts aren't yet eligible).
TAX_MODE = "full"


# ── Frontend-facing catalog description ─────────────────────────────────────
PUBLIC_CATALOG = [
    {"lookup_key": "pro_unlock",      "label": "Pro Unlock",     "price_usd": 9.99,  "kind": "unlock", "blurb": "Unlimited AI tune generations, priority support, cloud sync (web only)."},
    {"lookup_key": "support_coffee",  "label": "Coffee",         "price_usd": 5.00,  "kind": "tip",    "blurb": "Buy the dev a coffee."},
    {"lookup_key": "support_beer",    "label": "Beer",           "price_usd": 10.00, "kind": "tip",    "blurb": "Buy the dev a beer."},
    {"lookup_key": "support_gas",     "label": "Tank of Gas",    "price_usd": 50.00, "kind": "tip",    "blurb": "Fill 'er up. Huge thanks."},
]


@router.get("/payments/products")
async def list_products():
    """Static catalog for the frontend to render the pay wall."""
    return {"products": PUBLIC_CATALOG}


class CheckoutRequest(BaseModel):
    lookup_key: str
    quantity: int = Field(1, ge=1, le=10)
    origin_url: str
    email: Optional[str] = None


@router.post("/payments/checkout")
async def create_checkout(req: CheckoutRequest):
    # Look up the price by stable lookup_key (never hardcode price_xxx).
    prices = stripe.Price.list(lookup_keys=[req.lookup_key], active=True, limit=1).data
    if not prices:
        raise HTTPException(400, f"Price not found for lookup_key '{req.lookup_key}'")
    price = prices[0]

    kwargs = dict(
        line_items=[{"price": price.id, "quantity": req.quantity}],
        mode="subscription" if price.recurring else "payment",
        success_url=f"{req.origin_url}/payment/success?session_id={{CHECKOUT_SESSION_ID}}",
        cancel_url=f"{req.origin_url}/payment/cancel",
        metadata={"lookup_key": req.lookup_key, "email": req.email or ""},
    )
    if req.email:
        kwargs["customer_email"] = req.email

    # Initialized to None to satisfy static analysis — every branch inside
    # the try block below assigns it before the outer `except` re-raises,
    # so this defensive default is only reached if a Stripe call raises a
    # non-StripeError (e.g. network reset) that escapes the outer handler.
    session = None
    try:
        if TAX_MODE == "full":
            try:
                session = stripe.checkout.Session.create(**kwargs, managed_payments={"enabled": True})
            except stripe.error.InvalidRequestError as e:
                msg = (getattr(e, "user_message", "") or "").lower()
                if "managed payments" in msg or "ineligible" in msg:
                    # Sandbox not yet eligible for SMP — fall back to automatic_tax
                    session = stripe.checkout.Session.create(
                        **kwargs, automatic_tax={"enabled": True}, billing_address_collection="required",
                    )
                else:
                    raise
        elif TAX_MODE == "calc_only":
            session = stripe.checkout.Session.create(
                **kwargs, automatic_tax={"enabled": True}, billing_address_collection="required",
            )
        else:
            session = stripe.checkout.Session.create(**kwargs)
    except stripe.error.StripeError as e:
        raise HTTPException(500, f"Stripe error: {e.user_message or str(e)}")

    if session is None:
        # Belt-and-suspenders — should be unreachable, but never trust
        # third-party SDK behavior across versions.
        raise HTTPException(500, "Stripe returned no session (unexpected — please retry)")

    await _txns.insert_one({
        "session_id": session.id,
        "email": req.email,
        "lookup_key": req.lookup_key,
        "amount": (price.unit_amount or 0) * req.quantity,
        "currency": price.currency,
        "status": "initiated",
        "payment_status": "pending",
        "created_at": datetime.now(timezone.utc),
        "updated_at": datetime.now(timezone.utc),
    })
    return {"checkout_url": session.url, "session_id": session.id}


@router.get("/payments/status/{session_id}")
async def get_status(session_id: str):
    record = await _txns.find_one({"session_id": session_id})
    if not record:
        raise HTTPException(404, "Transaction not found")

    # Webhook fallback — poll Stripe directly if still pending. Same
    # idempotent guard as the webhook so whichever wins first sticks.
    if record.get("payment_status") != "paid":
        try:
            s = stripe.checkout.Session.retrieve(session_id)
            if s.payment_status == "paid" or s.status == "complete":
                await _txns.update_one(
                    {"session_id": session_id, "payment_status": {"$ne": "paid"}},
                    {"$set": {
                        "status": "completed",
                        "payment_status": "paid",
                        "stripe_subscription_id": s.subscription,
                        "stripe_payment_intent_id": s.payment_intent,
                        "updated_at": datetime.now(timezone.utc),
                    }},
                )
                record = await _txns.find_one({"session_id": session_id})
        except stripe.error.StripeError:
            pass

    return {
        "session_id": record["session_id"],
        "status": record["status"],
        "payment_status": record["payment_status"],
    }


@router.post("/stripe/webhook")
async def stripe_webhook(request: Request):
    payload = await request.body()
    sig = request.headers.get("stripe-signature", "")
    try:
        event = stripe.Webhook.construct_event(payload, sig, STRIPE_WEBHOOK_SECRET)
    except stripe.error.SignatureVerificationError:
        raise HTTPException(400, "Invalid signature")

    obj = event["data"]["object"]
    t = event["type"]
    now = datetime.now(timezone.utc)

    if t == "checkout.session.completed":
        await _txns.update_one(
            {"session_id": obj["id"], "payment_status": {"$ne": "paid"}},
            {"$set": {
                "status": "completed",
                "payment_status": obj.get("payment_status", "paid"),
                "stripe_subscription_id": obj.get("subscription"),
                "stripe_payment_intent_id": obj.get("payment_intent"),
                "updated_at": now,
            }},
        )
    elif t == "checkout.session.async_payment_succeeded":
        await _txns.update_one(
            {"session_id": obj["id"]},
            {"$set": {"payment_status": "paid", "updated_at": now}},
        )
    elif t == "checkout.session.async_payment_failed":
        await _txns.update_one(
            {"session_id": obj["id"]},
            {"$set": {"status": "failed", "payment_status": "failed", "updated_at": now}},
        )
    elif t == "checkout.session.expired":
        await _txns.update_one(
            {"session_id": obj["id"]},
            {"$set": {"status": "expired", "payment_status": "expired", "updated_at": now}},
        )
    elif t == "charge.refunded":
        await _txns.update_one(
            {"stripe_payment_intent_id": obj.get("payment_intent")},
            {"$set": {"status": "refunded", "payment_status": "refunded", "updated_at": now}},
        )

    return {"status": "ok"}
