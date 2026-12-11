"""Fetch today's Nepal gold and silver rates (set by FENEGOSIDA) into prices.json.

Reads Ashesh's rate widget, which is made to be shown on other sites; Hamro Patro is the backup
(it refuses GitHub's servers, but works from a home connection).

Run by .github/workflows/prices.yml. The app reads prices.json from this site, because the
price pages themselves don't let other web apps read them. Keeps the old file if anything fails.
"""
import json, sys, urllib.request
from datetime import datetime, timezone

import re

URL = "https://www.hamropatro.com/gold"
WIDGET = "https://www.ashesh.com.np/gold/widget.php"
UA = {"User-Agent": "Mozilla/5.0 (newspaper label printer; daily price check)"}


def from_widget():
    html = urllib.request.urlopen(urllib.request.Request(WIDGET, headers=UA), timeout=30).read().decode("utf-8")
    text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html.split("<body", 1)[-1]))
    date = datetime.strptime(re.search(r"(\d{1,2}-[A-Z][a-z]{2}-\d{4})", text).group(1), "%d-%b-%Y").date().isoformat()
    gold = re.search(r"Gold Hallmark Fine gold 9999[\s▶]*([\d.]+) Tola", text).group(1)
    silver = re.search(r"Silver[\s▶]*([\d.]+) Tola", text).group(1)
    return ({"tola": round(float(gold)), "change": None, "date": date},
            {"tola": round(float(silver)), "change": None, "date": date}, "FENEGOSIDA via Ashesh")


def from_hamropatro():
    html = urllib.request.urlopen(urllib.request.Request(URL, headers=UA), timeout=30).read().decode("utf-8")
    seg, _ = json.JSONDecoder().raw_decode(html, html.index('{"name":"Gold-Silver Price"'))
    items = {i.get("symbol"): i for i in seg["items"]}
    return per_tola(items["HALMARK"]), per_tola(items["SILVER"]), "FENEGOSIDA via Hamro Patro"


def per_tola(item):
    for p in item.get("prices", []):
        if "tola" in p.get("name", "").lower():
            hist = p.get("history") or []
            now = p["price"]["price"]
            prev = next((h["price"] for h in hist if h["date"] < p["price"]["date"]), None)
            return {"tola": round(now), "change": None if prev is None else round(now - prev), "date": p["price"]["date"]}
    return None


def main():
    try:
        old = json.load(open("prices.json", encoding="utf-8"))
    except (OSError, ValueError):
        old = {}
    for get in (from_widget, from_hamropatro):
        try:
            gold, silver, source = get(); break
        except Exception as e:  # try the next source
            print(get.__name__, "failed:", e)
    else:
        sys.exit("No source worked")
    for k, x in (("gold", gold), ("silver", silver)):       # the widget has no change: work it out from the last rate
        prev = old.get(k) or {}
        if x["change"] is None and prev.get("tola"):
            x["change"] = x["tola"] - prev["tola"] if prev.get("date", "") < x["date"] else prev.get("change")
    if not (gold and silver and 50_000 < gold["tola"] < 2_000_000 and 500 < silver["tola"] < 50_000):
        sys.exit(f"Prices look wrong: {gold} {silver}")
    out = {"date": gold["date"], "gold": gold, "silver": silver, "source": source,
           "checked": datetime.now(timezone.utc).isoformat(timespec="minutes")}
    if {k: old.get(k) for k in ("date", "gold", "silver")} == {k: out[k] for k in ("date", "gold", "silver")}:
        print("No change"); return
    json.dump(out, open("prices.json", "w", encoding="utf-8"), indent=1)
    print("Updated", out)


if __name__ == "__main__":
    main()
