// 空氣時鐘的統計檔：一個測站在每一季、每個小時，AQI 超過 100 的時間比例。網頁 (air-clock.js) 只讀算好的結果。
// 來源是環境部歷史資料集 aqx_p_488。只用官方欄位：AQI，以及官方算好的移動平均與小時值。
//
// 用法：
//   MOENV_API_KEY=<key> node tools/build-air-clock.mjs --fetch 54 --since 2023-12-01 --save <原始檔.json.gz>
//   node tools/build-air-clock.mjs --input-dir <每站一檔的資料夾> --from 2023-12-01 --to 2026-11-30 --out-dir air-clock
//   node tools/build-air-clock.mjs --input <原始檔.json.gz> --from 2023-12-01 --to 2026-11-30 --out air-clock/54.json
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SEASONS = { winter: [12, 1, 2], spring: [3, 4, 5], summer: [6, 7, 8], autumn: [9, 10, 11] };
const THRESHOLD = 100;            // 環境部：101 起是「對敏感族群不健康」
const NEW_SCALE = '2025-01-01 01:00';   // 環境部 114 年起改用較嚴的分界；這一筆之前的 AQI 要換算，前後才能比
const BLOCK_DAYS = 7, ROUNDS = 2000;    // 信賴區間：以連續 7 天為一組重抽，因為壞空氣常連續好幾天
const RARE = 5;                   // 每個時段都低於 5% 的季節不分較差較好，畫面寫「整天都很少偏高」(air-clock.js 用同一個數字)
const MIN_YEARS = 3;              // 少於三年不下「較差／較好」
const MOVED_DEG = 0.02;           // 座標改變超過約 2 公里當作搬家，只用現在位置的資料；更小的多半是座標更正
const MIN_HOURS = 60;             // 某年某小時少於這麼多筆就不拿來判斷各年是否一致

// 114 年起的分界（環境部空氣品質監測網）。[官方欄位, 各級下限, 各級上限, 小數位]
const A_LO = [0, 51, 101, 151, 201, 301, 401], A_HI = [50, 100, 150, 200, 300, 400, 500];
const SCALE = [
    ['pm2.5_avg', [0, 12.5, 30.5, 50.5, 125.5, 225.5, 325.5], [12.4, 30.4, 50.4, 125.4, 225.4, 325.4, 500.4], 1],
    ['pm10_avg', [0, 31, 76, 191, 355, 425, 505], [30, 75, 190, 354, 424, 504, 604], 0],
    ['no2', [0, 22, 101, 361], [21, 100, 360, 649], 0],
    ['so2', [0, 9, 66, 161], [8, 65, 160, 304], 0]
];
const num = v => { const n = v === '' || v === null || v === undefined ? NaN : Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
const round = (x, d) => Math.floor(x * 10 ** d + 0.5 + 1e-9) / 10 ** d;

export function subIndex(value, lo, hi, digits) {
    const x = round(value, digits), i = hi.findIndex(h => x <= h + 1e-9);
    return i < 0 ? 500 : Math.round(A_LO[i] + (x - lo[i]) * (A_HI[i] - A_LO[i]) / (hi[i] - lo[i]));
}

// 一筆紀錄在「現行分界」下的 AQI。
// 舊紀錄：微粒、NO2、SO2 的分界變嚴，用官方平均值重算；臭氧 8 小時的分界沒變，由官方 AQI 帶進來，所以取兩者較大的。
export function currentAqi(r) {
    const aqi = num(r.aqi);
    if (aqi === null || r.t >= NEW_SCALE) return aqi;
    if (num(r['pm2.5_avg']) === null) return null;
    return Math.max(aqi, ...SCALE.map(([k, ...s]) => (num(r[k]) === null ? 0 : subIndex(num(r[k]), ...s))));
}

// 分批抓的精簡格式 { cols, rows, sites } → 和官方紀錄一樣的物件；sites 是 [起始時間, 站名|經度|緯度]
export const expand = doc => doc.rows.map(r => Object.fromEntries(doc.cols.map((c, i) => [c === 't' ? 'datacreationdate' : c, r[i]])));
const places = sites => sites.map(([t, s]) => [t, ...s.split('|').slice(1).map(Number)]).filter(s => s[1] > 0 && s[2] > 0);
// 現在的位置，給網頁找「離你最近的測站」
export const lastPlace = sites => { const [, lng, lat] = places(sites).at(-1); return { lat, lng }; };
export function siteSince(sites) {
    const at = places(sites), now = at.at(-1);
    if (!now) return null;
    const i = at.findLastIndex(s => Math.abs(s[1] - now[1]) > MOVED_DEG || Math.abs(s[2] - now[2]) > MOVED_DEG);
    return i < 0 ? null : at[i + 1][0].slice(0, 10);
}

export function normalize(raw) {
    const seen = new Map();
    for (const row of raw) {
        const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.toLowerCase(), v]));
        const t = String(r.datacreationdate ?? '').replaceAll('/', '-').slice(0, 16);
        if (/^\d{4}-\d{2}-\d{2} \d{2}:00$/.test(t) && !seen.has(t)) seen.set(t, { ...r, t });
    }
    return [...seen.values()].sort((a, b) => (a.t < b.t ? -1 : 1));
}

const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
// 固定種子，同一份資料每次算出來都一樣
function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// 每小時和「整天平均」差多少：lo、hi 是單一小時的 95% 區間；strong 是 24 小時一起看仍有 95% 把握的小時
// (一次比 24 個小時，只看單一小時的區間會有兩成多的季節標到碰巧的時段，見 02_data/air_clock_check.md)
export function hourIntervals(days, rounds = ROUNDS, seed = 54) {
    const rand = rng(seed), n = days.length, diffs = Array.from({ length: 24 }, () => []);
    for (let b = 0; b < rounds; b++) {
        const sum = Array(24).fill(0), cnt = Array(24).fill(0);
        for (let left = n; left > 0; left -= BLOCK_DAYS) {
            const s = Math.floor(rand() * Math.max(1, n - BLOCK_DAYS + 1));
            for (let i = s; i < Math.min(n, s + Math.min(left, BLOCK_DAYS)); i++) for (let h = 0; h < 24; h++) if (days[i][h] !== null) { sum[h] += days[i][h]; cnt[h]++; }
        }
        const share = sum.map((x, h) => (cnt[h] ? x / cnt[h] : null)), all = sum.reduce((a, c) => a + c, 0) / cnt.reduce((a, c) => a + c, 0);
        share.forEach((x, h) => { if (x !== null) diffs[h].push(x - all); });
    }
    const m = diffs.map(mean), se = diffs.map((d, h) => (d.length ? Math.sqrt(mean(d.map(x => (x - m[h]) ** 2))) : 0));
    const worst = Array.from({ length: rounds }, (_, b) => Math.max(...diffs.map((d, h) => (se[h] > 0 && d.length === rounds ? Math.abs(d[b] - m[h]) / se[h] : 0)))).sort((x, y) => x - y), limit = worst[Math.ceil(rounds * 0.95) - 1];
    return diffs.map((d, h) => { const v = [...d].sort((x, y) => x - y); return v.length ? { lo: v[Math.floor(v.length * 0.025)], hi: v[Math.ceil(v.length * 0.975) - 1], strong: se[h] > 0 ? Math.abs(m[h]) / se[h] > limit : Math.abs(m[h]) > 0 } : { lo: 0, hi: 0, strong: false }; });
}

// lean：1 通常較差、-1 通常較好、0 看不出差別或各年不一致。
// 1. 要同時符合：三年都在當年整天平均的同一邊，而且 95% 區間不含 0。
// 2. 兩段同方向的時段只隔一兩個小時、中間合計也在同一邊，就連成一段。
// 3. 每一段至少連續兩小時，而且要有一個小時在「24 小時一起看」時仍站得住 (strong)，否則整段不標。
export function leans(share, byYear, yearMean, ci, all) {
    const side = share.map((_, h) => { const s = byYear.map((y, i) => (y[h] === null ? 0 : Math.sign(y[h] - yearMean[i]))); return s.length >= MIN_YEARS && s.every(x => x === s[0]) ? s[0] : 0; });
    const base = side.map((s, h) => (s > 0 && ci[h].lo > 0 ? 1 : s < 0 && ci[h].hi < 0 ? -1 : 0)), at = (a, h) => a[(h + 48) % 24], lean = [...base];
    for (let h = 0; h < 24; h++) for (const gap of [1, 2]) {
        const v = base[h], mid = Array.from({ length: gap }, (_, i) => (h + 1 + i) % 24);
        if (v !== 0 && at(base, h + gap + 1) === v && mid.every(m => base[m] === 0 && share[m] !== null && Math.sign(share[m] - all) === v)) for (const m of mid) lean[m] = v;
    }
    return lean.map((v, h) => {
        if (v === 0) return 0;
        const run = [h];
        for (const step of [1, -1]) for (let k = h + step; run.length < 24 && at(lean, k) === v; k += step) run.push((k + 48) % 24);
        return run.length >= 2 && run.some(x => ci[x].strong) ? v : 0;
    });
}

export function build(raw, { from, to, id, name, since = null }) {
    const start = since && since > from ? since : from;
    const rows = normalize(raw).filter(r => r.t >= `${start} 00:00` && r.t <= `${to} 23:59`).map(r => ({ r, day: r.t.slice(0, 10), h: Number(r.t.slice(11, 13)), m: Number(r.t.slice(5, 7)), y: Number(r.t.slice(0, 4)), v: currentAqi(r) }));
    const seasons = {};
    for (const [key, months] of Object.entries(SEASONS)) {
        const q = rows.filter(x => months.includes(x.m)), ok = q.filter(x => x.v !== null);
        const yearOf = x => (x.m === 12 ? x.y + 1 : x.y), years = [...new Set(ok.map(yearOf))].sort();
        const byHour = list => Array.from({ length: 24 }, (_, h) => list.filter(x => x.h === h));
        const pct = list => (list.length ? 100 * list.filter(x => x.v > THRESHOLD).length / list.length : null);
        const hours = byHour(ok), share = hours.map(pct);
        const yearly = years.map(y => byHour(ok.filter(x => yearOf(x) === y))), byYear = yearly.map(hs => hs.map(l => (l.length >= MIN_HOURS ? pct(l) : null)));
        const yearMean = years.map(y => pct(ok.filter(x => yearOf(x) === y)));
        const days = new Map();
        for (const x of ok) { if (!days.has(x.day)) days.set(x.day, Array(24).fill(null)); days.get(x.day)[x.h] = x.v > THRESHOLD ? 100 : 0; }
        const rare = Math.max(0, ...share) < RARE, lean = rare ? Array(24).fill(0) : leans(share, byYear, yearMean, hourIntervals([...days.values()]), pct(ok));
        const worse = ok.filter(x => lean[x.h] === 1 && x.v > THRESHOLD);
        const d1 = x => (x === null ? null : Math.round(x * 10) / 10);
        seasons[key] = {
            n: ok.length, days: days.size, mean: d1(pct(ok)), share: share.map(d1), count: hours.map(l => l.length), lean,
            years: years.map((y, i) => ({ year: y, mean: d1(yearMean[i]), share: byYear[i].map(d1) })),
            // 「通常較差」的時段裡，超過 100 的有多少比例主要是臭氧 8 小時平均造成的
            o3_share: worse.length ? Math.round(100 * worse.filter(x => /臭氧/.test(x.r.pollutant ?? '') && num(x.r.aqi) === x.v).length / worse.length) : null,
            pm25: byHour(q).map(l => d1(mean(l.map(x => num(x.r['pm2.5'])).filter(v => v !== null))))
        };
    }
    return { schema_version: 1, station_id: `moenv:${id}`, name, period_start: start, period_end: to, ...(start === from ? {} : { site_since: start }), threshold: THRESHOLD, source: '環境部 aqx_p_488 空氣品質指標(AQI)歷史資料', seasons };
}

const isMain = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const arg = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
    const save = async (file, body) => { await mkdir(path.dirname(path.resolve(file)), { recursive: true }); await writeFile(file, body); };
    if (arg('--fetch')) {
        // 一站一個月約 720 筆，一次最多 1000 筆；三年約 27 次呼叫，和即時更新共用每日 5,000 次額度
        const { download } = await import('./fetch-moenv.mjs');
        const rows = [], seen = new Set();
        for (let cur = `${arg('--since')} 00:00`, p = 0; p < 80; p++) {
            const raw = await download('aqx_p_488', `&limit=1000&offset=0&sort=datacreationdate%20asc&filters=${encodeURIComponent(`siteid,EQ,${arg('--fetch')}|datacreationdate,GR,${cur}`)}`);
            const got = Array.isArray(raw) ? raw : raw.records ?? [], fresh = got.filter(r => !seen.has(r.datacreationdate));
            for (const r of fresh) { seen.add(r.datacreationdate); rows.push(r); }
            if (got.length < 1000 || !fresh.length) break;
            cur = got.at(-1).datacreationdate;
        }
        await save(arg('--save'), gzipSync(JSON.stringify(rows)));
        console.log(`${rows.length} 筆 → ${arg('--save')}`);
    } else if (arg('--input-dir')) {
        // 全國：資料夾裡每站一個 <站號>.json.gz (精簡格式)，輸出每站一檔加目錄
        const dir = arg('--input-dir'), files = (await readdir(dir)).filter(f => /^\d+\.json\.gz$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)), stations = [];
        for (const f of files) {
            const d = JSON.parse(gunzipSync(await readFile(path.join(dir, f))));
            const doc = build(expand(d), { from: arg('--from'), to: arg('--to'), id: d.id, name: d.sites.at(-1)[1].split('|')[0], since: siteSince(d.sites) });
            await save(path.join(arg('--out-dir'), `${d.id}.json`), `${JSON.stringify(doc)}\n`);
            stations.push({ id: d.id, name: doc.name, ...lastPlace(d.sites) });
            console.log(d.id, doc.name, doc.site_since ?? '', Object.entries(doc.seasons).map(([k, s]) => `${k}:${s.n}/${s.years.length}年/差${Math.max(...s.lean) > 0 ? s.lean.flatMap((v, h) => (v === 1 ? h : [])).join('.') : '-'}/好${s.lean.flatMap((v, h) => (v === -1 ? h : [])).join('.') || '-'}`).join(' '));
        }
        await save(path.join(arg('--out-dir'), 'index.json'), `${JSON.stringify({ schema_version: 1, stations })}\n`);
    } else {
        const raw = JSON.parse(gunzipSync(await readFile(arg('--input'))));
        const doc = build(raw, { from: arg('--from'), to: arg('--to'), id: String(raw[0].siteid), name: raw.at(-1).sitename });
        await save(arg('--out'), `${JSON.stringify(doc)}\n`);
        for (const [k, s] of Object.entries(doc.seasons)) console.log(k, `n=${s.n}`, `較差 ${s.lean.flatMap((v, h) => (v === 1 ? h : []))}`, `較好 ${s.lean.flatMap((v, h) => (v === -1 ? h : []))}`, `臭氧 ${s.o3_share}%`);
    }
}
