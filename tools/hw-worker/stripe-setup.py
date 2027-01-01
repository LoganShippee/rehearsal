#!/usr/bin/env python3
"""Set up Rehearsal's plan in a Stripe account: the two prices, the early-teacher code, the Manage billing page and the webhook.

  tools/hw-worker/stripe-setup.py KEY_FILE SERVER_URL WEBHOOK_SECRET_OUT [--live]

Safe to run again: it finds what it made before and only adds what is missing. Other products are left alone.
The key is read from a file and never printed. A live key is refused unless --live is given (only with Logan's OK).
Stripe shows a webhook's signing secret once, when it is made, so it is written to WEBHOOK_SECRET_OUT (private file).
"""
import json, os, sys, urllib.error, urllib.parse, urllib.request

VERSION = "2025-03-31.basil"  # same as src/stripe-sync.js
PRICES = {"rehearsal_monthly": ("month", 900), "rehearsal_annual": ("year", 7900)}  # same as PRICE in web/hw-billing.js
EARLY_CODE = "EARLY49"  # $30 off the first year
# Needed for Managed Payments, where Stripe is the seller and files the sales tax: "Software as a service, personal use".
TAX_CODE = "txcd_10103000"
EVENTS = ["checkout.session.completed", "invoice.paid", "invoice.payment_failed",
          "customer.subscription.updated", "customer.subscription.deleted"]  # same as PLAN_EVENTS in src/billing.js


def main():
    args = [a for a in sys.argv[1:] if a != "--live"]
    if len(args) != 3:
        sys.exit(__doc__)
    key = open(args[0]).read().strip()
    live = "--live" in sys.argv
    if not key.startswith(("sk_live_", "rk_live_") if live else ("sk_test_", "rk_test_")):
        sys.exit("Refused: this isn't a %s key." % ("live" if live else "test"))
    hook_url = args[1].rstrip("/") + "/api/billing/webhook"

    def call(method, path, params=()):
        data = urllib.parse.urlencode(list(params))
        url = "https://api.stripe.com/v1/" + path + ("?" + data if method == "GET" and data else "")
        req = urllib.request.Request(url, method=method, data=data.encode() if method == "POST" else None,
                                     headers={"Authorization": "Bearer " + key, "Stripe-Version": VERSION})
        try:
            return json.load(urllib.request.urlopen(req, timeout=30))
        except urllib.error.HTTPError as e:
            sys.exit("Stripe said no to %s %s: %s" % (method, path, json.load(e).get("error", {}).get("message")))

    found = {p["lookup_key"]: p for p in call("GET", "prices", [("active", "true")] + [("lookup_keys[]", k) for k in PRICES])["data"]}
    product = next((p["product"] for p in found.values()), None) or call("POST", "products", [
        ("name", "Rehearsal plan")])["id"]
    call("POST", "products/" + product, [("tax_code", TAX_CODE), ("description",
        "Online Homework and Scan & Fix for one teacher. Paid monthly: 10 scans a month. Paid yearly: unlimited scans.")])
    for look, (interval, amount) in PRICES.items():
        if look not in found:
            found[look] = call("POST", "prices", [("product", product), ("currency", "usd"), ("unit_amount", amount),
                                                  ("recurring[interval]", interval), ("lookup_key", look)])
        elif found[look]["unit_amount"] != amount:
            sys.exit("%s already exists at a different price. Change it by hand in Stripe." % look)
        if found[look]["tax_behavior"] == "unspecified":  # can be set once
            call("POST", "prices/" + found[look]["id"], [("tax_behavior", "exclusive")])
        print(look, found[look]["id"])

    if not call("GET", "promotion_codes", [("code", EARLY_CODE)])["data"]:
        coupon = call("POST", "coupons", [("name", "First year $49"), ("amount_off", 3000), ("currency", "usd"), ("duration", "once")])["id"]
        # the minimum keeps it to the yearly plan
        call("POST", "promotion_codes", [("coupon", coupon), ("code", EARLY_CODE),
                                         ("restrictions[minimum_amount]", PRICES["rehearsal_annual"][1]),
                                         ("restrictions[minimum_amount_currency]", "usd"),
                                         ("restrictions[first_time_transaction]", "true")])
    print("code", EARLY_CODE)

    portal = [
        ("business_profile[privacy_policy_url]", "https://app.rehearsalmusic.com/privacy.html"),
        ("business_profile[terms_of_service_url]", "https://rehearsalmusic.com/terms"),
        ("features[subscription_cancel][enabled]", "true"),
        ("features[subscription_cancel][mode]", "at_period_end"),
        ("features[subscription_cancel][proration_behavior]", "none"),
        ("features[payment_method_update][enabled]", "true"),
        ("features[invoice_history][enabled]", "true"),
        ("features[subscription_update][enabled]", "true"),
        ("features[subscription_update][default_allowed_updates][]", "price"),
        ("features[subscription_update][proration_behavior]", "always_invoice"),
        ("features[subscription_update][products][0][product]", product),
    ] + [("features[subscription_update][products][0][prices][]", found[k]["id"]) for k in PRICES]
    default = call("GET", "billing_portal/configurations", [("is_default", "true")])["data"]
    print("manage billing page", call("POST", "billing_portal/configurations" + ("/" + default[0]["id"] if default else ""), portal)["id"])

    if any(h["url"] == hook_url for h in call("GET", "webhook_endpoints", [("limit", 100)])["data"]):
        print("webhook already there (its secret can only be read in the Stripe Dashboard)")
    else:
        hook = call("POST", "webhook_endpoints", [("url", hook_url), ("api_version", VERSION)] + [("enabled_events[]", e) for e in EVENTS])
        with os.fdopen(os.open(args[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
            f.write(hook["secret"])
        print("webhook", hook["id"])


main()
