"""過去跨年前後的測站變化，寫進 newyear-impact.json 的 past。
用法：python tools/analysis/newyear_history.py --moenv <aqx_p_488 月檔資料夾> --conf newyear-impact.json
2025 元旦 1–3 時來源的 PM2.5 幾乎都缺，所以只算 2024 和 2026。"""
import argparse, glob, json
import numpy as np, pandas as pd

# 名稱、緯度、經度 (約略位置)。2024：nownews.com/news/6332891；2026：supertaste.tvbs.com.tw/food/357231、中央社 202512310316 (澎湖)。只列零點施放的
SITES = {
 2024: [('台北 101',25.0338,121.5645),('龍潭大池',24.864,121.2115),('新竹大湳雅公園',24.8235,120.9655),('麗寶樂園',24.3229,120.6976),('劍湖山',23.6186,120.5772),('日月潭',23.8644,120.9119),
        ('台南市政府',22.992,120.185),('高雄夢時代',22.595,120.306),('義大世界',22.7285,120.4055),('花蓮東大門',23.972,121.612)],
 2026: [('台北 101',25.0338,121.5645),('樂天桃園棒球場',25.0005,121.2005),('新竹大湳雅公園',24.8235,120.9655),('六福村',24.8202,121.1816),('台中水湳',24.184,120.652),('麗寶樂園',24.3229,120.6976),
        ('雲林縣立田徑場',23.701,120.529),('劍湖山',23.6186,120.5772),('日月潭水社',23.8644,120.9119),('日月潭伊達邵',23.8496,120.9288),('清境農場',24.046,121.161),('台南市政府',22.992,120.185),
        ('高雄夢時代',22.595,120.306),('義大世界',22.7285,120.4055),('花蓮東大門',23.972,121.612),('金門莒光公園',24.427,118.323),('澎湖縣政府',23.57,119.579)]}
a = argparse.ArgumentParser(); a.add_argument('--moenv', required=True); a.add_argument('--conf', required=True); a = a.parse_args()
months = [m for y in SITES for m in (f'{y-1}-12', f'{y}-01')]
d = pd.concat([pd.read_csv(f, dtype=str) for f in glob.glob(f'{a.moenv}/*.csv.gz') if any(m in f for m in months)])
d = d.dropna(subset=['siteid', 'datacreationdate'])
d['id'] = d.siteid.astype(int); d['t'] = pd.to_datetime(d.datacreationdate); d['v'] = pd.to_numeric(d['pm2.5'], errors='coerce')
d.loc[(d.v < 0) | (d.v > 900), 'v'] = np.nan
d = d.drop_duplicates(['id', 't']); p = d.pivot(index='t', columns='id', values='v')
info = d.sort_values('t').groupby('id')[['sitename', 'county', 'latitude', 'longitude']].last()
H = lambda m, h: m + pd.Timedelta(hours=h)
def rise(m):
    b, c = p.loc[H(m, -3):m], p.loc[H(m, 1):H(m, 3)]
    r = c.max() - b.mean(); r[(b.notna().sum() < 2) | (c.notna().sum() < 2)] = np.nan
    return r
num = lambda v: None if pd.isna(v) else round(float(v), 1) if v % 1 else int(v)
years, p95s = {}, {}
for y, sites in SITES.items():
    n = pd.Timestamp(f'{y}-01-01'); days = [n + pd.Timedelta(days=q) for q in range(-14, 15) if q]
    O = pd.DataFrame({m: rise(m) for m in days}); r = rise(n); q = O.quantile(.95, axis=1); q[O.notna().sum(axis=1) < 20] = np.nan
    st = {}
    for i in p.columns:
        if pd.isna(r[i]) or pd.isna(q[i]): continue
        hrs = [p[i].get(H(n, h), np.nan) for h in range(-4, 5)]
        st[str(i)] = dict(hrs=[num(v) for v in hrs], usual=[num(np.nanmedian([p[i].get(H(m, h), np.nan) for m in days])) for h in range(-4, 5)], p95=round(float(q[i]), 1))
        p95s.setdefault(i, []).append(float(q[i]))
    usual = int(O.apply(lambda c: (c > q) & (c >= 10)).sum().median())
    years[y] = dict(sites=[list(s) for s in sites], usual_count=usual, stations=st)
    print(y, len(st), '站，明顯升高', int(((r > q) & (r >= 10)).sum()), '，平常每晚中位', usual)
c = json.load(open(a.conf, encoding='utf-8'))
c['past'] = dict(source='環境部 aqx_p_488', stations={str(i): [info.sitename[i], info.county[i], round(float(info.latitude[i]), 4), round(float(info.longitude[i]), 4), round(float(np.mean(v)), 1)] for i, v in sorted(p95s.items())}, years=years, check=c.get('past', {}).get('check'))
head = json.dumps({k: v for k, v in c.items() if k != 'past'}, ensure_ascii=False, indent=1)[:-2]
open(a.conf, 'w', encoding='utf-8').write(head + ',\n "past": ' + json.dumps(c['past'], ensure_ascii=False, separators=(',', ':')) + '\n}\n')
