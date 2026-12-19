#!/usr/bin/env python3
"""Read-only health check after the Shopify (store3) handle change of 2026-12-11.

Only public site URLs are used; nothing is written anywhere except a throwaway Shopify cart.
Checks:
  1. Meta/Google feed (/feed/products.xml): every item has g:id and a /products/<handle> link.
  2. Every feed link loads (200) and the page carries that item's g:id (= products.id, the id the
     Meta pixel/CAPI and catalog use).
  3. Cart -> Shopify checkout for a fixed set of products: checkout URL created in store3 ("s3:"),
     no warnings.
  4. A returning visitor's saved cart id from before the change is still accepted.
Exit code 0 = all fine, 1 = something to look at (details printed).
Usage: python3 scripts/monitoring/shopify-handle-check.py
"""
import concurrent.futures as cf
import json
import re
import sys
import urllib.request

SITE = "https://www.jawhara.se"
UA = {"user-agent": "jawhara-handle-check"}
# site product_variants.id of 22 products across bags, wallets, jewelry, rings, gift box
TEST_VARIANTS = [
    "7ef21c90-c8ea-4450-b3b8-40828dbf5187", "e6262be0-d0e6-4dc8-9237-ea44c878194e", "a356ead0-5b55-47cd-ae38-d355b93f8705",
    "41578289-837d-4525-a08b-38ebdf186c91", "5ed5684c-d1d8-4ea4-82d1-d27970fb49c7", "37f8cb71-58d6-418d-b96b-c29684d76050",
    "35539db9-6d30-4445-812c-47461c64ef6e", "134cb8ba-a15e-47a6-a8fd-4542d9faa83e", "34b5d062-3ba9-4df0-9e1f-128262939eee",
    "6db26280-1aa0-4732-84fd-f67588dcf0b1", "0db30251-e2be-4388-9569-2238a5095319", "37afde85-53f2-4211-a06e-83f5cc5bb126",
    "98a298c2-80c1-4e79-988f-7b802c829e2f", "de49d49f-3790-414c-ad6e-7171de82d251", "bd079a72-77bf-4eb4-ae79-7c4def07e98e",
    "5d528775-7dec-44f8-86fe-7db4ebb75029", "0bb86984-b54b-4d5e-93e7-a2ac9e3fbc62", "0f83108f-c1bc-4412-99d5-5a3e22c221d5",
    "ec989598-6865-48b9-8468-ce822379aaee", "5aa3026b-cf12-42b5-8bf1-70a39a2596d5", "e6b9431a-260b-46d2-971d-216c0d8fe5ac",
    "7cbb5567-9021-4e01-b287-024fe8df91a1",
]
OLD_CART = "s3:gid://shopify/Cart/hWNKAsIvCpgVG4q92z3OodN5?key=63ef727379da794fa28944bafd805712"  # created before the change

problems: list[str] = []


def get(url: str) -> tuple[int, str]:
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            return r.status, r.read().decode("utf-8", "ignore")
    except Exception as e:  # noqa: BLE001
        return getattr(e, "code", 0) or 0, str(e)


def post(path: str, body: dict) -> dict:
    req = urllib.request.Request(SITE + path, data=json.dumps(body).encode(), headers={**UA, "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


# 1-2. feed + every product page
status, feed = get(SITE + "/feed/products.xml")
items = re.findall(r"<item>(.*?)</item>", feed, re.S) if status == 200 else []
if status != 200 or not items:
    problems.append(f"feed: status {status}, {len(items)} items")
pairs = []
for it in items:
    gid = re.search(r"<g:id>(.*?)</g:id>", it)
    link = re.search(r"<link>(.*?)</link>", it)
    if not gid or not link or not re.fullmatch(re.escape(SITE) + r"/products/[a-z0-9-]+", link.group(1)):
        problems.append(f"feed item malformed: {it[:120]!r}")
        continue
    pairs.append((gid.group(1), link.group(1)))


def page_ok(pair):
    pid, url = pair
    s, html = get(url)
    return pid, url, s, pid in html


with cf.ThreadPoolExecutor(6) as ex:
    pages = list(ex.map(page_ok, pairs))
bad_pages = [p for p in pages if not (p[2] == 200 and p[3])]
for p in bad_pages[:20]:
    problems.append(f"product page {p[1]}: status {p[2]}, product id present={p[3]}")
print(f"feed items: {len(items)} | product pages OK (200 + product id): {len(pages) - len(bad_pages)}/{len(pages)}")

# 3. cart -> Shopify checkout
try:
    d = post("/api/shopify-cart/sync", {"lines": [{"variantId": v, "qty": 1} for v in TEST_VARIANTS]})
    ok = bool(d.get("checkoutUrl")) and str(d.get("shopifyCartId", "")).startswith("s3:") and d.get("warnings") == []
    print(f"checkout test: {'OK' if ok else 'PROBLEM'} | total {d.get('shopifyTotal')} | warnings {d.get('warnings')}")
    if not ok:
        problems.append(f"checkout: {json.dumps(d)[:300]}")
except Exception as e:  # noqa: BLE001
    problems.append(f"checkout request failed: {e}")

# 4. returning visitor's saved cart
try:
    d = post("/api/shopify-cart/sync", {"shopifyCartId": OLD_CART, "lines": [{"variantId": TEST_VARIANTS[8], "qty": 1}]})
    ok = bool(d.get("checkoutUrl")) and d.get("warnings") == []
    print(f"saved cart from before the change: {'OK' if ok else 'PROBLEM'} (reused={d.get('shopifyCartId') == OLD_CART})")
    if not ok:
        problems.append(f"saved cart: {json.dumps(d)[:300]}")
except Exception as e:  # noqa: BLE001
    problems.append(f"saved cart request failed: {e}")

if problems:
    print("PROBLEMS:")
    for p in problems:
        print(" -", p)
    sys.exit(1)
print("ALL OK")
