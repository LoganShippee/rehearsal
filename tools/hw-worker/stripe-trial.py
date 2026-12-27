#!/usr/bin/env python3
"""Try buying, cancelling and failed payments on the STAGING server with Stripe's pretend money (about a minute).

  tools/hw-worker/stripe-trial.py TEST_KEY_FILE

Makes its own fake teachers and deletes them at the end. Refuses anything but a Stripe test key.
The app's own "check with Stripe" button is never used here, so a pass also proves Stripe's messages (the webhook) arrive.
"""
import json, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor

API = "https://rehearsal-hw-staging.logan-shippee.workers.dev"
KEY = open(sys.argv[1]).read().strip()
if not KEY.startswith(("sk_test_", "rk_test_")):
    sys.exit("Refused: this isn't a test key.")
RUN = str(int(time.time()))


def http(method, url, headers, data):
    req = urllib.request.Request(url, method=method, data=data, headers={"User-Agent": "rehearsal-staging-trial/1.0", **headers})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        return e.code, json.load(e)


def stripe(method, path, *params):
    q = urllib.parse.urlencode(params)
    get = method == "GET"
    code, d = http(method, "https://api.stripe.com/v1/" + path + ("?" + q if get and q else ""),
                   {"Authorization": "Bearer " + KEY, "Stripe-Version": "2025-03-31.basil"}, None if get else q.encode())
    if code >= 400:
        raise RuntimeError("Stripe %s: %s" % (path, d["error"].get("message")))
    return d


class Teacher:
    def __init__(self, name):
        self.name, self.token = name, None
        email = "trial.%s.%s@example.test" % (name, RUN)
        d = self.call("POST", "/api/auth/teacher/email/start", {"email": email})[1]
        self.token = self.call("POST", "/api/auth/teacher/email/verify", {"email": email, "code": d["devCode"], "name": name})[1]["token"]
        self.id = self.me()["teacher"]["id"]

    def call(self, method, path, body=None):
        h = {"Content-Type": "application/json"}
        if self.token:
            h["Authorization"] = "Bearer " + self.token
        return http(method, API + path, h, None if body is None else json.dumps(body).encode())

    def me(self):
        return self.call("GET", "/api/auth/teacher/me")[1]

    def check(self, what, ok, detail=""):
        print("%s %-9s %s %s" % ("ok  " if ok else "FAIL", self.name, what, "" if ok else detail), flush=True)
        if not ok:
            raise AssertionError(what)

    def until(self, what, test):
        t = time.time()
        while True:
            me = self.me()
            if test(me):
                return self.check("%s (%.0fs)" % (what, time.time() - t), True)
            if time.time() - t > 40:
                return self.check(what, False, json.dumps([me["teacher"].get("plan"), me.get("scan")]))
            time.sleep(2)

    def checkout(self, interval="annual"):
        return self.call("POST", "/api/billing/checkout", {
            "interval": interval, "price": {"monthly": "$9/month", "annual": "$79/year"}[interval]})

    def customer(self):
        """The Stripe customer our server made, found through the checkout page it opened."""
        code, d = self.checkout()
        self.check("checkout page opens", code == 200 and d["url"].startswith("https://checkout.stripe.com/"), str(d))
        s = stripe("GET", "checkout/sessions/" + d["sessionId"])
        self.check("checkout is $79 and takes codes", s["amount_total"] == 7900 and s["allow_promotion_codes"], str(s["amount_total"]))
        return s["customer"]

    def subscribe(self, look, card="pm_card_visa"):
        self.cus = getattr(self, "cus", None) or self.customer()
        self.card(card)
        price = stripe("GET", "prices", ("lookup_keys[]", look))["data"][0]["id"]
        self.sub = stripe("POST", "subscriptions", ("customer", self.cus), ("items[0][price]", price),
                          ("metadata[teacher_id]", self.id))["id"]  # the tag our checkout adds

    def card(self, card):
        pm = stripe("POST", "payment_methods/%s/attach" % card, ("customer", self.cus))["id"]
        stripe("POST", "customers/" + self.cus, ("invoice_settings[default_payment_method]", pm))


status = lambda m: m["teacher"]["plan"]["status"]


def scans(t):
    f = [("%02x" % i) * 32 for i in range(4)]
    used = lambda i: t.call("POST", "/api/scan/used", {"file": f[i]})[1]["scan"]
    may = lambda i: t.call("GET", "/api/scan/access?file=" + f[i])[1]["scan"]
    t.check("starts with 2 scans", may(0)["left"] == 2, str(may(0)))
    used(0); used(0)
    t.check("same file twice counts once", may(1)["left"] == 1, str(may(1)))
    used(1)
    t.check("third file is stopped", not may(2)["allowed"], str(may(2)))
    t.check("an already scanned file still works", may(0)["allowed"], str(may(0)))
    t.subscribe("rehearsal_monthly")
    t.until("monthly plan has 10 scans", lambda m: status(m) == "active" and m["scan"].get("plan") == "monthly" and m["scan"]["left"] == 10)
    t.check("third file now allowed", may(2)["allowed"])
    used(2)
    t.check("and is counted", may(3)["left"] == 9, str(may(3)))
    item = stripe("GET", "subscriptions/" + t.sub)["items"]["data"][0]["id"]
    year = stripe("GET", "prices", ("lookup_keys[]", "rehearsal_annual"))["data"][0]["id"]
    stripe("POST", "subscriptions/" + t.sub, ("items[0][id]", item), ("items[0][price]", year))
    t.until("switching to yearly removes the limit", lambda m: m["scan"].get("unlimited"))


def cancel(t):
    t.subscribe("rehearsal_annual")
    t.until("yearly plan is active", lambda m: status(m) == "active")
    code, d = t.checkout("monthly")
    t.check("can't buy a second plan", code == 409, str(d))
    code, d = t.call("POST", "/api/billing/portal", {})
    t.check("Manage billing opens", code == 200 and "billing.stripe.com" in d["url"], str(d))
    stripe("POST", "subscriptions/" + t.sub, ("cancel_at_period_end", "true"))
    time.sleep(6)
    t.check("canceled but paid up: still active", status(t.me()) == "active")
    stripe("DELETE", "subscriptions/" + t.sub)
    t.until("plan over: read-only", lambda m: status(m) == "canceled" and not m["teacher"]["plan"]["canWrite"])
    t.check("classes still open", t.call("GET", "/api/classes")[0] == 200)
    t.check("can buy again", t.checkout()[0] == 200)


def failed(t):
    t.subscribe("rehearsal_monthly")
    t.until("monthly plan is active", lambda m: status(m) == "active")
    t.card("pm_card_chargeCustomerFail")
    s = stripe("POST", "subscriptions/" + t.sub, ("billing_cycle_anchor", "now"), ("proration_behavior", "none"),
               ("payment_behavior", "allow_incomplete"), ("expand[]", "latest_invoice"))
    t.until("card fails: still works, in the 7 days", lambda m: status(m) == "past_due" and m["teacher"]["plan"]["canWrite"])
    t.card("pm_card_visa")
    stripe("POST", "invoices/%s/pay" % s["latest_invoice"]["id"])
    t.until("new card: active again", lambda m: status(m) == "active")


def leave(t):
    t.subscribe("rehearsal_annual")
    code, d = t.call("DELETE", "/api/teacher/account", {"confirm": "DELETE"})
    t.check("account deleted right after paying", code == 200, str(d))
    t.token = None
    t.check("Stripe stopped billing", stripe("GET", "subscriptions/" + t.sub)["status"] == "canceled")


def run(job):
    t = None
    try:
        t = Teacher(job.__name__)
        job(t)
        return True
    except AssertionError:
        return False
    except Exception as e:
        print("FAIL %-9s %s: %s" % (job.__name__, type(e).__name__, e), flush=True)
        return False
    finally:
        if t and t.token:
            code = t.call("DELETE", "/api/teacher/account", {"confirm": "DELETE"})[0]
            print("     %-9s fake teacher removed (%s)" % (t.name, code), flush=True)
        if t and getattr(t, "cus", None):
            stripe("DELETE", "customers/" + t.cus)


with ThreadPoolExecutor(4) as pool:
    results = list(pool.map(run, [scans, cancel, failed, leave]))
print("%d of %d trials passed" % (sum(results), len(results)))
sys.exit(0 if all(results) else 1)
