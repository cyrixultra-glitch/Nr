"""
Stripe catalog setup — idempotent. Run once (or after a fresh sandbox
provision) to create Products + Prices with stable lookup_keys that the
backend/frontend reference by name (never by hardcoded price_xxx id).

Products for F150//TUNE:
- Pro Unlock (one-time)         → lookup_key "pro_unlock"       $9.99
- Support: Coffee (one-time)    → lookup_key "support_coffee"   $5.00
- Support: Beer (one-time)      → lookup_key "support_beer"     $10.00
- Support: Tank of gas (one-time) → lookup_key "support_gas"    $50.00
"""
import os
import stripe
from dotenv import load_dotenv

load_dotenv("/app/backend/.env")
stripe.api_key = os.environ.get("STRIPE_SECRET_KEY") or "sk_test_emergent"

# Digital products — SaaS tax code is appropriate for Pro Unlock,
# general digital for tips/donations.
CATALOG = [
    {
        "emergent_product_id": "f150tune_pro_unlock",
        "name": "F150//TUNE Pro Unlock",
        "description": "Unlocks Pro features: unlimited AI tune generations, priority support, and cloud sync (web only).",
        "tax_code": "txcd_10103001",  # SaaS
        "prices": [
            {"lookup_key": "pro_unlock", "amount": 999, "currency": "usd"},  # $9.99
        ],
    },
    {
        "emergent_product_id": "f150tune_support_coffee",
        "name": "Support F150//TUNE — Coffee",
        "description": "Buy the developer a coffee — helps keep the app free and open.",
        "tax_code": "txcd_10000000",  # digital / general
        "prices": [
            {"lookup_key": "support_coffee", "amount": 500, "currency": "usd"},  # $5
        ],
    },
    {
        "emergent_product_id": "f150tune_support_beer",
        "name": "Support F150//TUNE — Beer",
        "description": "Buy the developer a beer — keeps the servers running.",
        "tax_code": "txcd_10000000",
        "prices": [
            {"lookup_key": "support_beer", "amount": 1000, "currency": "usd"},  # $10
        ],
    },
    {
        "emergent_product_id": "f150tune_support_gas",
        "name": "Support F150//TUNE — Tank of Gas",
        "description": "Fill 'er up — huge thanks for keeping this project alive.",
        "tax_code": "txcd_10000000",
        "prices": [
            {"lookup_key": "support_gas", "amount": 5000, "currency": "usd"},  # $50
        ],
    },
]


def get_or_create_product(entry):
    """Idempotent by metadata.emergent_product_id."""
    for p in stripe.Product.list(active=True, limit=100).auto_paging_iter():
        if p.to_dict().get("metadata", {}).get("emergent_product_id") == entry["emergent_product_id"]:
            return p
    return stripe.Product.create(
        name=entry["name"],
        description=entry.get("description"),
        tax_code=entry.get("tax_code"),
        metadata={"managed_by": "emergent", "emergent_product_id": entry["emergent_product_id"]},
    )


def ensure_price(product, spec):
    """Idempotent — replaces price if amount/currency changed."""
    existing = stripe.Price.list(lookup_keys=[spec["lookup_key"]], active=True, limit=1).data
    if existing and (existing[0].unit_amount != spec["amount"] or existing[0].currency != spec["currency"]):
        stripe.Price.modify(existing[0].id, active=False)
        existing = []
    if not existing:
        kwargs = dict(
            product=product.id,
            unit_amount=spec["amount"],
            currency=spec["currency"],
            lookup_key=spec["lookup_key"],
            transfer_lookup_key=True,
        )
        if spec.get("interval"):
            kwargs["recurring"] = {"interval": spec["interval"]}
        return stripe.Price.create(**kwargs)
    return existing[0]


def main():
    for entry in CATALOG:
        product = get_or_create_product(entry)
        print(f"✓ Product: {product.name} (id={product.id})")
        for spec in entry["prices"]:
            price = ensure_price(product, spec)
            print(f"    ✓ Price: {spec['lookup_key']} → ${spec['amount']/100:.2f} {spec['currency']}")


if __name__ == "__main__":
    main()
