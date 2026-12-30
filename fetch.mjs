// 抓一個測站的 aqx_p_488 全部欄位，用網站現用的下載程式。node fetch.mjs <siteid> <起始日> <頁數上限>
import { writeFile, mkdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { download } from './tools/fetch-moenv.mjs';
const [site, since, cap] = process.argv.slice(2);
const rows = [], seen = new Set();
let cur = `${since} 00:00`;
for (let p = 0; p < Number(cap); p++) {
    const f = encodeURIComponent(`siteid,EQ,${site}|datacreationdate,GR,${cur}`);
    const raw = await download('aqx_p_488', `&limit=1000&offset=0&sort=datacreationdate%20asc&filters=${f}`);
    const got = Array.isArray(raw) ? raw : raw.records ?? [];
    let fresh = 0;
    for (const r of got) { const k = r.datacreationdate; if (!seen.has(k)) { seen.add(k); rows.push(r); fresh++; } }
    console.log(p + 1, cur, '->', got.at(-1)?.datacreationdate, got.length, fresh);
    if (got.length < 1000 || !fresh) break;
    cur = got.at(-1).datacreationdate;
}
await mkdir('out', { recursive: true });
await writeFile(`out/${site}.json.gz`, gzipSync(JSON.stringify(rows)));
console.log('筆數', rows.length, Object.keys(rows[0] ?? {}).join(','));
