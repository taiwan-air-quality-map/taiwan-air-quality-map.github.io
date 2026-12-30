// 跨年夜各煙火地點的預報風，整理成網頁讀取的 newyear-wind.json。由 .github/workflows/newyear-wind.yml 執行。
//   地面風：氣象署鄉鎮預報 F-D0047-093 (每 3 小時，風向是 8 方位、風速是整數 m/s)，取煙火地點所在鄉鎮
//   高處風：氣象署 WRF 3 公里模式離地約 200 公尺 (每 6 小時)，由 fetch-newyear-wrf.py 先取好；沒有時只用地面風
// 零點前 30 分鐘起不再更新 (frozen)：元旦才能拿「放煙火之前的推估」和實測對照。
// 用法：CWA_API_KEY=<授權碼> node tools/fetch-newyear-wind.mjs --sites newyear-impact.json --out <輸出檔> [--wrf <檔>] [--prev <上一版>] [--input <JSON>] [--now <時間>]
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { arg, downloadJson, fail, field, key, restUrl } from './lib/cwa.mjs';

const DATASET = 'F-D0047-093';
const HOUR = 3600 * 1000;
const COUNTY = { 宜蘭縣: 1, 桃園市: 5, 新竹縣: 9, 苗栗縣: 13, 彰化縣: 17, 南投縣: 21, 雲林縣: 25, 嘉義縣: 29, 屏東縣: 33, 臺東縣: 37, 花蓮縣: 41, 澎湖縣: 45, 基隆市: 49, 新竹市: 53, 嘉義市: 57, 臺北市: 61, 高雄市: 65, 新北市: 69, 臺中市: 73, 臺南市: 77, 連江縣: 81, 金門縣: 85 };
const DIRS = { 偏北風: 0, 東北風: 45, 偏東風: 90, 東南風: 135, 偏南風: 180, 西南風: 225, 偏西風: 270, 西北風: 315 };

export const newYear = year => Date.UTC(year - 1, 11, 31, 16);
export const freezeAt = year => newYear(year) - HOUR / 2;

// 各地點的地面風：[風的來向, 風速]，讀不懂的那一格是 null
export function parseTown(raws, sites, year) {
    const from = newYear(year) - 6 * HOUR, to = newYear(year) + 6 * HOUR;
    const times = Array.from({ length: 5 }, (_, i) => from + i * 3 * HOUR), out = {};
    for (const raw of raws) for (const c of field(field(raw, 'records'), 'Locations') ?? []) for (const t of field(c, 'Location') ?? []) {
        const mine = sites.filter(s => s.county === field(c, 'LocationsName') && s.town === field(t, 'LocationName'));
        if (mine.length === 0) continue;
        const series = (name, sub) => new Map((field((field(t, 'WeatherElement') ?? []).find(e => field(e, 'ElementName') === name), 'Time') ?? [])
            .map(x => [Date.parse(field(x, 'DataTime')), field((field(x, 'ElementValue') ?? [])[0], sub)]));
        const wd = series('風向', 'WindDirection'), ws = series('風速', 'WindSpeed');
        const row = times.map(x => {
            const d = DIRS[wd.get(x)], s = parseFloat(String(ws.get(x) ?? '').replace(/^>=\s*/, ''));
            return d === undefined || !Number.isFinite(s) ? null : [d, s];
        });
        for (const s of mine) out[s.id] = row;
    }
    const good = Object.values(out).filter(r => r.every(Boolean)).length;
    if (good < sites.length) throw new Error(`${DATASET} 只有 ${good}／${sites.length} 個地點的風完整，或還沒涵蓋到 ${new Date(to).toISOString()}`);
    return { times: times.map(t => new Date(t).toISOString()), sites: out };
}

const readJson = async f => JSON.parse(await readFile(f, 'utf8'));

const isMain = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
    const out = arg('--out'), conf = arg('--sites'), input = arg('--input'), now = Date.parse(arg('--now', '')) || Date.now();
    if (!out || !conf) fail('缺少 --out <輸出檔> 或 --sites <newyear-impact.json>');
    const { sites, year } = await readJson(conf);
    const prev = arg('--prev') ? await readJson(arg('--prev')).catch(() => null) : null;
    if (now >= freezeAt(year)) { console.log(prev ? '已過凍結時間，沿用上一版' : '已過凍結時間，也沒有上一版'); process.exit(0); }
    if (!input && !key) fail('沒有 CWA_API_KEY');
    try {
        const ids = [...new Set(sites.map(s => `F-D0047-${String(COUNTY[s.county]).padStart(3, '0')}`))], raws = [];
        if (input) raws.push(...await readJson(input));
        else for (let i = 0; i < ids.length; i += 5) raws.push(await downloadJson(restUrl(DATASET, `&locationId=${ids.slice(i, i + 5).join(',')}&ElementName=${encodeURIComponent('風速')},${encodeURIComponent('風向')}`)));
        const town = parseTown(raws, sites, year);
        const wrf = (arg('--wrf') ? await readJson(arg('--wrf')).catch(() => null) : null) ?? prev?.wrf ?? null;
        await mkdir(path.dirname(out), { recursive: true });
        await writeFile(out, JSON.stringify({ schema_version: 1, source: `交通部中央氣象署 ${DATASET} 鄉鎮天氣預報${wrf ? '、M-A0064 WRF 3 公里模式' : ''}`, year, fetchedAt: new Date(now).toISOString(), town, wrf }));
        console.log(`完成：${sites.length} 個地點，${wrf ? `模式 ${wrf.run}` : '沒有高處風'}`);
    } catch (e) { fail(e.message); }
}
