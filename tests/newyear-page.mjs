// 跨年煙火秀與跨年卡片 (newyear.js、newyear-sound.js，需要瀏覽器)。由 run-tests.mjs 呼叫；倒數本身的規則在 run-tests.mjs 的 6b。
import { normalize } from '../tools/fetch-moenv.mjs';
import { nationalApi } from './lib/routes.mjs';
import { realFixture } from './moenv-history-tool.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const setNow = iso => `__setNow(Date.parse(${JSON.stringify(iso)})); updateClocks();`;

async function stationsAt(iso) {
    const time = new Date(iso).toISOString();
    const stations = normalize(await realFixture('moenv-aqx_p_432-real-20261228.json.gz')).stations;
    for (const s of stations) s.time = time;
    return { source: 'test', fetchedAt: time, latest: time, count: stations.length, stations };
}

export async function newYearChecks({ openPage, check, noErrors, waitDone, pages }) {
    const doc = await stationsAt('2026-12-31T23:00:00+08:00');
    const IMPACT = `window.NewYearImpact = { open() {} };`;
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
        check('00:00 後 3 分鐘內才進站：煙火秀從頭放，至少 1 分鐘', late.on && late.from >= 150 && late.from < 150.05 && late.len === 60, JSON.stringify(late));
        // 雨量模式：地圖上沒有國家測站，光點不飛
        const rain = await page.evaluate(`(() => { document.getElementById('ny-landing')?.remove(); document.body.classList.add('rain-mode'); ${setNow('2028-01-01T00:02:40+08:00')} closeStartModal(); const r = !document.getElementById('ny-landing'); document.body.classList.remove('rain-mode'); return r; })()`);
        check('雨量模式關閉煙火秀：直接回到雨量地圖', rain);
        const snd = await page.evaluate(`(() => { ${setNow('2028-06-01T12:00:00+08:00')} previewNewYear(); const b = document.getElementById('ny-sound'); const a = [b.getAttribute('aria-pressed'), getComputedStyle(b).display]; b.click(); const c = b.getAttribute('aria-pressed'); closeStartModal(); return [...a, c, b.getAttribute('aria-pressed')]; })()`);
        check('聲音預設關閉，按了才開，結束後關掉', snd[0] === 'false' && snd[1] !== 'none' && snd[2] === 'true' && snd[3] === 'false', JSON.stringify(snd));
        // 用離線音訊把整場聲音算出來：不破音、愈來愈響、中間沒有空白；手機喇叭放不出低音，只看 350 Hz 以上也要聽得到
        const audio = await page.evaluate(`(async () => { const T = NewYearShow._test, S = NewYearSound, rate = 48000, sec = 52, c = new OfflineAudioContext(2, rate * sec, rate), rig = S.makeRig(c);
            const cues = T.cuesBetween(T.buildScene(national.recs, 2027), -11, 40); for (const q of cues) S.play(rig, q, q.t + 11);
            const b = await c.startRendering(), c2 = new OfflineAudioContext(1, rate * sec, rate), src = c2.createBufferSource(), hp = c2.createBiquadFilter(); src.buffer = b; hp.type = 'highpass'; hp.frequency.value = 350; src.connect(hp).connect(c2.destination); src.start();
            const mid = (await c2.startRendering()).getChannelData(0); let peak = 0, bad = 0;
            const rms = (x, y, d = mid) => { let s = 0, n = 0; for (let i = Math.floor((x + 11) * rate); i < (y + 11) * rate; i++) { s += d[i] * d[i]; n++; } return +Math.sqrt(s / n).toFixed(4); };
            for (let k = 0; k < 2; k++) for (const v of b.getChannelData(k)) { if (!Number.isFinite(v)) bad++; peak = Math.max(peak, Math.abs(v)); }
            let quiet = 9; for (let t = 0; t < 38; t++) quiet = Math.min(quiet, rms(t, t + 1));
            return { cues: cues.length, missing: cues.filter(q => !rig.bank[q.buf]).length, peak: +peak.toFixed(3), bad, early: rms(-9, -6), late: rms(-4, -1), sweep: rms(2, 19), finale: rms(21, 25), quiet }; })()`);
        check('煙火聲：整場算得出來、不破音，倒數漸強、齊放最響', audio.bad === 0 && audio.missing === 0 && audio.peak > 0.3 && audio.peak < 0.98 && audio.late > audio.early * 1.3 && audio.sweep > 0.04 && audio.finale > audio.sweep * 1.3, JSON.stringify(audio));
        check('煙火聲：零點之後沒有一整秒是安靜的', audio.quiet > 0.008, String(audio.quiet));
        // 手機上分段準備聲音，準備好以後每一段都在
        const live = await page.evaluate(`(async () => { const rig = NewYearSound.makeRig(new OfflineAudioContext(1, 128, 44100), true); for (let i = 0; i < 100 && Object.keys(rig.bank).length < NewYearSound._test.RECIPES.length; i++) await new Promise(r => setTimeout(r, 50)); return [Object.keys(rig.bank).length, NewYearSound._test.RECIPES.length]; })()`);
        check('聲音分段準備，最後全部到齊', live[0] === live[1], live.join('／'));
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

    // 煙火秀放不出來：倒數照走，零點放原本的煙火
    {
        const page = await mk();
        const r = await page.evaluate(`(() => { NewYearShow.start = () => { throw new Error('測試'); }; ${setNow('2026-12-31T23:59:55+08:00')} const a = document.getElementById('dynamic-greeting').textContent;
            ${setNow('2027-01-01T00:00:00+08:00')} return { a, b: document.getElementById('dynamic-greeting').textContent, old: fireworks.timer !== null }; })()`);
        check('煙火秀播放失敗：倒數照常，零點改放原本的煙火', r.a === '5' && r.b === '2027 新年快樂' && r.old, JSON.stringify(r));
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
            const r = await page.evaluate(`(async () => { ${IMPACT} newYear.dismissed = null; ${setNow('2027-01-01T00:00:00+08:00')} ${setNow('2027-01-01T00:00:40+08:00')} await new Promise(r => setTimeout(r, 250));
                const box = e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
                const btn = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
                const q = s => document.querySelector(s), out = { digits: NewYearShow._test.layout(innerWidth, innerHeight).digits, greet: box(q('#dynamic-greeting')), brand: box(q('.brand-text')), caption: box(q('#ny-caption')), close: btn(q('.close-btn')), sound: btn(q('#ny-sound')), impact: btn(q('#ny-impact')) };
                closeStartModal(); return out; })()`);
            const names = Object.keys(r);
            for (const n of names) if (r[n].h === 0 || r[n].x < 0 || r[n].y < 0 || r[n].x + r[n].w > w + 0.5 || r[n].y + r[n].h > h + 0.5) bad.push(`${w}x${h} ${n} 超出畫面`);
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

    // 跨年卡片與「各地煙火的空品影響」入口
    {
        const page = await mk();
        await page.evaluate(`window.NewYearImpact = undefined; true`);   // 先當作空品影響的功能沒載入
        const card = iso => page.evaluate(`(() => { __setNow(Date.parse(${JSON.stringify(iso)})); NewYearCard.tick(); const c = document.getElementById('ny-card');
            return { show: !c.hidden && c.offsetHeight > 0, btn: c.hidden ? [] : [...c.querySelectorAll('button')].map(b => b.textContent), text: c.textContent }; })()`);
        const plain = [await card('2026-12-30T12:00:00+08:00'), await card('2027-01-02T00:01:00+08:00')];
        const eve = await card('2026-12-31T09:00:00+08:00'), first = await card('2027-01-01T09:00:00+08:00');
        check('跨年卡片：12/31 預告並可看預演，1/1 可重看，其他日子不顯示', plain.every(p => !p.show) && eve.show && /23:59:50/.test(eve.text) && eve.btn.join() === '先看預演' && first.show && first.btn.join() === '重看煙火', JSON.stringify({ plain, eve, first }));
        await page.evaluate(`document.querySelector('.ny-play').click(); true`);
        check('跨年卡片：按「重看煙火」開始重看', await page.evaluate(`newYear.active && newYear.preview && /重看/.test(document.querySelector('.brand-text').textContent)`));
        const state = `(() => { const b = document.getElementById('ny-impact'); return b.offsetHeight > 0; })()`;
        const seen = await page.evaluate(`(() => { __setNow(newYear.target + 40000); checkNewYear(Date.now()); const off = ${state};
            window.__opened = 0; window.NewYearImpact = { open() { window.__opened++; } }; __setNow(newYear.target + 5000); checkNewYear(Date.now()); const early = ${state};
            __setNow(newYear.target + 40000); checkNewYear(Date.now()); const on = ${state}; document.getElementById('ny-impact').click();
            return { off, early, on, opened: window.__opened, modal: document.getElementById('modal').style.display }; })()`);
        const more = await card('2027-01-01T09:00:00+08:00');
        check('空品影響入口：功能不在時不出現；在的時候放完一輪才出現，按了先回地圖再打開', !seen.off && !seen.early && seen.on && seen.opened === 1 && seen.modal === 'none' && more.btn.join() === '重看煙火,看各地煙火的空品影響', JSON.stringify({ seen, more }));
        noErrors(page, '跨年卡片');
        await page.close();
    }
}

// 版面截圖 (資料為 2026-12-28 的真實回應，時間平移)
export async function newYearScreenshots({ openPage, saveScreenshot, waitDone, pages }) {
    const doc = await stationsAt('2026-12-31T23:00:00+08:00');
    for (const [name, w, h, mobile] of [['1280', 1280, 800, false], ['375', 375, 812, true]]) {
        const page = await openPage(pages, { national: nationalApi(doc) });
        await page.setViewport(w, h, mobile);
        await page.waitFor(waitDone);
        for (const [label, iso] of [['countdown', '2026-12-31T23:59:55.2+08:00'], ['south', '2027-01-01T00:00:01.2+08:00'], ['middle', '2027-01-01T00:00:08+08:00'], ['volley', '2027-01-01T00:00:22.2+08:00'], ['final', '2027-01-01T00:00:33+08:00']]) {
            await page.evaluate(`${setNow(iso)} true`);
            await wait(250);
            await saveScreenshot(page, `newyear_show_${name}_${label}`);
        }
        await page.evaluate(`closeStartModal(); true`);
        await wait(2000);
        await page.evaluate(`(() => { __setNow(Date.parse('2026-12-31T20:00:00+08:00')); updateClocks(); NewYearCard.tick(); document.getElementById('ny-card').scrollIntoView({ block: 'start' }); return true; })()`);
        await wait(300);
        await saveScreenshot(page, `newyear_show_${name}_card`);
        await page.close();
    }
}
