// 用過去兩次跨年檢查「推估會經過的測站，是不是比較常升高」。風用當時煙火地點 20 公里內測站的實測，不是預報，所以比真正的預報樂觀。
// 用法：node tools/analysis/newyear_check.mjs --wind <newyear_check_wind.json> [--write]   加 --write 時把結果寫回 newyear-impact.json 與 02_data/newyear_check.md
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('../../newyear-impact.js');
const i = process.argv.indexOf('--wind'), file = i > 0 ? process.argv[i + 1] : '02_data/newyear_check_wind.json';
const conf = JSON.parse(await readFile('newyear-impact.json', 'utf8')), past = JSON.parse(await readFile(file, 'utf8'));
const g = { pass: [0, 0], near: [0, 0], far: [0, 0] }, by = {}, lines = [];
for (const [year, sites] of Object.entries(past)) {
    by[year] = { pass: [0, 0], near: [0, 0], far: [0, 0] };
    const runs = sites.map((s, k) => {
        const site = { ...s, start: `${year}-01-01T00:00:00+08:00` }, t0 = Date.parse(site.start), times = s.wind.map((_, h) => t0 + h * 3600e3), vals = s.wind.map(M.vec);
        const tracks = M.simulate(site, { lo: { times, vals }, hi: { times, vals: vals.map(([a, b]) => [a * 1.5, b * 1.5]) } }, 7 + k);
        lines.push(`| ${year} | ${s.name} | ${M.describe(M.summarize(tracks))} |`);
        return { site, tracks };
    });
    for (const [id, x] of Object.entries(conf.past.years[year].stations)) {
        const [, , lat, lng] = conf.past.stations[id], r = M.rise(x.hrs.slice(1, 5), x.hrs.slice(5, 8));
        const k = runs.some(q => M.passing(q.site, q.tracks, { lat, lng }) >= M.PASS_SHARE) ? 'pass' : runs.some(q => Math.hypot((lng - q.site.lng) * 111.32 * Math.cos(lat * Math.PI / 180), (lat - q.site.lat) * 110.57) <= 15) ? 'near' : 'far';
        for (const t of [g, by[year]]) { t[k][1]++; if (r.diff >= M.RISE && r.diff > x.p95) t[k][0]++; }
    }
}
const pct = ([a, b]) => `${a}／${b}（${Math.round(a / b * 100)}%）`;
const md = `# 跨年煙塵方向推估：用 2024、2026 元旦檢查

明顯升高：1 到 3 時最高，減 21 到 0 時平均，達 ${M.RISE} μg/m³ 以上，且超過該站前後 14 天同時段升幅的 95%。
風用煙火地點 20 公里內環境部測站的實測（不用中壢、林森、土城、鳳山、復興、樹林），高處風用 1.5 倍。

| 年 | 推估會經過 | 15 公里內但不經過 | 更遠 |
|---|---|---|---|
${Object.entries(by).map(([y, t]) => `| ${y} | ${pct(t.pass)} | ${pct(t.near)} | ${pct(t.far)} |`).join('\n')}
| 合計 | ${pct(g.pass)} | ${pct(g.near)} | ${pct(g.far)} |

結論：離煙火近的測站比較常升高；推估會經過的測站，沒有比附近其他測站更常升高。方向推估目前沒有得到驗證。

| 年 | 煙火 | 推估 |
|---|---|---|
${lines.join('\n')}
`;
console.log(md);
if (process.argv.includes('--write')) {
    const s = await readFile('newyear-impact.json', 'utf8');
    await writeFile('newyear-impact.json', s.replace(/"check":(null|\{[^}]*\})/, `"check":${JSON.stringify(g)}`));
    await writeFile('02_data/newyear_check.md', md);
}
