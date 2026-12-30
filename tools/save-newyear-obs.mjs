// 元旦清晨把網站自己的 24 小時趨勢檔存一份，之後趨勢檔不含跨年前的小時，對照還看得到。由 newyear-wind.yml 執行。
// 5 時的資料到了才存 (1–4 時已補齊)，存過就不再改。用法：node tools/save-newyear-obs.mjs --sites newyear-impact.json --history <檔> --out <檔> [--prev <檔>]
import { readFile, writeFile } from 'node:fs/promises';
import { arg, fail } from './lib/cwa.mjs';
import { newYear } from './fetch-newyear-wind.mjs';

const HOUR = 3600 * 1000, MIN_STATIONS = 60;
const conf = arg('--sites'), file = arg('--history'), out = arg('--out');
if (!conf || !file || !out) fail('缺少 --sites、--history 或 --out');
if (arg('--prev') && await readFile(arg('--prev')).then(() => true, () => false)) { console.log('已經存過'); process.exit(0); }
const { year } = JSON.parse(await readFile(conf, 'utf8')), doc = JSON.parse(await readFile(file, 'utf8'));
const col = Math.round((newYear(year) - Date.parse(doc.start)) / HOUR), has = h => Object.values(doc.stations).filter(s => typeof s.pm25?.[col + h] === 'number').length;
if (col < 4 || has(5) < MIN_STATIONS || has(3) < MIN_STATIONS) { console.log('還沒到齊，或已不含跨年前的小時'); process.exit(0); }
const stations = Object.fromEntries(Object.entries(doc.stations).map(([id, s]) => [id, { pm25: s.pm25.slice(col - 4, col + 6) }]));
await writeFile(out, JSON.stringify({ source: doc.source, start: new Date(newYear(year) - 4 * HOUR).toISOString(), hours: 10, stations }));
console.log(`已存 ${Object.keys(stations).length} 站`);
