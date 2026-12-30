"""取氣象署 WRF 3 公里模式 (M-A0064，公開檔案，不需授權碼) 在各煙火地點上空約 200 公尺的風。
每個時間一檔約 180 MB，所以只在模式有新的一輪時才下載。由 .github/workflows/newyear-wind.yml 執行。
用法：python fetch-newyear-wrf.py <newyear-impact.json> <上一版 newyear-wind.json> <輸出檔>"""
import datetime as dt, json, math, sys, urllib.request
import eccodes as ec
import numpy as np

BASE = 'https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Model/M-A0064-'
HEIGHT = 200     # 公尺 (離地)：高空煙火大致爆開的高度，是假設值
LEVELS = (1000, 925, 850)
UTC = dt.timezone.utc


def run_time():
    # GRIB2 第 1 節的第 13–19 位元組是模式起始時間；檔頭另有 16 位元組
    req = urllib.request.Request(BASE + '000.grb2', headers={'Range': 'bytes=0-63'})
    b = urllib.request.urlopen(req, timeout=60).read()[16:]
    return dt.datetime(int.from_bytes(b[12:14], 'big'), b[14], b[15], b[16], tzinfo=UTC)


def at_height(p):
    """由離地 10 公尺和各氣壓層內插到離地 HEIGHT 公尺；地面以下的氣壓層不用。"""
    ground = p['gh1000'] + (1000 - p['sp'] / 100) * 8.3
    prof = [(10, p['10u'], p['10v'])] + [(p[f'gh{l}'] - ground, p[f'u{l}'], p[f'v{l}']) for l in LEVELS if p[f'gh{l}'] - ground > 40]
    z, u, v = zip(*prof)
    return [round(float(np.interp(HEIGHT, z, c)), 2) for c in (u, v)]


def read_step(step, valid, sites):
    b = urllib.request.urlopen(f'{BASE}{step:03d}.grb2', timeout=300).read()
    vals, idx, pos = {}, None, 0
    while (pos := b.find(b'GRIB', pos)) >= 0:
        size = int.from_bytes(b[pos + 8:pos + 16], 'big')
        g = ec.codes_new_from_message(b[pos:pos + size])
        pos += size
        sn, lv = ec.codes_get(g, 'shortName'), ec.codes_get(g, 'level')
        name = sn if sn in ('10u', '10v', 'sp') else f'{sn}{lv}' if sn in ('u', 'v', 'gh') and lv in LEVELS else None
        if name:
            t = dt.datetime.strptime(f"{ec.codes_get(g, 'validityDate')}{ec.codes_get(g, 'validityTime'):04d}", '%Y%m%d%H%M').replace(tzinfo=UTC)
            if t != valid: raise ValueError(f'{step:03d} 的時間是 {t}，不是 {valid}（新舊檔案交替中）')
            if ec.codes_get(g, 'uvRelativeToGrid'): raise ValueError('風向是相對格網，不是相對正北')
            if idx is None:
                la, lo = ec.codes_get_array(g, 'latitudes'), ec.codes_get_array(g, 'longitudes')
                idx = {s['id']: int(np.argmin((la - s['lat']) ** 2 + ((lo - s['lng']) * math.cos(math.radians(s['lat']))) ** 2)) for s in sites}
            v = ec.codes_get_values(g)
            for s, i in idx.items(): vals.setdefault(s, {})[name] = float(v[i])
        ec.codes_release(g)
    return {s: at_height(p) for s, p in vals.items()}


def main():
    conf, prev, out = sys.argv[1:4]
    doc = json.load(open(conf, encoding='utf-8'))
    try: old = json.load(open(prev, encoding='utf-8')).get('wrf')
    except (OSError, ValueError): old = None
    run = run_time()
    iso = lambda t: t.strftime('%Y-%m-%dT%H:%MZ')
    if old and old['run'] == iso(run):
        json.dump(old, open(out, 'w')); print('模式沒有新的一輪，沿用', old['run']); return
    ny = dt.datetime(doc['year'] - 1, 12, 31, 16, tzinfo=UTC)
    times = [t for t in (ny - dt.timedelta(hours=4), ny + dt.timedelta(hours=2), ny + dt.timedelta(hours=8)) if 0 <= (t - run).total_seconds() / 3600 <= 84]
    if len(times) < 2: raise SystemExit(f'模式 {iso(run)} 沒有涵蓋跨年夜')
    steps = [read_step(int((t - run).total_seconds() // 3600), t, doc['sites']) for t in times]
    json.dump({'run': iso(run), 'height': HEIGHT, 'times': [iso(t) for t in times],
               'sites': {s['id']: [st[s['id']] for st in steps] for s in doc['sites']}}, open(out, 'w'))
    print('模式', iso(run), '時間', [iso(t) for t in times])


if __name__ == '__main__':
    main()
