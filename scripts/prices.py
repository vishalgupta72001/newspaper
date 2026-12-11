"""Fetch today's Nepal gold and silver rates (FENEGOSIDA, as listed on Hamro Patro) into prices.json.

Run by .github/workflows/prices.yml. The app reads prices.json from this site, because the
price pages themselves don't let other web apps read them. Keeps the old file if anything fails.
"""
import json, sys, urllib.request
from datetime import datetime, timezone

URL = "https://www.hamropatro.com/gold"


def per_tola(item):
    for p in item.get("prices", []):
        if "tola" in p.get("name", "").lower():
            hist = p.get("history") or []
            now = p["price"]["price"]
            prev = next((h["price"] for h in hist if h["date"] < p["price"]["date"]), None)
            return {"tola": round(now), "change": None if prev is None else round(now - prev), "date": p["price"]["date"]}
    return None


def main():
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (newspaper label printer; daily price check)"})
    html = urllib.request.urlopen(req, timeout=30).read().decode("utf-8")
    seg, _ = json.JSONDecoder().raw_decode(html, html.index('{"name":"Gold-Silver Price"'))
    items = {i.get("symbol"): i for i in seg["items"]}
    gold, silver = per_tola(items["HALMARK"]), per_tola(items["SILVER"])
    if not (gold and silver and 50_000 < gold["tola"] < 2_000_000 and 500 < silver["tola"] < 50_000):
        sys.exit(f"Prices look wrong: {gold} {silver}")
    out = {"date": gold["date"], "gold": gold, "silver": silver, "source": "FENEGOSIDA via Hamro Patro",
           "checked": datetime.now(timezone.utc).isoformat(timespec="minutes")}
    try:
        old = json.load(open("prices.json", encoding="utf-8"))
        if {k: old.get(k) for k in ("date", "gold", "silver")} == {k: out[k] for k in ("date", "gold", "silver")}:
            print("No change"); return
    except (OSError, ValueError):
        pass
    json.dump(out, open("prices.json", "w", encoding="utf-8"), indent=1)
    print("Updated", out)


if __name__ == "__main__":
    main()
