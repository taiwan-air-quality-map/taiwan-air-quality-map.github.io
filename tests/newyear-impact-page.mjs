// 跨年煙塵：推估算式、抓取工具、畫面。由 run-tests.mjs 呼叫；不需要瀏覽器的部分可單獨執行：node tests/newyear-impact-page.mjs
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTown } from '../tools/fetch-newyear-wind.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.join(HERE, '..'), HOUR = 3600 * 1000;
const M = createRequire(import.meta.url)('../newyear-impact.js');
const NY = Date.parse('2027-01-01T00:00:00+08:00');
const json = v => ({ body: JSON.stringify(v), headers: { 'Content-Type': 'application/json' } });
const readJson = async f => JSON.parse(await readFile(path.join(ROOT, f), 'utf8'));

export async function newyearCoreChecks(check) {
    const conf = await readJson('newyear-impact.json'), wind = await readJson('newyear-wind.json');
    // ---- 推估 ----
    const site = { id: 'x', lat: 24, lng: 121, start: '2027-01-01T00:00:00+08:00', sec: 300 };
    const steady = (d, s) => { const v = [M.vec([d, s])]; return { lo: { times: [NY], vals: v }, hi: { times: [NY], vals: v } }; };
    const run = (d, s) => M.summarize(M.simulate(site, steady(d, s)));
    const dirs = [[0, '南'], [45, '西南'], [90, '西'], [135, '西北'], [180, '北'], [225, '東北'], [270, '東'], [315, '東南']].map(([d, want]) => [M.dirName(run(d, 5).to), want]);
    check('跨年煙塵：煙往風的下游走，8 個方位都對', dirs.every(([a, b]) => a === b), JSON.stringify(dirs));
    const n = run(0, 5);
    check('跨年煙塵：風速 5 m/s，1 小時約 18 公里（放煙火的 5 分鐘和誤差之內）', n.km > 14 && n.km < 20 && n.level === 'sure', JSON.stringify(n));
    const calm = run(0, 0);
    check('跨年煙塵：沒有風時標「方向不確定」，不寫方位', calm.level === 'unsure' && /^方向不確定/.test(M.describe(calm)) && calm.km < 4, JSON.stringify([calm, M.describe(calm)]));
    const a = M.simulate(site, steady(0, 5)), b = M.simulate(site, steady(0, 5));
    check('跨年煙塵：同樣的輸入每次結果相同；粒子在放出之前留在原地', a.every((t, i) => t.xy.every((v, k) => v === b[i].xy[k])) && a.every(t => t.from >= 0 && t.from <= 5 && t.xy[0] === 0 && t.xy.every(Number.isFinite)));
    const p = (dx, dy) => M.passing(site, a, { lat: 24 + dy / 110.57, lng: 121 + dx / (111.32 * Math.cos(24 * Math.PI / 180)) });
    check('跨年煙塵：下風處的測站算經過，上風和側面不算', p(0, -10) > 0.3 && p(0, 10) < 0.02 && p(20, 0) < 0.02 && p(0, -400) === 0, JSON.stringify([p(0, -10), p(0, 10), p(20, 0)]));
    const mid = M.at([0, 10], [[0, 2], [10, 4]], 5);
    check('跨年煙塵：風隨時間內插，超出兩端用端點', mid[0] === 5 && mid[1] === 3 && M.at([0, 10], [[0, 2], [10, 4]], 99)[0] === 10 && M.at([0, 10], [[0, 2], [10, 4]], -5)[1] === 2);
    const r = M.rise([10, 12, null, 14], [30, 20, 25]), few = M.rise([10, null, null, null], [30, 20, 25]);
    check('跨年煙塵：跨年前取平均、跨年後取最高；缺太多小時不算', r.base === 12 && r.peak === 30 && r.diff === 18 && few === null && M.rise([1, 2, 3, 4], [5, null, null]) === null, JSON.stringify(r));

    // ---- 資料檔 ----
    const badSite = conf.sites.filter(s => !(s.lat > 21.8 && s.lat < 25.4 && s.lng > 118 && s.lng < 122.1) || !/^https:\/\//.test(s.url) || !s.src || !(Math.abs(Date.parse(s.start) - NY) < 5 * HOUR) || !(s.sec === null || (s.sec > 60 && s.sec < 1000)));
    check(`跨年煙塵：${conf.sites.length} 個地點都有座標、時間與出處，編號不重複`, conf.sites.length >= 15 && badSite.length === 0 && new Set(conf.sites.map(s => s.id)).size === conf.sites.length, JSON.stringify(badSite));
    const hot = y => Object.values(conf.past.years[y].stations).filter(x => { const q = M.rise(x.hrs.slice(1, 5), x.hrs.slice(5, 8)); return q.diff >= M.RISE && q.diff > x.p95; }).length;
    check('跨年煙塵：過去資料是 2024 和 2026；明顯升高 25 站與 11 站，平常的夜裡 3 站以下', Object.keys(conf.past.years).join() === '2024,2026' && hot(2024) === 25 && hot(2026) === 11 && Object.values(conf.past.years).every(y => y.usual_count <= 3), JSON.stringify([hot(2024), hot(2026)]));
    const g = conf.past.check;
    check('跨年煙塵：回頭檢查的三群加起來是全部測站', g.pass[1] + g.near[1] + g.far[1] === Object.values(conf.past.years).reduce((s, y) => s + Object.keys(y.stations).length, 0), JSON.stringify(g));
    check('跨年煙塵：備用的預報風每個地點都有，時間涵蓋 12/31 20 時到 1/1 3 時', conf.sites.every(s => wind.town.sites[s.id]?.every(x => x && x[0] % 45 === 0 && x[1] >= 0) && wind.wrf.sites[s.id].length === wind.wrf.times.length) && Date.parse(wind.town.times[0]) <= NY - 4 * HOUR && Date.parse(wind.town.times.at(-1)) >= NY + 3 * HOUR);

    // ---- 抓取工具 ----
    const raw = JSON.parse(gunzipSync(await readFile(path.join(HERE, 'fixtures', 'cwa-F-D0047-093-wind-real-20261230.json.gz'))));
    const town = parseTown(raw, conf.sites, 2027);
    check('fetch-newyear-wind：真實回應 19 個地點都對得到，風向文字轉成角度，「>= 11」讀成 11；同名的信義區、中山區取對縣市', Object.keys(town.sites).length === conf.sites.length && town.sites.hengshan.at(-1)[1] === 11 && JSON.stringify(town.sites.t101[2]) === '[225,3]' && JSON.stringify(town.sites.keelung[2]) === '[0,7]', JSON.stringify(town.sites.t101));
    let err = ''; try { parseTown(raw.slice(0, 1), conf.sites, 2027); } catch (e) { err = e.message; }
    check('fetch-newyear-wind：缺地點時不輸出', /只有 \d+／19/.test(err), err);

    const tmp = await mkdtemp(path.join(os.tmpdir(), 'nyi-')), f = n => path.join(tmp, n);
    const node = args => new Promise(res => execFile(process.execPath, args, { cwd: ROOT, env: { ...process.env, CWA_API_KEY: '' } }, (e, so, se) => res({ code: e ? e.code : 0, out: so + se })));
    try {
        await writeFile(f('town.json'), JSON.stringify(raw));
        const tool = (now, out, more = []) => node(['tools/fetch-newyear-wind.mjs', '--sites', 'newyear-impact.json', '--input', f('town.json'), '--out', f(out), '--now', now, ...more]);
        const w1 = await tool('2026-12-31T15:00:00Z', 'a.json', ['--prev', 'newyear-wind.json']), d1 = w1.code === 0 ? JSON.parse(await readFile(f('a.json'), 'utf8')) : null;
        check('fetch-newyear-wind：沒有新的模式檔時沿用上一版的高處風', d1?.wrf?.run === wind.wrf.run && d1.fetchedAt === '2026-12-31T15:00:00.000Z', w1.out.trim());
        const w2 = await tool('2026-12-31T15:31:00Z', 'b.json');
        check('fetch-newyear-wind：23:30 之後不再更新', w2.code === 0 && !existsSync(f('b.json')) && /凍結/.test(w2.out), w2.out.trim());
        const w3 = await node(['tools/fetch-newyear-wind.mjs', '--sites', 'newyear-impact.json', '--out', f('c.json'), '--now', '2026-12-31T10:00:00Z']);
        check('fetch-newyear-wind：沒有授權碼時失敗，不寫檔', w3.code === 1 && !existsSync(f('c.json')), w3.out.trim());

        const hist = (start, upto) => ({ source: 't', start: new Date(start).toISOString(), hours: 24, stations: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [i + 1, { pm25: Array.from({ length: 24 }, (_, h) => start + h * HOUR <= upto ? h : null) }])) });
        const save = async (name, doc, more = []) => { await writeFile(f(name), JSON.stringify(doc)); return node(['tools/save-newyear-obs.mjs', '--sites', 'newyear-impact.json', '--history', f(name), '--out', f(`o-${name}`), ...more]); };
        const s1 = await save('early.json', hist(NY - 21 * HOUR, NY + 2 * HOUR)), s2 = await save('ok.json', hist(NY - 18 * HOUR, NY + 5 * HOUR)), s3 = await save('late.json', hist(NY + HOUR, NY + 24 * HOUR)), s4 = await save('again.json', hist(NY - 18 * HOUR, NY + 5 * HOUR), ['--prev', f('o-ok.json')]);
        const o = existsSync(f('o-ok.json')) ? JSON.parse(await readFile(f('o-ok.json'), 'utf8')) : null;
        check('save-newyear-obs：資料到齊才存，存 20 時到 5 時；太早、太晚、存過都不寫', !existsSync(f('o-early.json')) && !existsSync(f('o-late.json')) && !existsSync(f('o-again.json')) && o?.start === new Date(NY - 4 * HOUR).toISOString() && o.stations[1].pm25.join() === '14,15,16,17,18,19,20,21,22,23', [s1, s2, s3, s4].map(s => s.out.trim()).join(' | '));
    } finally { await rm(tmp, { recursive: true, force: true }); }
    const ci = await readFile(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    check('部署清單包含跨年煙塵的 4 個檔案', ['newyear-impact.js', 'newyear-impact.css', 'newyear-impact.json', 'newyear-wind.json'].every(x => new RegExp(`cp [^\\n]*${x.replace('.', '\\.')}[^\\n]*_site/`).test(ci)));
}

export async function newyearImpactChecks({ openPage, check, noErrors, waitDone, pages, saveScreenshot }) {
    await newyearCoreChecks(check);
    const conf = await readJson('newyear-impact.json'), wind = await readJson('newyear-wind.json');
    const wait = ms => new Promise(r => setTimeout(r, ms)), reqs = [];
    const serve = obs => u => { reqs.push(u.pathname.split('/').pop()); return u.pathname.endsWith('newyear-wind.json') ? json({ ...wind, fetchedAt: '2026-12-31T15:20:00.000Z' }) : obs ? json(obs) : { status: 404, body: '' }; };
    const at = (page, t) => page.evaluate(`(__setNow(${t}), NewYearCard.tick(), NewYearImpact.tick(), document.getElementById('nyi-entry').hidden)`);

    const page = await openPage(pages, { newyear: serve(null) });
    await page.waitFor(waitDone);
    const motion = v => page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: v }] });   // 測試機預設是減少動態
    await motion('no-preference');
    const seen = [];
    for (const d of ['2026-12-29T23:59', '2026-12-30T00:00', '2026-12-31T20:00', '2027-01-07T23:00', '2027-01-08T00:00']) seen.push(!await at(page, Date.parse(`${d}:00+08:00`)));
    check('跨年煙塵：側欄入口只在 12/30 到 1/7 出現，12/31 由跨年卡片上的按鈕代替；沒打開前不下載資料', seen.join() === 'false,true,false,true,false' && reqs.length === 0, JSON.stringify([seen, reqs]));

    await at(page, NY - 2 * HOUR);
    await page.evaluate(`(() => { const b = document.querySelector('#ny-card .ny-more'); b.focus(); b.click(); return true; })()`);
    await page.waitFor(`document.querySelectorAll('#nyi .nyi-list li').length === ${conf.sites.length}`);
    await page.waitFor(`/^00:|^23:/.test(document.querySelector('.nyi-bar output').textContent)`);
    const now = await page.evaluate(`({ text: document.querySelector('.nyi-side').innerText, marks: document.querySelectorAll('#nyi .nyi-site').length, playing: NewYearImpact.state.playing, src: NewYearImpact.state.wind.fetchedAt })`);
    check('跨年煙塵：今年推估列出每場煙火，寫明是推估、不是官方預報、不代表濃度，用發布的預報風', now.marks === conf.sites.length && /不是官方預報/.test(now.text) && /不代表濃度/.test(now.text) && /12\/31 20:27・794 秒/.test(now.text) && now.src === '2026-12-31T15:20:00.000Z' && now.playing, JSON.stringify(now).slice(0, 300));
    check('跨年煙塵：今年推估的畫面不出現 μg/m³', !/μg/.test(now.text));
    const ink = await page.evaluate(`(async () => { document.querySelector('.nyi-play').click(); const r = document.querySelector('.nyi-bar input'), c = document.querySelector('.nyi-smoke'), n = v => { r.value = v; r.dispatchEvent(new Event('input')); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) k++; return k; }; return [n(0), n(60), n(290), document.querySelector('.nyi-bar output').textContent]; })()`);
    check('跨年煙塵：拉時間軸，20:20 沒有煙、21:20 只有淡水、1:10 全台都有', ink[0] === 0 && ink[1] > 100 && ink[2] > ink[1] * 3 && ink[3] === '01:10 推估', JSON.stringify(ink));
    const one = await page.evaluate(`(document.querySelector('[data-site=shuishe]').click(), { on: document.querySelector('.nyi-list li.on').innerText, href: document.querySelector('.nyi-more a').href, zoom: document.querySelectorAll('.nyi-site.on').length, focus: document.activeElement.dataset.site })`);
    check('跨年煙塵：點一場煙火展開風、可能經過的測站和出處；日月潭標方向不確定', /方向不確定/.test(one.on) && /地面預報風：21 時/.test(one.on) && /測站/.test(one.on) && /^https/.test(one.href) && one.zoom === 1 && one.focus === 'shuishe', JSON.stringify(one));

    await motion('reduce');
    const still = await page.evaluate(`(NewYearImpact.hide(), NewYearImpact.focus(null), NewYearImpact.open('now').then(() => new Promise(r => setTimeout(r, 400))).then(() => ({ playing: NewYearImpact.state.playing, t: document.querySelector('.nyi-bar output').textContent })))`);
    check('跨年煙塵：系統設定「減少動態」時不自動播放，停在 1 時', !still.playing && still.t === '01:00 推估', JSON.stringify(still));

    const past = await page.evaluate(`(() => { const tab = t => document.querySelector('[data-tab=' + t + ']').click(), side = () => document.querySelector('.nyi-side').innerText; tab('past'); const a = side(), rows = document.querySelectorAll('.nyi-rows li').length, first = document.querySelector('.nyi-rows li').innerText; document.querySelector('.nyi-years button').click(); const b = side(); tab('how'); const h = side(); tab('obs'); return { a, rows, first, b, h, o: side(), bar: getComputedStyle(document.querySelector('.nyi-bar')).display === 'none' }; })()`);
    check('跨年煙塵：過去跨年兩年可切換，2026 第一名是馬公 10 → 69，2024 是 25 站', /86 站裡有 11 站/.test(past.a) && past.rows === 11 && /馬公/.test(past.first) && /10 → 69/.test(past.first) && /85 站裡有 25 站/.test(past.b) && /不等於就是煙火造成/.test(past.a), past.first);
    check('跨年煙塵：「準不準」照實寫方向推估還沒有證明有用', /還沒有證明有用/.test(past.h) && /66 站中 18 站/.test(past.h) && /沒有資料，所以不寫濃度/.test(past.h));
    check('跨年煙塵：元旦前，對照分頁說明何時會有，不發注定失敗的請求', /元旦凌晨 4 點/.test(past.o) && past.bar && !reqs.includes('newyear-obs.json'), JSON.stringify(reqs));

    for (const [w, h, mobile] of [[1366, 768, false], [375, 812, true], [320, 568, true], [812, 375, true]]) {
        await page.setViewport(w, h, mobile);
        for (const tab of ['now', 'past', 'how']) {
            await page.evaluate(`NewYearImpact.show('${tab}'); true`);
            await wait(350);
            if (tab !== 'past') await page.evaluate(`(() => { const r = document.querySelector('.nyi-bar input'); r.value = 270; r.dispatchEvent(new Event('input')); })()`);
            const v = await page.evaluate(`(() => { const W = innerWidth, H = innerHeight, box = e => e.getBoundingClientRect(), side = document.querySelector('.nyi-side');
                const bad = [...document.querySelectorAll('#nyi header *, .nyi-bar, .nyi-bar *, .nyi-legend')].filter(e => e.offsetParent && (box(e).left < -0.5 || box(e).right > W + 0.5)).map(e => e.className || e.tagName);
                return { bad, overflow: side.scrollWidth - side.clientWidth, doc: document.documentElement.scrollWidth - W, map: Math.round(box(document.getElementById('nyi-map')).height), side: Math.round(box(side).height), bottom: Math.round(box(side).bottom) - H }; })()`);
            check(`跨年煙塵 ${w}×${h} ${tab}：沒有東西超出畫面，地圖和文字都看得到`, v.bad.length === 0 && v.overflow <= 0 && v.doc <= 0 && v.map >= 150 && v.side >= 150 && v.bottom <= 0, JSON.stringify(v));
            if (saveScreenshot) await saveScreenshot(page, `nyi_${w}_${tab}`);
        }
    }
    await page.setViewport(1366, 768);
    const esc = await page.evaluate(`(document.querySelector('#nyi').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), { hidden: document.getElementById('nyi').hidden, body: document.body.classList.contains('nyi-open'), focus: document.activeElement.className })`);
    check('跨年煙塵：Esc 關閉，焦點回到入口', esc.hidden && !esc.body && esc.focus === 'ny-more', JSON.stringify(esc));
    await page.setViewport(320, 568, true);
    await wait(300);
    await at(page, Date.parse('2027-01-02T10:00:00+08:00'));
    const entry = await page.evaluate(`(() => { const r = document.getElementById('nyi-entry').getBoundingClientRect(); return { l: r.left, r: r.right, h: r.height }; })()`);
    check('跨年煙塵：320px 手機上側欄入口完整可見、好按', entry.l >= 0 && entry.r <= 320 && entry.r - entry.l > 200 && entry.h >= 44, JSON.stringify(entry));
    noErrors(page, '跨年煙塵');
    await page.close();

    // ---- 元旦：前鎮升高、其他站不變；資料抓不到預報風時用備用檔 ----
    const obs = { source: 't', start: new Date(NY - 4 * HOUR).toISOString(), hours: 10, stations: Object.fromEntries(Object.keys(conf.past.stations).map(id => [id, { pm25: id === '57' ? [20, 20, 20, 20, 20, 90, 60, 40, 30, 20] : Array(10).fill(15) }])) };
    const p2 = await openPage(pages, { newyear: u => (u.pathname.endsWith('newyear-obs.json') ? json(obs) : json({ schema_version: 9 })), hash: '#fireworks' });
    await p2.waitFor(`document.querySelectorAll('#nyi .nyi-list li').length === ${conf.sites.length}`);
    const back = await p2.evaluate(`({ src: NewYearImpact.state.wind.fetchedAt, modal: document.getElementById('modal').style.display })`);
    check('跨年煙塵：網址加 #fireworks 直接打開；預報風格式不對時改用網站內附的那份', back.src === wind.fetchedAt && back.modal === 'none', JSON.stringify(back));
    await p2.evaluate(`(__setNow(${NY + 6 * HOUR}), NewYearImpact.hide(), NewYearImpact.open(), true)`);
    await p2.waitFor(`/站裡有/.test(document.querySelector('.nyi-side').innerText)`);
    const ob = await p2.evaluate(`({ tab: NewYearImpact.state.tab, text: document.querySelector('.nyi-side').innerText, hash: location.hash })`);
    check('跨年煙塵：元旦早上打開直接看對照，前鎮 20 → 90 列在推估會經過的那一群', ob.tab === 'obs' && /有 1 站在零點後明顯升高/.test(ob.text) && /20 → 90/.test(ob.text) && /推估會經過\s+\d+ 站中 1 站/.test(ob.text) && ob.hash === '', ob.text.slice(0, 200));
    noErrors(p2, '跨年煙塵元旦');
    await p2.close();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    let bad = 0;
    await newyearCoreChecks((name, ok, d = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', name, ok ? '' : d); });
    process.exit(bad ? 1 : 0);
}
