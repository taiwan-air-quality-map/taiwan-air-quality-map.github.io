// 空氣時鐘：統計工具 (不需要瀏覽器) 與畫面。由 run-tests.mjs 呼叫。
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { subIndex, currentAqi, normalize, leans, hourIntervals, build, expand, siteSince, lastPlace } from '../tools/build-air-clock.mjs';
import { nationalApi } from './lib/routes.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));

export function airClockToolChecks(check) {
    const pm = [[0, 12.5, 30.5, 50.5, 125.5, 225.5, 325.5], [12.4, 30.4, 50.4, 125.4, 225.4, 325.4, 500.4], 1];
    const cases = [[0, 0], [12.4, 50], [12.44, 50], [12.5, 51], [30.4, 100], [30.45, 101], [30.5, 101], [50.4, 150], [50.5, 151], [125.4, 200], [9999, 500]];
    check('空氣時鐘工具：PM2.5 分界換算符合環境部 114 年起的表', cases.every(([v, w]) => subIndex(v, ...pm) === w), JSON.stringify(cases.map(([v, w]) => [v, w, subIndex(v, ...pm)]).filter(([, w, g]) => w !== g)));

    const old = '2024-01-05 12:00', now = '2026-01-05 12:00';
    const conv = [
        ['舊分界的 90（PM2.5 平均 31）換算後超過 100', { t: old, aqi: '90', 'pm2.5_avg': '31' }, 102], ['舊資料由臭氧決定時沿用官方值', { t: old, aqi: '120', 'pm2.5_avg': '10' }, 120],
        ['新資料直接用官方值', { t: now, aqi: '90', 'pm2.5_avg': '31' }, 90], ['沒有官方 AQI 不補', { t: old, aqi: '', 'pm2.5_avg': '31' }, null], ['舊資料缺平均值就不用', { t: old, aqi: '90', 'pm2.5_avg': '' }, null], ['負值是無效資料', { t: now, aqi: '-1' }, null],
        ['2025/1/1 0 時還是舊分界', { t: '2025-01-01 00:00', aqi: '116', 'pm2.5_avg': '41' }, 127], ['2025/1/1 1 時起是新分界', { t: '2025-01-01 01:00', aqi: '133', 'pm2.5_avg': '' }, 133]
    ].map(([n, r, w]) => [n, currentAqi(r), w]);
    check('空氣時鐘工具：2025 年以前的 AQI 換算成現行分界，缺資料不補值', conv.every(([, g, w]) => g === w), JSON.stringify(conv.filter(([, g, w]) => g !== w)));
    check('空氣時鐘工具：重複時間只算一次、兩種日期格式都認得', JSON.stringify(normalize([{ datacreationdate: '2023/11/13 10:00:00' }, { datacreationdate: '2023-11-13 10:00' }, { datacreationdate: '壞的' }, { datacreationdate: '2023-11-13 09:00' }]).map(r => r.t)) === '["2023-11-13 09:00","2023-11-13 10:00"]');

    // 整天平均 30；10、13 時顯著偏高且中間 11、12 時也偏高 → 連成一段；20、21 時偏低；15 時只有單獨一格；5、6 時有一年相反；23、0 時跨半夜
    const flat = v => Array(24).fill(v), set = (a, o) => a.map((x, i) => o[i] ?? x);
    const d = { 10: 6, 11: 3, 12: 3, 13: 6, 15: 6, 20: -6, 21: -6, 5: 6, 6: 6, 23: 6, 0: 6, 2: 6, 3: 6 }, ci = flat(0).map((_, h) => (d[h] === undefined || h === 11 || h === 12 ? { lo: -1, hi: 1, strong: false } : { lo: d[h] - 2, hi: d[h] + 2, strong: h !== 2 && h !== 3 }));
    const years = [40, 30, 20].map(m => set(flat(m), Object.fromEntries(Object.entries(d).map(([h, v]) => [h, (h === '5' || h === '6') && m === 20 ? m - 1 : m + v])))), share = set(flat(30), Object.fromEntries(Object.entries(d).map(([h, v]) => [h, 30 + v])));
    const l = leans(share, years, [40, 30, 20], ci, 30), on = v => l.flatMap((x, h) => (x === v ? [h] : [])).join();
    check('空氣時鐘工具：三年同一邊且區間不含 0 才標；中間隔一兩格會連起來；單獨一格、有一年相反、24 小時一起看站不住的不標；跨半夜也對', on(1) === '0,10,11,12,13,23' && on(-1) === '20,21', JSON.stringify(l));
    check('空氣時鐘工具：少於三年時不下結論', [1, 2].every(n => leans(share, years.slice(0, n), [40, 30, 20].slice(0, n), ci, 30).every(v => v === 0)));
    const moved = [['2023-12-01 00:00', '麻豆|120.2458|23.1786'], ['2025-05-01 10:00', '鹿谷|120.7525|23.7466'], ['2025-06-01 00:00', '鹿谷|120.7526|23.7467']];
    check('空氣時鐘工具：搬家後只用現在位置，座標小更正與 0 不算搬家', siteSince(moved) === '2025-05-01' && siteSince([['2023-12-01 00:00', 'A|120.29|22.67'], ['2024-01-01 00:00', 'A|0|0'], ['2024-01-02 00:00', 'A|120.291|22.671']]) === null);
    check('空氣時鐘工具：位置取最後一筆有效座標', JSON.stringify([lastPlace(moved), lastPlace([...moved, ['2026-01-01 00:00', '鹿谷|0|0']])]) === JSON.stringify(Array(2).fill({ lat: 23.7467, lng: 120.7526 })));
    check('空氣時鐘工具：精簡格式還原成官方欄位', JSON.stringify(normalize(expand({ cols: ['t', 'aqi'], rows: [['2024-01-01 00:00', '50']] }))) === '[{"datacreationdate":"2024-01-01 00:00","aqi":"50","t":"2024-01-01 00:00"}]');

    // 三個冬天、每天 12、13 時都是 120，其他時間 60；6 月全部 60
    const raw = [];
    for (const [a, b] of [['2023-12-01', '2024-03-01'], ['2024-12-01', '2025-03-01'], ['2025-12-01', '2026-03-01'], ['2026-06-01', '2026-07-01']]) for (let t = Date.parse(`${a}T00:00Z`); t < Date.parse(`${b}T00:00Z`); t += 3600e3) { const d = new Date(t), h = d.getUTCHours(); raw.push({ datacreationdate: d.toISOString().slice(0, 16).replace('T', ' '), aqi: (h === 12 || h === 13) && d.getUTCMonth() !== 5 ? '120' : '60', 'pm2.5': String(h), 'pm2.5_avg': '15', pollutant: '臭氧八小時' }); }
    const doc = build(raw, { from: '2023-12-01', to: '2026-11-30', id: '1', name: '測試' }), w = doc.seasons.winter;
    check('空氣時鐘工具：季節、年份（12 月算隔年冬天）、比例、筆數都對', w.n === 271 * 24 && w.years.map(y => y.year).join() === '2024,2025,2026' && w.share[12] === 100 && w.share[11] === 0 && w.lean[12] === 1 && w.lean.filter(v => v === 1).length === 2 && w.o3_share === 100 && w.pm25[7] === 7 && doc.seasons.summer.n === 720 && doc.seasons.spring.n === 0 && doc.seasons.summer.lean.every(v => v === 0), JSON.stringify({ n: w.n, y: w.years.map(y => y.year), lean: w.lean }));
    const days = Array.from({ length: 90 }, (_, i) => Array.from({ length: 24 }, (_, h) => ((i * 7 + h) % 5 ? 0 : 100)));
    check('空氣時鐘工具：同一份資料每次算出的區間相同', JSON.stringify(hourIntervals(days, 50)) === JSON.stringify(hourIntervals(days, 50)));
}

export async function airClockPageChecks({ ROOT, NOW, openPage, check, noErrors, pages }) {
    const doc = JSON.parse(await readFile(path.join(ROOT, 'air-clock', '54.json'), 'utf8')), S = Object.values(doc.seasons);
    check('空氣時鐘資料檔：四季各 24 小時、三年、比例在 0–100、筆數相符、小於 5 KB', doc.schema_version === 1 && S.length === 4 && S.every(s => [s.share, s.count, s.lean, s.pm25].every(a => a.length === 24) && s.years.length === 3 && s.share.every(v => v >= 0 && v <= 100) && s.count.reduce((a, b) => a + b, 0) === s.n) && JSON.stringify(doc).length < 5000);

    const dir = path.join(ROOT, 'air-clock'), ids = JSON.parse(await readFile(path.join(dir, 'index.json'), 'utf8')).stations.map(s => s.id), docs = await Promise.all(ids.map(async id => JSON.parse(await readFile(path.join(dir, `${id}.json`), 'utf8'))));
    const sound = docs.map((d, i) => [d.name, d.schema_version === 1 && d.station_id === `moenv:${ids[i]}` && Object.values(d.seasons).every(s => s.share.length === 24 && s.lean.length === 24 && s.count.reduce((a, b) => a + b, 0) === s.n && s.share.every(v => v === null || (v >= 0 && v <= 100)) && (s.years.length >= 3 || s.lean.every(v => v === 0)))]);
    check(`空氣時鐘資料檔：全國 ${ids.length} 站都讀得到、格式正確，少於三年的季節不標較差或較好`, ids.length >= 80 && (await readdir(dir)).length === ids.length + 1 && sound.every(x => x[1]), JSON.stringify(sound.filter(x => !x[1])));

    const time = new Date(Math.floor(NOW / 3600e3) * 3600e3).toISOString();
    const st = (id, name, lat) => ({ id, name, county: '高雄市', pm25: 23, aqi: 52, status: '普通', pollutant: '細懸浮微粒', pm10: 42, o3: 24, o3_8: 39, no2: 13, so2: 1.2, co: 0.3, ws: 2, wd: 354, time, lat, lng: 120.29 });
    const list = [st('54', '左營', 22.67), st('999', '新站', 23.4)];
    const page = await openPage(pages, { national: nationalApi({ source: 'test', fetchedAt: time, latest: time, count: 2, stations: list }), rose: u => ({ body: JSON.stringify(u.pathname.endsWith('/index.json') ? { schema_version: 1, station_ids: ['54'] } : {}), headers: { 'Content-Type': 'application/json' } }) });
    await page.waitFor(`nationalMarkers.has('moenv-54') && nationalMarkers.has('moenv-999')`);

    const r = await page.evaluate(`[[], [12], [10,11,12], [0,1,22,23], [1,2,3,9], Array.from({ length: 24 }, (_, i) => i)].map(AirClock.ranges)`);
    check('空氣時鐘：時段文字，跨半夜寫「到隔天」', JSON.stringify(r) === JSON.stringify(['', '12 時', '10–12 時', '22 時到隔天 1 時', '1–3 時、9 時', '整天']), JSON.stringify(r));
    const heads = await page.evaluate(`fetch('air-clock/54.json').then(r => r.json()).then(d => ['spring','summer','autumn','winter'].map(k => AirClock.verdict(d, k)))`);
    check('空氣時鐘：左營四季的結論', JSON.stringify(heads.map(h => h.level)) === '["small","rare","small","clear"]' && heads[3].head === '冬天的左營，10–14 時通常較差，17–21 時通常較好' && heads[3].sub.includes('10–14 時佔 44%，17–21 時佔 30%') && heads[1].head === '夏天的左營，整天都很少偏高', JSON.stringify(heads.map(h => [h.head, h.sub])));

    const open = `(async () => { const w = ms => new Promise(r => setTimeout(r, ms)); document.querySelector('dialog[open]')?.close(); map.closePopup(); nationalMarkers.get('moenv-54').openPopup(); await w(700); document.querySelector('.ac-open').click(); for (let i = 0; i < 50 && !document.querySelector('.ac-dial'); i++) await w(100); return true; })()`;
    const btn = await page.evaluate(`(async () => { const w = ms => new Promise(r => setTimeout(r, ms)), out = []; for (const id of ['999', '54', '54']) { map.closePopup(); nationalMarkers.get('moenv-' + id).openPopup(); await w(600); out.push(document.querySelectorAll('.ac-open').length); } return out; })()`);
    check('空氣時鐘：只有有資料的測站彈窗有按鈕', btn.join() === '0,1,1', btn.join());

    const shot = process.argv.includes('--save-screenshots');
    for (const [w, h, mobile] of [[1280, 800, false], [375, 667, true], [320, 568, true]]) {
        await page.setViewport(w, h, mobile);
        await page.evaluate(`map.invalidateSize({ animate: false }); map.setView([22.67, 120.29], 11, { animate: false }); true`);
        await wait(300);
        await page.evaluate(`map.closePopup(); nationalMarkers.get('moenv-54').openPopup(); true`);
        await wait(700);
        const p = await page.evaluate(`(() => { const R = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }, el = document.querySelector('.leaflet-popup'), c = el.querySelector('.leaflet-popup-content'); return { map: R(map.getContainer()), popup: R(el), scroll: [c.scrollHeight, c.clientHeight], btn: R(document.querySelector('.ac-open')), text: document.querySelector('.ac-open').scrollWidth <= document.querySelector('.ac-open').clientWidth }; })()`);
        check(`空氣時鐘 ${w}×${h}：多一個按鈕後彈窗仍在地圖內、不用捲動`, p.popup[0] >= p.map[0] && p.popup[1] >= p.map[1] && p.popup[2] <= p.map[2] && p.popup[3] <= p.map[3] && p.scroll[0] <= p.scroll[1] && p.text, JSON.stringify(p));
        if (shot) await writeFile(path.join(ROOT, '02_data', `screenshot_airclock_${w}_popup.png`), await page.screenshot());
        await page.evaluate(open);
        const v = await page.evaluate(`(() => { const d = document.querySelector('.ac-dialog'), b = d.getBoundingClientRect(), t = d.innerText, q = d.querySelector('.ac-dial').getBoundingClientRect(), n = d.querySelector('.ac-notice').getBoundingClientRect();
            const texts = [...d.querySelectorAll('.ac-dial text')].filter(e => e.textContent && !e.matches('[class^=ac-mid]')).map(e => e.getBoundingClientRect()), hit = texts.some((x, i) => texts.some((y, j) => j > i && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 2 && y.top < x.bottom - 2));
            return { box: [b.left, b.top, b.right, b.bottom].map(Math.round), vw: innerWidth, vh: innerHeight, wide: d.scrollWidth <= d.clientWidth, dial: Math.round(q.width), out: texts.some(x => x.left < q.left - 1 || x.right > q.right + 1 || x.top < q.top - 1 || x.bottom > q.bottom + 1), hit, bars: d.querySelectorAll('.ac-bar').length, marks: d.querySelectorAll('.ac-mark').length, pressed: d.querySelector('[aria-pressed=true]').dataset.season, notice: t.includes('過去的統計，不是今天的預報') && t.includes('2023/12–2026/11') && t.includes('6,495 小時'), official: t.includes('對敏感族群不健康'), claims: /可以運動|適合運動|適合外出|建議外出/.test(t), headLines: [...d.querySelectorAll('.ac-head span')].every(e => e.getClientRects().length === 1 && e.getBoundingClientRect().height < 40), noon: [...d.querySelectorAll('.ac-big')][0].getBoundingClientRect().top < q.top + q.height / 4, dialBottom: Math.round(q.bottom), noticeTop: Math.round(n.top) }; })()`);
        check(`空氣時鐘 ${w}×${h}：不超出畫面、文字不重疊、24 格、中午在上，有「不是預報」、期間、筆數和官方名稱，不下活動結論`, v.box[0] >= 0 && v.box[2] <= v.vw && v.box[3] <= v.vh + 1 && v.wide && !v.out && !v.hit && v.bars === 24 && v.marks === 10 && v.pressed === 'winter' && v.notice && v.official && !v.claims && v.noon && v.headLines, JSON.stringify(v));
        if (h > 600) check(`空氣時鐘 ${w}×${h}：打開就看得到完整時鐘，不用捲動`, v.dialBottom <= v.vh, `${v.dialBottom} / ${v.vh}`);
        if (shot) await writeFile(path.join(ROOT, '02_data', `screenshot_airclock_${w}.png`), await page.screenshot());
    }

    // 互動：點 13 時的位置、方向鍵、換季、展開表格、關閉
    const i = await page.evaluate(`(async () => { const d = document.querySelector('.ac-dialog'), svg = () => d.querySelector('.ac-dial'), mid = () => [...d.querySelectorAll('[class^=ac-mid]')].map(e => e.textContent).join('|'), out = {};
        const b = svg().getBoundingClientRect(), a = 15 * Math.PI / 180, at = (h) => { const t = (h - 12) * a; return { clientX: b.left + b.width / 2 + Math.sin(t) * b.width * 0.3, clientY: b.top + b.height / 2 - Math.cos(t) * b.width * 0.3, bubbles: true }; };
        out.hours = Array.from({ length: 24 }, (_, h) => { svg().dispatchEvent(new MouseEvent('click', at(h))); return +svg().getAttribute('aria-valuenow'); });
        svg().dispatchEvent(new MouseEvent('click', at(13))); out.h13 = mid(); out.aria = svg().getAttribute('aria-valuetext');
        svg().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); out.right = mid(); for (let k = 0; k < 15; k++) svg().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); out.wrap = mid();
        d.querySelectorAll('summary')[1].click(); await new Promise(r => setTimeout(r, 100)); out.rows = d.querySelectorAll('tbody tr').length; out.row13 = d.querySelectorAll('tbody tr')[13].innerText.replace(/\\s+/g, ' ');
        d.querySelector('[data-season=summer]').click(); out.summer = d.querySelector('.ac-head').textContent + d.querySelectorAll('.ac-mark').length; out.kept = d.querySelectorAll('details')[1].open;
        d.querySelector('[data-season=autumn]').click(); out.o3 = d.querySelector('.ac-o3')?.textContent ?? ''; d.querySelector('.ac-close').click(); out.closed = !d.open; return out; })()`);
    check('空氣時鐘：點哪裡就是那個小時（24 個都對）', i.hours.every((h, k) => h === k), i.hours.join());
    check('空氣時鐘：中央文字、方向鍵、讀給螢幕閱讀器的文字', i.h13 === '13 時|45%|過去 AQI 超過 100|▲ 通常較差' && i.right.includes('14 時') && i.wrap.includes('23 時') && i.aria === '13 時，過去有 45% 的時間 AQI 超過 100，通常較差', JSON.stringify(i));
    check('空氣時鐘：表格、換季、關閉', i.rows === 24 && /^13 45% /.test(i.row13) && i.summer === '夏天的左營，整天都很少偏高0' && i.kept && i.o3 === '' && i.closed, JSON.stringify(i));
    // 全國每一站、每一季都畫一次：最窄的手機上標題每段一行、不超出、文字不重疊
    await page.setViewport(320, 568, true);
    const all = await page.evaluate(`(async () => { const bad = [], levels = {}, lens = []; const { stations } = await (await fetch('air-clock/index.json')).json(); const box = document.createElement('div'); box.style.cssText = 'position:fixed;left:0;top:0;width:288px;background:#fff;z-index:99999'; document.body.append(box);
        for (const { id } of stations) { const doc = await (await fetch('air-clock/' + id + '.json')).json(); for (const season of ['spring', 'summer', 'autumn', 'winter']) { AirClock.mount(box, doc, { season }); const v = AirClock.verdict(doc, season); levels[v.level] = (levels[v.level] ?? 0) + 1; lens.push(v.head.length);
            const b = box.getBoundingClientRect(), over = [...box.querySelectorAll('.ac-head span, .ac-sub, .ac-legend, .ac-dial')].some(e => { const r = e.getBoundingClientRect(); return r.right > b.right + 1 || r.left < b.left - 1; }), h = box.querySelector('.ac-head').getBoundingClientRect().height;
            if (over || h > 140 || /undefined|NaN|null|Infinity/.test(box.textContent)) bad.push([doc.name, season, over, Math.round(h), v.head]); } } box.remove(); return { bad, levels, longest: Math.max(...lens) }; })()`);
    check('空氣時鐘：全國每站每季都畫得出來，最窄的手機上不超出、標題不超過 5 行、沒有壞值', all.bad.length === 0, JSON.stringify(all));
    const xindian = await page.evaluate(`(async () => { const box = document.createElement('div'); AirClock.mount(box, await (await fetch('air-clock/4.json')).json(), { season: 'spring' }); return box.querySelector('.ac-o3')?.textContent ?? ''; })()`);
    check('空氣時鐘：較差的時段主要是臭氧時，說明是前 8 小時平均', xindian.includes('16–20 時') && xindian.includes('60% 主要是臭氧') && xindian.includes('前 8 小時平均'), xindian);
    const lugu = await page.evaluate(`(async () => { const box = document.createElement('div'); AirClock.mount(box, await (await fetch('air-clock/203.json')).json(), { season: 'winter' }); return box.textContent; })()`);
    check('空氣時鐘：搬過家、不足三年的站說明原因，不寫較差或較好', lugu.includes('資料還不夠下結論') && lugu.includes('測站搬過家') && lugu.includes('資料不足 3 年') && !/通常|差別不明顯/.test(lugu.split('怎麼看')[0]), lugu.slice(0, 200));
    await nearChecks({ page, check, shot, ROOT });
    // 跨年畫面出現時自動關掉，不擋住倒數
    await page.evaluate(open);
    const ny = await page.evaluate(`(async () => { const d = document.querySelector('.ac-dialog'), before = d.open; previewNewYear(); await new Promise(r => setTimeout(r, 300)); const after = d.open; endNewYear(); return { before, after }; })()`);
    check('空氣時鐘：跨年倒數出現時自動關閉', ny.before && !ny.after, JSON.stringify(ny));
    noErrors(page, '空氣時鐘');
    await page.close();
}

// 定位後自動打開最近測站的時鐘。假的瀏覽器定位：plan 依序決定每次呼叫的結果，{ code } 失敗、[緯度, 經度, 誤差] 成功、'hang' 不回應
async function nearChecks({ page, check, shot, ROOT }) {
    const s = JSON.stringify;
    await page.setViewport(375, 667, true);
    await page.evaluate(`window.near = { calls: [], plan: [], pending: [] };
        window.nearOk = (ok, [latitude, longitude, accuracy = 20]) => ok({ coords: { latitude, longitude, accuracy }, timestamp: Date.now() });
        Object.defineProperty(navigator.geolocation, 'getCurrentPosition', { configurable: true, value: (ok, err, opt) => { const step = near.plan[near.calls.length]; near.calls.push(opt); if (step === 'hang') near.pending.push(ok); else setTimeout(() => (Array.isArray(step) ? nearOk(ok, step) : err({ code: step.code })), 30); } });
        window.nearNap = ms => new Promise(r => setTimeout(r, ms));
        window.nearState = () => { const d = document.querySelector('.ac-dialog'), t = q => [...d.querySelectorAll(q)].map(e => e.innerText.replace(/\\s+/g, ' ')); return { open: d.open, title: d.querySelector('h2').textContent, choices: t('.ac-choices button'), on: t('.ac-choices [aria-pressed=true]').join(), caution: t('.ac-caution').join(), status: t('.ac-status').join(), retry: !!d.querySelector('.ac-retry'), dial: !!d.querySelector('.ac-dial'), head: t('.ac-head').join(), calls: near.calls.length }; };
        window.nearGo = async (plan, ms = 400) => { document.querySelector('.ac-dialog[open]')?.close(); near.calls.length = near.pending.length = 0; near.plan = plan; document.getElementById('clock-near').click(); await nearNap(ms); return nearState(); }; true`);

    const order = await page.evaluate(`(async () => { await nearGo([[22.67, 120.29]]); return [[22.67, 120.29], [25.04, 121.51], [23.75, 120.75], [24.43, 118.32]].map(p => AirClock.nearest(...p).slice(0, 2).map(x => [x.id, +x.km.toFixed(2), +(map.distance(p, [x.lat, x.lng]) / 1000).toFixed(2)])); })()`);
    check('空氣時鐘定位：距離由近到遠，和地圖程式庫算的相差不到 0.5%', order.every(l => l[0][1] <= l[1][1] && l.every(([, a, b]) => Math.abs(a - b) <= 0.02 + b * 0.005)) && order[0][0][0] === '54', s(order));

    const view = `[map.getCenter().lat, map.getCenter().lng, map.getZoom()].join()`, before = await page.evaluate(view);
    const ok = await page.evaluate(`nearGo([[22.67, 120.29]])`);
    check('空氣時鐘定位：按一下就打開最近測站的時鐘，列出三站與距離，地圖不動', ok.open && ok.title === '左營空氣時鐘' && ok.dial && ok.choices.length === 3 && ok.choices[0] === '左營 不到 1 公里' && ok.on === ok.choices[0] && ok.caution === '' && ok.calls === 1 && before === await page.evaluate(view), s(ok));
    const fits = await page.evaluate(`(() => { const d = document.querySelector('.ac-dialog'); return { wide: d.scrollWidth <= d.clientWidth, dial: Math.round(d.querySelector('.ac-dial').getBoundingClientRect().bottom), cut: [...d.querySelectorAll('.ac-choices button')].some(b => b.scrollWidth > b.clientWidth + 1) }; })()`);
    check('空氣時鐘定位：手機上不超出畫面、按鈕文字不被切掉', fits.wide && !fits.cut, s(fits));
    if (shot) await writeFile(path.join(ROOT, '02_data', 'screenshot_airclock_near.png'), await page.screenshot());

    const swap = await page.evaluate(`(async () => { const d = document.querySelector('.ac-dialog'); d.querySelector('[data-season=summer]').click(); d.querySelectorAll('.ac-choices button')[1].click(); await nearNap(300); return { ...nearState(), season: d.querySelector('.ac-seasons [aria-pressed=true]').dataset.season }; })()`);
    check('空氣時鐘定位：可以切換到第二近的測站，季節不變', swap.on === swap.choices[1] && swap.title === `${swap.choices[1].split(' ')[0]}空氣時鐘` && swap.season === 'summer' && swap.head.includes(swap.choices[1].split(' ')[0]), s(swap));

    const retry = await page.evaluate(`(async () => { const mid = await nearGo([{ code: 3 }, 'hang'], 150), opts = near.calls.map(o => [o.enableHighAccuracy, o.timeout, o.maximumAge]); nearOk(near.pending[0], [22.67, 120.29]); await nearNap(300); return { mid, opts, end: nearState() }; })()`);
    check('空氣時鐘定位：第一次逾時後換高精度再試，設定和地圖定位相同', retry.mid.status.includes('改用高精度再試一次，最多再等 20 秒') && s(retry.opts) === s([[false, 10000, 300000], [true, 20000, 300000]]) && retry.end.title === '左營空氣時鐘' && retry.end.dial, s(retry));

    const denied = await page.evaluate(`nearGo([{ code: 1 }, [22.67, 120.29]])`), lost = await page.evaluate(`nearGo([{ code: 2 }, { code: 3 }, [22.67, 120.29]])`);
    check('空氣時鐘定位：被拒絕時不試第二次，用中文說明怎麼開，並給其他看法', denied.calls === 1 && denied.status.includes('沒有取得定位權限') && denied.status.includes('也可以在地圖上點國家測站') && denied.retry && !denied.dial, s(denied));
    check('空氣時鐘定位：兩次都找不到就停，說明怎麼做', lost.calls === 2 && lost.status.includes('找不到你的位置') && lost.retry && !/[A-Za-z]/.test(lost.status), s(lost));
    const again = await page.evaluate(`(async () => { near.calls.length = 0; near.plan = [[22.67, 120.29]]; document.querySelector('.ac-retry').click(); await nearNap(400); return nearState(); })()`);
    check('空氣時鐘定位：按「再試一次」成功就打開', again.title === '左營空氣時鐘' && again.dial, s(again));

    const hang = await page.evaluate(`(async () => { const keep = LOCATE.attempts.map(a => a.giveUpMs); LOCATE.attempts.forEach(a => { a.giveUpMs = 100; }); const stop = await nearGo(['hang', [22.67, 120.29]], 300); nearOk(near.pending[0], [22.67, 120.29]); await nearNap(200); const late = nearState(); LOCATE.attempts.forEach((a, i) => { a.giveUpMs = keep[i]; }); return { stop, late }; })()`);
    check('空氣時鐘定位：瀏覽器一直沒回應就停止等待，晚到的位置不處理', hang.stop.calls === 1 && hang.stop.status.includes('請先按允許') && hang.late.status === hang.stop.status && !hang.late.dial, s(hang));
    const closed = await page.evaluate(`(async () => { await nearGo(['hang'], 50); document.querySelector('.ac-close').click(); nearOk(near.pending[0], [22.67, 120.29]); await nearNap(250); return nearState(); })()`);
    check('空氣時鐘定位：等待時關掉，晚到的位置不會再打開', !closed.open && !closed.dial, s(closed));

    const coarse = await page.evaluate(`nearGo([[22.67, 120.29, 3200]])`), far = await page.evaluate(`nearGo([[23.47, 120.96]])`), abroad = await page.evaluate(`nearGo([[35.68, 139.76]])`), islands = await page.evaluate(`nearGo([[24.43, 118.32]])`);
    check('空氣時鐘定位：位置粗略時提醒最近的不一定是這一站', coarse.caution.includes('誤差約 3.2 公里') && coarse.dial, s(coarse));
    check('空氣時鐘定位：測站超過 10 公里時提醒情況可能不同（玉山）', /離你 \d+\.\d 公里，那裡的情況可能和你這裡不同/.test(far.caution) && far.dial, s(far));
    check('空氣時鐘定位：離所有測站都超過 50 公里時不給時鐘', abroad.status.includes('太遠了') && !abroad.dial && abroad.choices.length === 0, s(abroad));
    check('空氣時鐘定位：離島只列附近的站，不列台灣本島的站（金門）', islands.title === '金門空氣時鐘' && islands.choices.length === 1 && islands.dial, s(islands));

    const swapIn = await page.evaluate(`(async () => { document.querySelector('.ac-dialog[open]')?.close(); await AirClock.open('1', '基隆'); near.calls.length = 0; near.plan = [[22.67, 120.29]]; const had = document.querySelector('.ac-near-btn').innerText; document.querySelector('.ac-near-btn').click(); await nearNap(400); return { had, ...nearState() }; })()`);
    check('空氣時鐘定位：看別站時可以換成離我最近的', swapIn.had === '📍 離我最近' && swapIn.title === '左營空氣時鐘' && swapIn.dial, s(swapIn));

    // 地圖的定位鈕：彈窗多一個按鈕，打開同一站，不再要一次位置
    const popup = await page.evaluate(`(async () => { document.querySelector('.ac-dialog[open]')?.close(); near.calls.length = 0; near.plan = [[22.67, 120.29]]; document.getElementById('locate-btn').click(); await nearNap(900); const p = document.querySelector('.leaflet-popup-content'), b = p.querySelector('.ac-open'), text = b?.textContent, r = document.querySelector('.leaflet-popup').getBoundingClientRect(), m = map.getContainer().getBoundingClientRect(); b?.click(); await nearNap(300); return { text, inside: r.top >= m.top && r.bottom <= m.bottom, ...nearState() }; })()`);
    check('空氣時鐘定位：地圖定位後的「你附近的空氣」也能直接打開最近的時鐘', popup.text === '🕐 左營空氣時鐘：幾點通常較好' && popup.inside && popup.title === '左營空氣時鐘' && popup.dial && popup.calls === 1, s(popup));
    await page.setViewport(320, 568, true);
    const slim = await page.evaluate(`(async () => { document.querySelector('.ac-dialog[open]')?.close(); await AirClock.open('88', '臺灣大道'); const d = document.querySelector('.ac-dialog'), bar = [...d.querySelectorAll('.ac-top > *')].map(e => e.getBoundingClientRect()); const r = { bar: bar.every((b, i) => b.right <= innerWidth && (!i || b.left >= bar[i - 1].right)) && bar[0].height < 30 }; d.close(); const p = document.getElementById('clock-near').getBoundingClientRect(); return { ...r, panel: p.width > 0 && p.right <= innerWidth && p.height < 50 }; })()`);
    check('空氣時鐘定位：最窄的手機上標題列與面板按鈕不擠在一起', slim.bar && slim.panel, s(slim));
    await page.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); delete navigator.geolocation.getCurrentPosition; map.closePopup(); map.setView([22.67, 120.29], 11, { animate: false }); true`);
}
