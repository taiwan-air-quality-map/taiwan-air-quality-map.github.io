// 跨年煙火秀與跨年卡片 (newyear.js，需要瀏覽器)。由 run-tests.mjs 呼叫；倒數本身的規則在 run-tests.mjs 的 6b。
import { normalize } from '../tools/fetch-moenv.mjs';
import { nationalApi } from './lib/routes.mjs';
import { realFixture } from './moenv-history-tool.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const json = v => () => ({ body: JSON.stringify(v), headers: { 'Content-Type': 'application/json' } });
const MIDNIGHT = Date.parse('2027-01-01T00:00:00+08:00'), HOUR = 3600 * 1000;
const setNow = iso => `__setNow(Date.parse(${JSON.stringify(iso)})); updateClocks();`;

async function stationsAt(iso) {
    const time = new Date(iso).toISOString();
    const stations = normalize(await realFixture('moenv-aqx_p_432-real-20261228.json.gz')).stations;
    for (const s of stations) s.time = time;
    return { source: 'test', fetchedAt: time, latest: time, count: stations.length, stations };
}

// 趨勢檔：latest 時往前 24 小時。預設每站 10；1 號站跨年後升到 40、2 號站降到 2、4 號站跨年前只有 1 小時、5 號站跨年後沒有資料
function historyAt(iso, stations) {
    const end = Date.parse(iso), start = end - 23 * HOUR, out = {};
    const at = f => Array.from({ length: 24 }, (_, i) => f((start + i * HOUR - MIDNIGHT) / HOUR));
    for (const s of stations) out[s.id] = { aqi: at(() => 30), pm25: at(() => 10) };
    out['1'].pm25 = at(h => (h === 0 ? 300 : h > 0 ? 40 : 10));   // 0 時的極端值不該算進任何一邊
    out['2'].pm25 = at(h => (h > 0 ? 2 : 10));
    out['4'].pm25 = at(h => (h < -1 ? null : 50));
    out['5'].pm25 = at(h => (h > 0 ? null : 10));
    out['6'].pm25 = at(h => (h > 0 ? 14 : 10));   // 差 4：不算上升
    return { source: 'test', start: new Date(start).toISOString(), hours: 24, stations: out };
}

export async function newYearChecks({ openPage, check, noErrors, waitDone, pages }) {
    const doc = await stationsAt('2026-12-31T23:00:00+08:00');
    const mk = async (opt = {}) => { const page = await openPage(pages, { national: nationalApi(doc), ...opt }); await page.waitFor(waitDone); return page; };

    {
        const page = await mk();
        await page.evaluate(`${setNow('2026-12-31T23:59:55+08:00')} true`);
        const s = await page.evaluate(`(() => { const s = NewYearShow.scene(); const n = s.stations;
            return { n: n.length, recs: national.recs.length, real: s.real, sorted: n.every((x, i) => i === 0 || (x.lat >= n[i - 1].lat && x.at > n[i - 1].at)), first: n[0].at, last: n.at(-1).at,
                     looks: n.every(x => x.level === national.recs.find(r => r.id === x.id).level), colors: new Set(n.map(x => x.color)).size, levels: new Set(n.map(x => x.level)).size,
                     sum: Object.values(s.count).reduce((a, b) => a + b, 0) }; })()`);
        check('煙火秀：每座國家測站一發，由南到北，20 秒內放完一輪', s.real && s.n === s.recs && s.n >= 80 && s.sorted && s.first < 0.5 && s.last < 20, JSON.stringify(s));
        check('煙火秀：顏色依該站當下的空品等級', s.looks && s.colors === s.levels && s.sum === s.n, JSON.stringify(s));
        const caps = [];
        for (const iso of ['2026-12-31T23:59:57+08:00', '2027-01-01T00:00:05+08:00', '2027-01-01T00:00:35+08:00']) caps.push(await page.evaluate(`${setNow(iso)} document.getElementById('ny-caption').textContent`));
        check('煙火秀：說明先寫怎麼看，放完一輪後列出各等級站數與資料時間', caps[0] === '' && /每一發是一座國家測站/.test(caps[1]) && new RegExp(`^此刻全台 ${s.n} 座測站：.+（23:00 資料）$`).test(caps[2]), JSON.stringify(caps));

        const cost = await page.evaluate(`(() => { const T = NewYearShow._test, c = document.createElement('canvas'); c.width = 750; c.height = 1624; const g = c.getContext('2d'); g.scale(2, 2);
            const sc = NewYearShow.scene(), pl = T.place(sc, 375, 812, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }));
            return [5, 12, 22.7, 26, 40].map(t => { const a = performance.now(); for (let i = 0; i < 5; i++) T.draw(g, sc, pl, t); g.getImageData(0, 0, 1, 1); return [t, +((performance.now() - a) / 5).toFixed(1)]; }); })()`);
        check('煙火秀：每格畫面的計算時間 (毫秒，無顯示卡的測試機，只供參考)', cost.every(([, ms]) => ms < 200), JSON.stringify(cost));

        // 關閉時光點飛回地圖，結束後自己移除，期間不擋操作
        const land = await page.evaluate(`(() => { document.querySelector('.close-btn').click(); const c = document.getElementById('ny-landing');
            return { modal: document.getElementById('modal').style.display, canvas: !!c, pe: c && getComputedStyle(c).pointerEvents, run: NewYearShow.isRunning() }; })()`);
        await wait(2600);
        const gone = await page.evaluate(`!document.getElementById('ny-landing')`);
        check('關閉煙火秀：光點飛回地圖、不擋操作、結束後移除', land.modal === 'none' && land.canvas && land.pe === 'none' && !land.run && gone, JSON.stringify({ land, gone }));

        // 預演：不影響真正的跨年
        const pv = await page.evaluate(`(() => { ${setNow('2027-12-20T20:00:00+08:00')} previewNewYear(); const o = () => ({ brand: document.querySelector('.brand-text').textContent, greet: document.getElementById('dynamic-greeting').textContent, on: newYear.active });
            const a = o(); ${setNow('2027-12-20T20:00:11+08:00')} const b = o(); ${setNow('2027-12-20T20:01:11+08:00')} const c = o();
            previewNewYear(); closeStartModal(); const d = newYear.dismissed; ${setNow('2027-12-31T23:59:45+08:00')} previewNewYear(); const e = o(); ${setNow('2027-12-31T23:59:51+08:00')} const f = o(); closeStartModal();
            return { a, b, c, d, e, f }; })()`);
        check('預演：畫面標「預演」，從 10 倒數、放完自動結束', pv.a.brand === '跨年倒數 2028（預演）' && pv.a.greet === '10' && pv.b.brand.endsWith('（預演）') && pv.b.greet === '2028 新年快樂' && !pv.c.on, JSON.stringify(pv));
        check('預演：關掉不算「今年不再開啟」；真正的倒數到了會接手', pv.d !== 2028 && pv.e.brand.endsWith('（預演）') && pv.f.brand === '跨年倒數 2028' && pv.f.greet === '9', JSON.stringify(pv));

        // 00:00 後才進站：從頭放
        const late = await page.evaluate(`(() => { newYear.dismissed = null; document.getElementById('modal').style.display = 'flex'; ${setNow('2028-01-01T00:02:30+08:00')}
            return { on: newYear.active, from: (newYear.showFrom - newYear.target) / 1000, len: (newYear.endAt - newYear.showFrom) / 1000 }; })()`);
        check('00:00 後 3 分鐘內才進站：煙火秀從頭放，至少 1 分鐘', late.on && late.from === 150 && late.len === 60, JSON.stringify(late));
        // 雨量模式：地圖上沒有國家測站，光點不飛
        const rain = await page.evaluate(`(() => { document.body.classList.add('rain-mode'); ${setNow('2028-01-01T00:02:40+08:00')} closeStartModal(); const r = !document.getElementById('ny-landing'); document.body.classList.remove('rain-mode'); return r; })()`);
        check('雨量模式關閉煙火秀：直接回到雨量地圖', rain);
        const snd = await page.evaluate(`(() => { ${setNow('2028-06-01T12:00:00+08:00')} previewNewYear(); const b = document.getElementById('ny-sound'); const a = [b.getAttribute('aria-pressed'), getComputedStyle(b).display]; b.click(); const c = b.getAttribute('aria-pressed'); closeStartModal(); return [...a, c, b.getAttribute('aria-pressed')]; })()`);
        check('聲音預設關閉，按了才開，結束後關掉', snd[0] === 'false' && snd[1] !== 'none' && snd[2] === 'true' && snd[3] === 'false', JSON.stringify(snd));
        noErrors(page, '煙火秀');
        await page.close();
    }

    // 測站資料抓不到：照樣有煙火；倒數途中資料才到就換上
    {
        const page = await mk({ national: undefined });
        const r = await page.evaluate(`(() => { ${setNow('2027-01-01T00:00:00+08:00')} ${setNow('2027-01-01T00:00:05+08:00')} const s = NewYearShow.scene();
            return { run: NewYearShow.isRunning(), real: s.real, n: s.stations.length, cap: document.getElementById('ny-caption').textContent }; })()`);
        check('測站資料抓不到：用內建位置放金色煙火，並說明不是空品', r.run && !r.real && r.n >= 80 && r.cap === '測站資料還沒載入，先放金色煙火', JSON.stringify(r));
        const sw = await page.evaluate(`(() => { national.recs = ${JSON.stringify(doc.stations.map(s => ({ id: `moenv-${s.id}`, name: s.name, city: s.county, aqi: String(s.aqi), lat: s.lat, lng: s.lng, level: '良好' })))}; checkNewYear(Date.now()); return NewYearShow.scene().real; })()`);
        check('測站資料在途中才到：換成測站的顏色，不重播', sw);
        noErrors(page, '煙火秀 (沒有測站資料)');
        await page.close();
    }

    // newyear.js 沒載入 (例如快取新舊混用)：退回原本的隨機煙火
    {
        const page = await mk();
        await page.addInitScript(`Object.defineProperty(window, 'NewYearShow', { value: 0 });`);
        await page.goto(await page.evaluate('location.href'));
        const r = await page.evaluate(`(() => { closeStartModal(); ${setNow('2027-01-01T00:00:00+08:00')} return { type: typeof NewYearShow, on: newYear.active, old: fireworks.timer !== null, greet: document.getElementById('dynamic-greeting').textContent }; })()`);
        check('newyear.js 沒載入：退回原本的隨機煙火', r.type === 'number' && r.on && r.old && r.greet === '2027 新年快樂', JSON.stringify(r));
        await page.close();
    }

    // 減少動態：靜態畫面
    {
        const page = await mk();
        await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        const r = await page.evaluate(`(async () => { ${setNow('2027-01-01T00:00:00+08:00')} __setNow(Date.parse('2027-01-01T00:00:40+08:00')); await new Promise(r => setTimeout(r, 300));
            const c = document.getElementById('fireworks-canvas'), g = c.getContext('2d'), read = () => g.getImageData(0, 0, c.width, c.height).data.slice(), a = read(); await new Promise(r => setTimeout(r, 700)); const b = read();
            let diff = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 8) diff++;
            const anim = getComputedStyle(document.getElementById('dynamic-greeting')).animationName; closeStartModal(); return { diff, anim, land: !!document.getElementById('ny-landing') }; })()`);
        check('系統設定「減少動態」：畫面靜止，文字不縮放，光點不飛', r.diff === 0 && r.anim === 'none' && !r.land, JSON.stringify(r));
        noErrors(page, '減少動態');
        await page.close();
    }

    // 版面：文字、年份、說明、按鈕互不重疊
    {
        const page = await mk();
        const bad = [];
        for (const [w, h, mobile] of [[1366, 768, false], [375, 812, true], [320, 640, true], [812, 300, true], [768, 1024, true], [1920, 1080, false]]) {
            await page.setViewport(w, h, mobile);
            const r = await page.evaluate(`(async () => { newYear.dismissed = null; ${setNow('2027-01-01T00:00:00+08:00')} ${setNow('2027-01-01T00:00:40+08:00')} await new Promise(r => setTimeout(r, 250));
                const box = e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
                const btn = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
                const q = s => document.querySelector(s), out = { digits: NewYearShow._test.layout(innerWidth, innerHeight).digits, greet: box(q('#dynamic-greeting')), brand: box(q('.brand-text')), caption: box(q('#ny-caption')), close: btn(q('.close-btn')), sound: btn(q('#ny-sound')) };
                closeStartModal(); return out; })()`);
            const names = Object.keys(r);
            for (const n of names) if (r[n].x < 0 || r[n].y < 0 || r[n].x + r[n].w > w + 0.5 || r[n].y + r[n].h > h + 0.5) bad.push(`${w}x${h} ${n} 超出畫面`);
            for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
                const a = r[names[i]], b = r[names[j]];
                if (a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1) bad.push(`${w}x${h} ${names[i]}×${names[j]}`);
            }
        }
        check('煙火秀版面：電腦、手機、平板、橫放的文字與按鈕都在畫面內、互不重疊', bad.length === 0, bad.join('；'));
        await page.close();
    }

    // 網址 #newyear 直接看預演
    {
        const page = await openPage(pages, { national: nationalApi(doc), closeModal: false });
        await page.evaluate(`location.hash = 'newyear'; true`);
        const load = page.once('Page.loadEventFired');
        await page.send('Page.reload');
        await load;
        const r = await page.evaluate(`({ on: newYear.active, pv: newYear.preview, brand: document.querySelector('.brand-text').textContent, old: fireworks.timer })`);
        check('網址加 #newyear：進站直接看預演', r.on && r.pv && /預演/.test(r.brand) && r.old === null, JSON.stringify(r));
        await page.close();
    }

    // 跨年卡片
    {
        let hist = historyAt('2027-01-01T00:00:00+08:00', doc.stations), reqs = 0;
        const page = await mk({ history: () => { reqs++; return json(hist)(); } });
        const card = iso => page.evaluate(`(async () => { __setNow(Date.parse(${JSON.stringify(iso)})); trend.nextAt = 0; await NewYearCard.tick(); const c = document.getElementById('ny-card');
            return { show: !c.hidden && c.offsetHeight > 0, text: c.textContent, rows: [...c.querySelectorAll('.ny-rows button')].map(b => b.textContent) }; })()`);
        const plain = [await card('2026-12-30T12:00:00+08:00'), await card('2027-01-02T00:01:00+08:00')];
        const none = reqs;
        const eve = await card('2026-12-31T09:00:00+08:00');
        check('跨年卡片：平常日不顯示、不多抓資料；12/31 預告並可看預演', plain.every(p => !p.show) && none === 0 && reqs === 0 && eve.show && /23:59:50/.test(eve.text) && /先看預演/.test(eve.text), JSON.stringify({ plain, none, reqs, eve }));
        const w = await card('2027-01-01T00:10:00+08:00');
        check('跨年卡片：跨年後的數值還沒到時照實說', w.show && w.rows.length === 0 && /凌晨 1 點半以後才有/.test(w.text), w.text);
        hist = historyAt('2027-01-01T01:00:00+08:00', doc.stations);
        const one = await card('2027-01-01T01:35:00+08:00');
        check('跨年卡片：只有 1 小時資料時寫明', one.rows.length === 1 && /後：1\/1 1 時（資料會陸續補上）/.test(one.text), one.text);
        hist = historyAt('2027-01-01T08:00:00+08:00', doc.stations);
        const c = await card('2027-01-01T08:30:00+08:00'), n = doc.stations.length;
        check('跨年卡片：前 3 小時與後 3 小時平均相比；資料不足的站不算，0 時不算，差 5 以上才算變化',
            c.rows.length === 1 && /10 → 40\+30$/.test(c.rows[0]) && c.text.includes(`${n - 2} 座國家測站：1 站上升、1 站下降、${n - 4} 站變化不大`), c.text);
        check('跨年卡片：寫明不能直接說是煙火造成', /不能直接說是煙火造成/.test(c.text));
        const pop = await page.evaluate(`(() => { document.querySelector('.ny-rows button').click(); return document.querySelector('.leaflet-popup-content')?.textContent.slice(0, 20); })()`);
        check('跨年卡片：點測站會移到該站並打開彈窗', new RegExp(doc.stations.find(s => s.id === '1').name).test(pop || ''), pop);
        hist = historyAt('2027-01-01T22:00:00+08:00', doc.stations);
        const old = await card('2027-01-01T22:30:00+08:00');
        check('跨年卡片：趨勢檔不再含跨年前的小時後，不再比較，仍可重看', old.show && old.rows.length === 0 && !/站上升/.test(old.text) && /重看煙火/.test(old.text), old.text);
        for (const w2 of [375, 320]) {
            await page.setViewport(w2, 700, true);
            hist = historyAt('2027-01-01T08:00:00+08:00', doc.stations);
            await card('2027-01-01T08:30:00+08:00');
            const o = await page.evaluate(`(() => { const d = document.getElementById('dashboard'); return [d.scrollWidth - d.clientWidth, [...document.querySelectorAll('#ny-card *')].every(e => e.getBoundingClientRect().right <= innerWidth)]; })()`);
            check(`跨年卡片：${w2}px 寬不溢出`, o[0] <= 0 && o[1], JSON.stringify(o));
        }
        noErrors(page, '跨年卡片');
        await page.close();
    }
}

// 版面截圖 (資料為 2026-12-28 的真實回應，時間平移；跨年前後的變化是模擬數字)
export async function newYearScreenshots({ openPage, saveScreenshot, waitDone, pages }) {
    const doc = await stationsAt('2026-12-31T23:00:00+08:00');
    const hist = historyAt('2027-01-01T08:00:00+08:00', doc.stations);
    for (const [name, w, h, mobile] of [['1280', 1280, 800, false], ['375', 375, 812, true]]) {
        const page = await openPage(pages, { national: nationalApi(doc), history: json(hist) });
        await page.setViewport(w, h, mobile);
        await page.waitFor(waitDone);
        for (const [label, iso] of [['countdown', '2026-12-31T23:59:55.2+08:00'], ['south', '2027-01-01T00:00:01.2+08:00'], ['middle', '2027-01-01T00:00:08+08:00'], ['volley', '2027-01-01T00:00:22.2+08:00'], ['final', '2027-01-01T00:00:33+08:00']]) {
            await page.evaluate(`${setNow(iso)} true`);
            await wait(250);
            await saveScreenshot(page, `newyear_show_${name}_${label}`);
        }
        await page.evaluate(`closeStartModal(); true`);
        await wait(2000);
        await page.evaluate(`(async () => { __setNow(Date.parse('2027-01-01T08:30:00+08:00')); trend.nextAt = 0; await NewYearCard.tick(); document.getElementById('ny-card').scrollIntoView({ block: 'start' }); return true; })()`);
        await wait(300);
        await saveScreenshot(page, `newyear_show_${name}_card`);
        await page.close();
    }
}
