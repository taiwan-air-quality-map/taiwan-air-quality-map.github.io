// 每站抓 2023-12-01 到 2026-11-30，只留計算要用的欄位。已有檔案的站跳過，中斷後可接著抓；到呼叫上限就停。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { download } from './tools/fetch-moenv.mjs';
const { ids, cap } = JSON.parse(await readFile('batch.json', 'utf8'));
const FROM = '2023-12-01 00:00', END = '2026-12-01 00:00', COLS = ['aqi', 'pollutant', 'pm2.5', 'pm2.5_avg', 'pm10_avg', 'no2', 'so2'];
const norm = t => String(t).replaceAll('/', '-').slice(0, 16);
let calls = 0, stop = false;
await mkdir('raw', { recursive: true });
async function station(id) {
    if (existsSync(`raw/${id}.json.gz`)) return;
    const rows = new Map(), sites = [];
    let cur = '2023-11-30 23:00';
    for (;;) {
        if (stop || calls >= cap) { stop = true; console.log(`停止：${id} 未完成，已呼叫 ${calls}`); return; }
        calls++;
        const raw = await download('aqx_p_488', `&limit=1000&offset=0&sort=datacreationdate%20asc&filters=${encodeURIComponent(`siteid,EQ,${id}|datacreationdate,GR,${cur}`)}`);
        const got = Array.isArray(raw) ? raw : raw.records ?? [], before = rows.size;
        for (const r of got) {
            const t = norm(r.datacreationdate);
            if (t < FROM || t >= END || rows.has(t)) continue;
            rows.set(t, [t, ...COLS.map(c => r[c] ?? '')]);
            const at = `${r.sitename}|${Number(r.longitude).toFixed(4)}|${Number(r.latitude).toFixed(4)}`;
            if (sites.at(-1)?.[1] !== at) sites.push([t, at]);
        }
        const last = got.at(-1)?.datacreationdate;
        if (got.length < 1000 || norm(last) >= END || last === cur || (rows.size === before && !got.length)) break;
        cur = last;
    }
    await writeFile(`raw/${id}.json.gz`, gzipSync(JSON.stringify({ id, cols: ['t', ...COLS], sites, rows: [...rows.values()] })));
    console.log(id, rows.size, '累計呼叫', calls, sites.length > 1 ? JSON.stringify(sites.slice(0, 4)) : '');
}
const queue = [...ids];
try { await Promise.all([1, 2, 3].map(async () => { while (queue.length && !stop) await station(queue.shift()); })); }
catch (e) { stop = true; console.log('::error::', String(e.message).slice(0, 200)); process.exitCode = 1; }
console.log('總呼叫', calls);
