"""抓一個測站的 aqx_p_488 全部欄位。用法：fetch.py <siteid> <起始日> <呼叫上限>。每次 1000 筆，約每月 720 筆。"""
import csv, gzip, json, os, sys, time, urllib.parse, urllib.request

KEY = os.environ["MOENV_API_KEY"].strip()
site, since, cap = sys.argv[1], sys.argv[2] + " 00:00", int(sys.argv[3])
calls, rows, seen = 0, [], set()


def page(after: str) -> list[dict[str, str]]:
    global calls
    q = urllib.parse.urlencode({"format": "JSON", "api_key": KEY, "limit": 1000, "offset": 0, "sort": "datacreationdate asc",
                                "filters": f"siteid,EQ,{site}|datacreationdate,GR,{after}"})
    err = ""
    for i in range(4):
        if calls >= cap:
            raise SystemExit(f"到達呼叫上限 {cap}")
        calls += 1
        try:
            with urllib.request.urlopen(f"https://data.moenv.gov.tw/api/v2/aqx_p_488?{q}", timeout=60) as r:
                body = json.load(r)
            got = body if isinstance(body, list) else body["records"]
            return [{k.lower(): "" if v is None else str(v) for k, v in x.items()} for x in got]
        except Exception as e:  # 網址帶 key，訊息先遮掉
            err = f"{type(e).__name__} {e}".replace(KEY, "***")
            time.sleep(3 * 2**i)
    raise SystemExit(f"{after} 之後抓取失敗：{err}")


cur = since
while True:
    got = page(cur)
    if not got:
        got = page(cur)  # API 偶爾回空頁，多問一次
    new = [r for r in got if (r["siteid"], r["datacreationdate"]) not in seen]
    for r in new:
        seen.add((r["siteid"], r["datacreationdate"]))
    rows += new
    print(calls, cur, "->", got[-1]["datacreationdate"] if got else "空", len(got), len(new), flush=True)
    if len(got) < 1000 or not new:
        break
    cur = got[-1]["datacreationdate"]
    time.sleep(1)

os.makedirs("out", exist_ok=True)
cols = sorted({k for r in rows for k in r})
with gzip.open(f"out/{site}.csv.gz", "wt", encoding="utf-8", newline="") as f:
    w = csv.DictWriter(f, cols)
    w.writeheader()
    w.writerows(rows)
print("筆數", len(rows), "呼叫", calls, cols)
