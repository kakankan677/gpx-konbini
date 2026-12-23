"""関東周辺のコンビニの位置を OpenStreetMap から 1 回だけ取得し、data/stores.js に保存する。

使い方: python3 fetch_stores.py
サーバーが混んでいるときは間隔を倍にしながら数回だけ再試行する。更新は数か月に 1 回で足りる。
"""
import datetime
import json
import subprocess
import sys
import time
from pathlib import Path

# 南, 西, 北, 東（関東 1 都 6 県と、富士・軽井沢・那須の周辺）
AREA = (34.85, 138.30, 37.20, 140.95)
QUERY = f'[out:json][timeout:120][bbox:{",".join(map(str, AREA))}];nwr["shop"="convenience"];out center tags;'
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
WAITS = [0, 15, 30, 60, 120]
OUT = Path(__file__).parent / "data" / "stores.js"


def ask(url):
    r = subprocess.run(
        ["curl", "-sS", "-m", "150", "-A", "gpx-konbini/0.1", "--data-urlencode", "data=" + QUERY, url],
        capture_output=True, text=True,
    )
    try:
        body = json.loads(r.stdout)
    except ValueError:
        return None, (r.stderr or r.stdout[-200:]).strip()
    if body.get("remark"):
        return None, body["remark"]
    if len(body["elements"]) < 5000:
        return None, f'件数が少なすぎる: {len(body["elements"])}'
    return body, None


def main():
    for wait in WAITS:
        time.sleep(wait)
        for url in SERVERS:
            body, error = ask(url)
            if body:
                save(body)
                return
            print(f"{url}: {error}", file=sys.stderr, flush=True)
    sys.exit("取得できなかった。時間をおいて再実行する")


def save(body):
    stores = []
    for e in body["elements"]:
        at = e.get("center", e)
        t = e.get("tags", {})
        # 看板の名前を優先し、なければ brand を使う
        stores.append([round(at["lat"], 5), round(at["lon"], 5), t.get("name") or t.get("brand") or "", t.get("branch", "")])
    stores.sort()
    meta = {
        "fetched": datetime.date.today().isoformat(),
        "area": AREA,
        "source": "© OpenStreetMap contributors (ODbL)",
    }
    rows = ",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in stores)
    OUT.write_text(
        f"var STORES_META = {json.dumps(meta, ensure_ascii=False)};\nvar STORES = [\n{rows}\n];\n", encoding="utf-8"
    )
    print(f"{len(stores)} 件を {OUT} に保存（{OUT.stat().st_size / 1e6:.1f}MB）")


if __name__ == "__main__":
    main()
