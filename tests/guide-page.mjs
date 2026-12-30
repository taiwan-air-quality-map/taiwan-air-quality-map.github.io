// 第一期介面：輪播預設關閉並還原篩選、第一次進站的提示、說明頁、活動建議、小點分界、圖例。由 run-tests.mjs 呼叫。
// 逐項結果 (預期、實際、是否通過) 寫到 02_data/onboarding_check.csv。
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { nationalApi } from './lib/routes.mjs';
import { normalize } from '../tools/fetch-moenv.mjs';
import { realFixture } from './moenv-history-tool.mjs';
import { fakeRoseFile } from './upwind-page.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const HOUR = 3600 * 1000;

export async function guideChecks({ ROOT, NOW, openPage, check, noErrors, waitDone, pages, url }) {
    const rows = [];
    const ck = (name, expected, actual, pass) => {
        const text = typeof actual === 'string' ? actual : JSON.stringify(actual);
        rows.push([name, expected, text, pass ? '通過' : '失敗']);
        check(`介面：${name}`, pass, text);
    };
    const time = new Date(Math.floor(NOW / HOUR) * HOUR).toISOString();
    const stations = normalize(await realFixture('moenv-aqx_p_432-real-20261228.json.gz')).stations;
    for (const s of stations) s.time = time;
    const national = nationalApi({ source: 'test', fetchedAt: time, latest: time, count: stations.length, stations });
    const longest = stations.slice().sort((a, b) => b.name.length - a.name.length)[0].id;
    const json = v => ({ body: JSON.stringify(v), headers: { 'Content-Type': 'application/json' } });
    const rose = u => json(u.pathname.endsWith('/index.json') ? { schema_version: 1, station_ids: [longest] } : fakeRoseFile(longest));
    const save = process.argv.includes('--save-screenshots');
    const shot = async (page, name) => { if (save) await writeFile(path.join(ROOT, '02_data', `screenshot_guide_${name}.png`), await page.screenshot()); };
    const key = async (page, k, code) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code, ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await wait(150); };
    const TIP = `(() => { const t = document.getElementById('tip'), r = t.getBoundingClientRect(); return !t.hidden && r.width > 0 ? document.getElementById('tip-text').textContent : ''; })()`;
    const closeModal = page => page.evaluate(`document.querySelector('#modal .close-btn').click(); true`);

    // ---- 第一次載入：清空瀏覽器儲存 ----
    const page = await openPage(pages, { national, rose, closeModal: false });
    await page.waitFor(waitDone);
    await page.evaluate(`localStorage.clear(); true`);
    await page.goto(url);
    await page.waitFor(waitDone);
    await wait(900);
    const before = await page.evaluate(`({ drawn: nationalLayer.getLayers().length, tip: ${TIP} })`);
    await closeModal(page);
    await wait(900);
    const VIEW = `[map.getCenter().lat, map.getCenter().lng, map.getZoom()].map(v => +v.toFixed(4)).join()`;
    const v0 = await page.evaluate(VIEW);
    const tip1 = await page.evaluate(TIP);
    ck('提示在開場畫面關閉且大圓畫好後才出現', '開場時沒有；關閉後出現', { before: before.tip, after: tip1 }, before.drawn >= 80 && before.tip === '' && tip1 === '點黑框大圓，看空氣品質和活動建議');
    await shot(page, 'tip_1366');
    await wait(12000);
    const first = await page.evaluate(`({ on: document.getElementById('auto-play-check').checked, q: document.getElementById('quality-select').value, view: ${VIEW}, all: [...stations.values()].every(r => !r.hasCoord || r.onMap) })`);
    ck('第一次載入：輪播關閉，等 12 秒地圖不動，篩選是「所有」', `關、所有、${v0}`, first, !first.on && first.q === '所有' && first.view === v0 && first.all);

    const rain = await page.evaluate(`(async () => { document.getElementById('mode-rain').click(); await new Promise(r => setTimeout(r, 300)); const a = ${TIP}; document.getElementById('mode-air').click(); await new Promise(r => setTimeout(r, 300)); return { rain: a, air: ${TIP} }; })()`);
    ck('提示在雨量模式不出現', '雨量空白，切回空品才有', rain, rain.rain === '' && rain.air !== '');

    // 都不理會：第 2、3 次載入還有，第 4 次沒有
    const seen = [];
    for (let i = 2; i <= 4; i++) { await page.goto(url); await page.waitFor(waitDone); await closeModal(page); await wait(1200); seen.push((await page.evaluate(TIP)) !== ''); }
    ck('都沒理會時，第 4 次載入不再出現', '有、有、沒有', seen, JSON.stringify(seen) === '[true,true,false]');

    // 按 × 或點開大圓後重新載入
    const reset = async () => { await page.evaluate(`localStorage.clear(); true`); await page.goto(url); await page.waitFor(waitDone); await closeModal(page); await wait(1200); };
    const after = async () => { await page.goto(url); await page.waitFor(waitDone); await closeModal(page); await wait(1200); return page.evaluate(TIP); };
    await reset();
    const x = await page.evaluate(`(() => { const had = ${TIP}; document.getElementById('tip-close').click(); return [had !== '', ${TIP}]; })()`);
    const x2 = await after();
    ck('按 × 關閉提示，重新載入不再出現', '關閉、不再出現', { x, reload: x2 }, x[0] && x[1] === '' && x2 === '');
    await reset();
    const o = await page.evaluate(`(async () => { const had = ${TIP}; nationalMarkers.get('moenv-1').openPopup(); await new Promise(r => setTimeout(r, 300)); map.closePopup(); await new Promise(r => setTimeout(r, 900)); return [had !== '', ${TIP}]; })()`);
    const o2 = await after();
    ck('點開大圓後，重新載入不再出現', '關閉、不再出現', { o, reload: o2 }, o[0] && o[1] === '' && o2 === '');

    // ---- 說明頁 ----
    await page.evaluate(`document.getElementById('help-btn').focus(); true`);
    await key(page, 'Enter', 13);
    const h1 = await page.evaluate(`({ open: document.getElementById('help').open, text: document.getElementById('help').innerText.length, focusIn: document.getElementById('help').contains(document.activeElement) })`);
    await shot(page, 'help_1366');
    let leaked = false;
    for (let i = 0; i < 8; i++) { await key(page, 'Tab', 9); leaked ||= await page.evaluate(`document.activeElement !== document.body && !document.getElementById('help').contains(document.activeElement)`); }
    await key(page, 'Escape', 27);
    const h2 = await page.evaluate(`({ open: document.getElementById('help').open, focus: document.activeElement.id })`);
    ck('說明頁：鍵盤按「？」打開，焦點不跑到後方，Esc 關閉後回到「？」', '打開、不外漏、help-btn', { h1, leaked, h2 }, h1.open && h1.focusIn && h1.text > 400 && !leaked && !h2.open && h2.focus === 'help-btn');
    const again = await page.evaluate(`(async () => { const a = ${TIP}; document.getElementById('help-btn').click(); document.getElementById('help-again').click(); await new Promise(r => setTimeout(r, 900)); return [a, document.getElementById('help').open, ${TIP}]; })()`);
    ck('說明頁：「再顯示一次提示」有效', '原本沒有，按了就出現', again, again[0] === '' && again[1] === false && again[2] !== '');
    await page.goto('about:blank');
    await page.goto(`${url}#help`);
    await wait(500);
    const hash = await page.evaluate(`({ open: document.getElementById('help').open, modal: document.getElementById('modal').style.display })`);
    await key(page, 'Escape', 27);
    const hash2 = await page.evaluate(`({ open: document.getElementById('help').open, focus: document.activeElement.id, hash: location.hash })`);
    ck('說明頁：網址加 #help 直接打開，關閉後焦點回到「？」', '打開；關閉後 help-btn', { hash, hash2 }, hash.open && hash.modal === 'none' && !hash2.open && hash2.focus === 'help-btn' && hash2.hash === '');
    await page.waitFor(waitDone);

    // ---- 輪播停止時還原篩選 ----
    await page.evaluate(`Object.assign(window, { pick(v) { const s = document.getElementById('quality-select'); s.value = v; s.dispatchEvent(new Event('change')); },
        play() { const c = document.getElementById('auto-play-check'); if (!c.checked) c.click(); let n = 0; while (selectedQuality === '普通' && n++ < 6) autoPlayStep(); return selectedQuality; },
        now() { return { q: selectedQuality, sel: document.getElementById('quality-select').value, on: document.getElementById('auto-play-check').checked, shown: markersLayer.getLayers().length, want: [...stations.values()].filter(r => r.hasCoord && (selectedQuality === '所有' || r.level === selectedQuality)).length }; } });
        window.geoCode = 1; const g = (ok, err) => { setTimeout(() => (geoCode ? err({ code: geoCode, message: 'x' }) : ok({ coords: { latitude: 24.02, longitude: 121.02, accuracy: 30 }, timestamp: Date.now() })), 30); return 1; };
        for (const k of ['getCurrentPosition', 'watchPosition']) Object.defineProperty(navigator.geolocation, k, { value: g, configurable: true }); true`);
    const ways = {
        '點地圖': `map.getContainer().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`,
        '定位被拒': `geoCode = 1; document.getElementById('locate-btn').click()`,
        '定位逾時': `geoCode = 3; document.getElementById('locate-btn').click()`,
        '關掉開關': `document.getElementById('auto-play-check').click()`
    };
    for (const [name, act] of Object.entries(ways)) {
        const r = await page.evaluate(`(async () => { pick('普通'); const during = play(); ${act}; await new Promise(r => setTimeout(r, 500)); const out = { during, ...now() }; await new Promise(r => setTimeout(r, 2200)); return out; })()`);
        ck(`輪播因「${name}」停止：篩選還原成「普通」`, '普通、輪播關', r, r.during !== '普通' && r.q === '普通' && r.sel === '普通' && !r.on && r.shown === r.want);
    }
    const okLoc = await page.evaluate(`(async () => { pick('普通'); const during = play(); geoCode = 0; document.getElementById('locate-btn').click(); await new Promise(r => setTimeout(r, 500)); return { during, ...now() }; })()`);
    ck('輪播中定位成功：篩選改成「所有」', '所有、輪播關', okLoc, okLoc.q === '所有' && okLoc.sel === '所有' && !okLoc.on);

    // ---- 小點分界 ----
    const lv = await page.evaluate(`[12.4, 12.44, 12.45, 12.5, 30.4, 30.5, 50.4, 50.5, 0, -1].map(v => getColor(getLevel(v)))`);
    const G = '#28a745', Y = '#ffc107', O = '#fd7e14', R = '#dc3545';
    ck('小點顏色：12.4／12.5、30.4／30.5、50.4／50.5 分界，先取到小數一位', [G, G, Y, Y, Y, O, O, R, G, '#6c757d'].join(), lv.join(), lv.join() === [G, G, Y, Y, Y, O, O, R, G, '#6c757d'].join());
    const words = /良好|普通|不良|危害|不健康|活動建議/;
    const sensor = await page.evaluate(`({ popups: [...stations.values()].map(r => buildPopup({ ...r, name: '測站' }).textContent), options: [...document.getElementById('quality-select').options].map(o => o.textContent).join('|'),
        chart: (() => { document.getElementById('show-chart-btn').click(); const l = Chart.getChart('station-chart').data.labels.join('|'); document.getElementById('chart-close').click(); return l; })(), near: buildNearbyPopup(24.02, 121.02).firstChild.nextSibling.nextSibling.textContent })`);
    ck('感測器彈窗、篩選選單、統計圖沒有活動建議與健康等級文字', '只有濃度', { popup: sensor.popups[0], options: sensor.options, chart: sensor.chart, near: sensor.near }, sensor.popups.length === 8 && !words.test(sensor.popups.join() + sensor.options + sensor.chart + sensor.near));

    // ---- 官方名稱與活動建議：和 02_data/aqi_advice.csv 逐字比對 ----
    const [head, ...body] = (await readFile(path.join(ROOT, '02_data', 'aqi_advice.csv'), 'utf8')).trim().split(/\r?\n/).map(l => l.split(','));
    const official = body.map(c => Object.fromEntries(head.map((k, i) => [k, c[i]])));
    const bad = [];
    for (const aqi of [0, 50, 51, 100, 101, 150, 151, 200, 201, 300, 301, 500]) {
        const want = official.find(a => aqi >= +a.aqi_min && aqi <= +a.aqi_max);
        const got = await page.evaluate(`(() => { const base = national.recs[0], r = { ...base, aqi: '${aqi}', time: Date.now() }; Object.assign(r, nationalLevel(r)); const b = buildNationalPopup(r); return { first: b.children[1].firstChild.textContent, facts: b.querySelector('.nat-facts').firstChild.textContent }; })()`);
        if (got.first !== `活動建議（環境部）：${want.general}` || got.facts !== `AQI: ${aqi}（${want.name}）`) bad.push({ aqi, got });
    }
    ck('彈窗第一行活動建議與等級名稱：12 個 AQI 值和官方原文逐字相同', '0 個不同', bad, bad.length === 0);
    const help = await page.evaluate(`(() => { Guide.open(); const t = [...document.querySelectorAll('.help-level')].map(e => [...e.children].map(c => c.textContent)); Guide.close(); return t; })()`);
    const wantHelp = official.map(a => [`AQI ${a.aqi_min === '301' ? '301 以上' : `${a.aqi_min}–${a.aqi_max}`} ${a.name}`, `一般民眾：${a.general}`, ...(a.students ? [`學生：${a.students}`] : []), `敏感族群：${a.sensitive_1}${a.sensitive_2}`]);
    ck('說明頁的三欄建議和官方原文逐字相同', '6 級全部相同', help.length === 6 && JSON.stringify(help) === JSON.stringify(wantHelp) ? '6 級全部相同' : help, JSON.stringify(help) === JSON.stringify(wantHelp));
    const none = await page.evaluate(`[{ aqi: null }, { aqi: '' }, { aqi: '53', time: Date.now() - 4 * 3600000 }].map(o => { const r = { ...national.recs[0], time: Date.now(), ...o }; Object.assign(r, nationalLevel(r)); return buildNationalPopup(r).children[1].textContent; })`);
    ck('AQI 缺值或資料過期：不提供活動建議', '沒有即時 AQI，不提供活動建議', none, none.every(t => t === '沒有即時 AQI，不提供活動建議'));

    // ---- 版面 ----
    await page.evaluate(`(() => { const r = national.recs.find(r => r.id === 'moenv-${longest}'); Object.assign(r, { aqi: '155', pollutant: '臭氧八小時', ws: 3, wd: 0 }); Object.assign(r, nationalLevel(r)); drawNational(); localStorage.clear(); return true; })()`);
    for (const [w, h, mobile] of [[1280, 800, false], [375, 667, true], [320, 568, true]]) {
        await page.setViewport(w, h, mobile);
        await page.evaluate(`map.closePopup(); map.invalidateSize({ animate: false }); map.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom, { animate: false }); true`);
        await wait(400);
        for (const tab of [0, 1]) {
            const p = await page.evaluate(`(async () => { map.closePopup(); const m = nationalMarkers.get('moenv-${longest}'); m.openPopup(); await new Promise(r => setTimeout(r, 900)); document.querySelectorAll('.nat-tabs button')[${tab}].click(); await new Promise(r => setTimeout(r, 500));
                const R = e => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }, el = m.getPopup().getElement(), c = el.querySelector('.leaflet-popup-content');
                return { map: R(map.getContainer()), popup: R(el), title: R(c.querySelector('strong')), scroll: [c.scrollHeight, c.clientHeight], tabs: c.querySelectorAll('.nat-tabs button').length, upwind: !!c.querySelector('button.upwind-line'), advice: c.querySelector('.nat-advice').innerText }; })()`);
            ck(`彈窗 ${w}×${h} ${tab ? '歷史風向' : '趨勢'}分頁：最長的建議文字，整個在地圖內、不用捲動、頂端沒被切掉`, '在地圖內', p,
                p.popup[0] >= p.map[0] && p.popup[1] >= p.map[1] && p.popup[2] <= p.map[2] && p.popup[3] <= p.map[3] && p.title[1] >= p.map[1] && p.scroll[0] <= p.scroll[1] && p.tabs === 2 && p.upwind && p.advice.includes('特別是減少戶外活動'));
        }
        await shot(page, `popup_${w}`);
    }
    page.errors = page.errors.filter(e => !/404.*rain-data/.test(e));   // 測試沒有準備雨量資料，切到雨量時的 404 是預期的
    noErrors(page, '第一期介面');
    await page.close();

    // 重新載入後看手機與電腦的首頁：圖例、按鈕大小、互不遮住
    for (const [w, h, mobile] of [[1280, 800, false], [375, 667, true], [320, 568, true]]) {
        const p = await openPage(pages, { national, closeModal: false });
        await p.setViewport(w, h, mobile);
        await p.evaluate(`localStorage.clear(); true`);
        await p.goto(url);
        await p.waitFor(waitDone);
        await closeModal(p);
        await wait(1200);
        const s = await p.evaluate(`(async () => { const b = id => document.getElementById(id).getBoundingClientRect(), size = id => [Math.round(b(id).width), Math.round(b(id).height)], hit = (x, y) => b(x).left < b(y).right && b(x).right > b(y).left && b(x).top < b(y).bottom && b(x).bottom > b(y).top;
            const m = b('map'), out = { legendOpen: document.getElementById('legend-trigger').getAttribute('aria-expanded'), bodyShown: getComputedStyle(document.getElementById('legend-body')).display !== 'none', sizes: { help: size('help-btn'), tip: size('tip-close'), legend: size('legend-trigger') },
                overlap: hit('tip', 'help-btn') || hit('tip', 'legend-window') || hit('tip', 'countdown-timer'), inMap: ['tip', 'help-btn', 'legend-window'].every(i => b(i).left >= m.left && b(i).right <= m.right && b(i).top >= m.top && b(i).bottom <= m.bottom), timer: getComputedStyle(document.getElementById('countdown-timer')).visibility };
            const sb = document.getElementById('stale-banner'), old = [sb.textContent, sb.style.display]; sb.textContent = '微型感測器資料已超過 2 小時沒有更新，請以黑框大圓為準'; sb.style.display = 'block'; await new Promise(r => setTimeout(r, 300)); out.stale = !hit('tip', 'stale-banner') && b('tip').bottom <= m.bottom; [sb.textContent, sb.style.display] = old;
            document.getElementById('tip-close').click(); out.timerAfter = getComputedStyle(document.getElementById('countdown-timer')).visibility; out.timerHit = hit('countdown-timer', 'help-btn'); return out; })()`);
        ck(`首頁 ${w}×${h}：圖例預設${mobile ? '收合' : '展開'}，「？」、×、圖例標題至少 44×44，提示不遮住倒數和過期警示`, mobile ? '收合' : '展開', s,
            s.legendOpen === String(!mobile) && s.bodyShown === !mobile && Object.values(s.sizes).every(([a, b]) => a >= 44 && b >= 44) && !s.overlap && s.inMap && s.timer === 'visible' && s.stale && s.timerAfter === 'visible' && !s.timerHit);
        await p.evaluate(`document.getElementById('legend-trigger').focus(); true`);
        await key(p, 'Enter', 13);
        const t = await p.evaluate(`(() => { const m = document.getElementById('map').getBoundingClientRect(), l = document.getElementById('legend-window').getBoundingClientRect(); return { open: document.getElementById('legend-trigger').getAttribute('aria-expanded'), inMap: l.top >= m.top && l.bottom <= m.bottom && l.right <= m.right }; })()`);
        ck(`首頁 ${w}×${h}：圖例可以用鍵盤開合，展開後在地圖內`, String(mobile), t, t.open === String(mobile) && t.inMap);
        await p.evaluate(`localStorage.clear(); true`);
        await p.goto(url); await p.waitFor(waitDone); await closeModal(p); await wait(1200);
        await shot(p, `home_${w}`);
        if (mobile) { await p.evaluate(`document.getElementById('help-btn').click(); true`); await wait(300); await shot(p, `help_${w}`);
            const f = await p.evaluate(`(() => { const d = document.getElementById('help'); return { wide: d.scrollWidth - d.clientWidth, scroll: d.scrollHeight > d.clientHeight, page: document.documentElement.scrollWidth <= innerWidth }; })()`);
            ck(`說明頁 ${w}×${h}：可往下捲，沒有橫向捲動`, '無橫向捲動', f, f.wide <= 0 && f.scroll && f.page); }
        noErrors(p, `第一期介面 ${w}px`);
        await p.close();
    }

    // ---- 瀏覽器儲存被停用 ----
    const q = await openPage(pages, { national, closeModal: false });
    await q.addInitScript(`Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });`);
    await q.goto(url);
    await q.waitFor(waitDone);
    await closeModal(q);
    await wait(1200);
    const blocked = await q.evaluate(`(() => { const a = ${TIP}; document.getElementById('tip-close').click(); return [a !== '', ${TIP}, stations.size]; })()`);
    ck('瀏覽器儲存被停用：網站照常運作，沒有錯誤', '提示出現、可關、0 個錯誤', { blocked, errors: q.errors }, blocked[0] && blocked[1] === '' && blocked[2] === 8 && q.errors.length === 0);
    await q.close();

    const csv = v => `"${String(v).replace(/"/g, '""')}"`;
    await writeFile(path.join(ROOT, '02_data', 'onboarding_check.csv'), '\ufeff' + [['項目', '預期', '實際', '結果'], ...rows].map(r => r.map(csv).join(',')).join('\n') + '\n');
}
