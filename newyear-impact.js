// --- 各地跨年煙火的煙會往哪飄 (v3.20.0) ---
// 三個分頁：今年推估、過去兩次跨年的測站實測、元旦對照。NewYearImpact.open() 開啟，或網址加 #fireworks。
//
// 推估方法：每場煙火放出一群粒子，跟著氣象署的預報風走 3 小時 (和 HYSPLIT 同類的粒子做法，但簡化很多)。
//   高度：粒子平均散在地面到離地 200 公尺之間，風在兩者之間內插。
//   不確定：每顆粒子的風向、風速、預報到的時間都隨機偏一點，另加小尺度亂流；粒子散得越開，表示方向越沒把握。
//   不算：地形、建築、下雨沖刷、煙火數量。所以只看方向和遠近，不寫濃度。
// 算式都是純函式，Node 也能跑 (tests、tools/analysis/newyear_check.mjs)。
var NewYearImpact = (() => {   // 用 var：newyear.js 用 window 上有沒有這個名字決定要不要顯示入口
    // 都是起始值，不是法規或文獻值
    const N = 240;                    // 每場的粒子數
    const HOURS = 3, STEP_MIN = 10;   // 追 3 小時，每 10 分鐘一格
    const DIR_SD = 20;                // 風向誤差 (度)
    const SPD_SD = 0.25;              // 風速誤差 (對數)
    const TIME_SD = 1;                // 預報時間誤差 (小時)：鋒面早到或晚到
    const TURB = 0.5;                 // 亂流 (m/s)
    const PASS_KM = 3;                // 粒子離測站多近算經過
    const PASS_SHARE = 0.1;           // 一成以上的粒子經過，才算「可能經過」
    const SURE = 0.8, UNSURE = 0.6;   // 1 小時後各粒子方向的一致度 (0–1)
    const RISE = 10;                  // μg/m³，測站升高多少才算明顯 (另外還要高過該站平常的 95%)
    const HOUR = 3600 * 1000, RAD = Math.PI / 180;
    const NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

    function rng(seed) {   // mulberry32：同樣的輸入每次結果都一樣
        let a = seed >>> 0;
        const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
    }

    // [風的來向, 風速] → 空氣移動的 [東向, 北向] m/s
    const vec = ([d, s]) => [-s * Math.sin(d * RAD), -s * Math.cos(d * RAD)];

    // 時間序列內插；超出兩端用端點
    function at(times, vals, t) {
        if (t <= times[0]) return vals[0];
        for (let i = 1; i < times.length; i++) {
            if (t > times[i]) continue;
            const k = (t - times[i - 1]) / (times[i] - times[i - 1]);
            return [vals[i - 1][0] * (1 - k) + vals[i][0] * k, vals[i - 1][1] * (1 - k) + vals[i][1] * k];
        }
        return vals[vals.length - 1];
    }

    // 資料檔 → 一個地點的風：{ lo, hi }，各是 { times (ms), vals [[東, 北]] }；沒有高處風時 hi 用地面風的 1.5 倍
    function windOf(doc, id) {
        const lo = { times: doc.town.times.map(Date.parse), vals: doc.town.sites[id].map(vec) };
        const up = doc.wrf?.sites?.[id];
        return { lo, hi: up ? { times: doc.wrf.times.map(Date.parse), vals: up } : { times: lo.times, vals: lo.vals.map(([a, b]) => [a * 1.5, b * 1.5]) }, measured: !!up };
    }

    // 粒子軌跡：tracks[i] = { from: 放出時間 (分鐘), xy: Float32Array [東 km, 北 km, …] }，每 STEP_MIN 一格
    function simulate(site, wind, seed = 7) {
        const r = rng(seed), start = Date.parse(site.start), len = (site.sec ?? 300) / 60, steps = HOURS * 60 / STEP_MIN;
        return Array.from({ length: N }, () => {
            const h = r.u(), a = r.n() * DIR_SD * RAD, f = Math.exp(r.n() * SPD_SD), lag = r.n() * TIME_SD * HOUR, tx = r.n() * TURB, ty = r.n() * TURB, from = r.u() * len;
            const ca = Math.cos(a) * f, sa = Math.sin(a) * f, xy = new Float32Array((steps + 1) * 2);
            let x = 0, y = 0;
            for (let k = 0; k < steps; k++) {
                const t = start + (k + 0.5) * STEP_MIN * 60000 + lag, p = at(wind.lo.times, wind.lo.vals, t), q = at(wind.hi.times, wind.hi.vals, t);
                const u = p[0] * (1 - h) + q[0] * h, v = p[1] * (1 - h) + q[1] * h, dt = Math.max(0, Math.min(STEP_MIN, (k + 1) * STEP_MIN - from)) * 60 / 1000;
                x += (u * ca + v * sa + tx) * dt; y += (v * ca - u * sa + ty) * dt;
                xy[k * 2 + 2] = x; xy[k * 2 + 3] = y;
            }
            return { from, xy };
        });
    }

    const median = a => { const v = [...a].sort((x, y) => x - y), m = v.length >> 1; return v.length === 0 ? null : v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };

    // 1 小時後：往哪個方向、多遠、有多一致
    function summarize(tracks, minutes = 60) {
        const k = minutes / STEP_MIN * 2;
        let x = 0, y = 0;
        const km = tracks.map(({ xy }) => { const d = Math.hypot(xy[k], xy[k + 1]); if (d > 0) { x += xy[k] / d; y += xy[k + 1] / d; } return d; });
        const agree = Math.hypot(x, y) / tracks.length, to = (Math.atan2(x, y) / RAD + 360) % 360;
        return { to, agree, km: median(km), level: agree >= SURE ? 'sure' : agree >= UNSURE ? 'fair' : 'unsure' };
    }
    const dirName = deg => NAMES[Math.round(deg / 45) % 8];
    function describe(s) {
        const km = s.km < 1.5 ? '1 公里左右' : `約 ${Math.round(s.km)} 公里`;
        return s.level === 'unsure' ? `方向不確定，1 小時後離煙火${km}` : `往${dirName(s.to)}，1 小時${km}${s.level === 'fair' ? '，方向較沒把握' : ''}`;
    }

    // 經過某個位置的粒子比例 (3 小時內)
    function passing(site, tracks, p) {
        const px = (p.lng - site.lng) * 111.32 * Math.cos(site.lat * RAD), py = (p.lat - site.lat) * 110.57;
        if (Math.hypot(px, py) > 150) return 0;
        let n = 0;
        for (const { xy } of tracks) {
            for (let k = 2; k < xy.length; k += 2) {   // 每段取最近點，走得快也不會跳過測站
                const ax = xy[k - 2], ay = xy[k - 1], dx = xy[k] - ax, dy = xy[k + 1] - ay, l = dx * dx + dy * dy;
                const c = l > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
                if (Math.hypot(ax + c * dx - px, ay + c * dy - py) <= PASS_KM) { n++; break; }
            }
        }
        return n / tracks.length;
    }

    // 測站跨年前後：前 = 12/31 21、22、23 時與 1/1 0 時的平均 (0 時的數值是零點前那一小時量的)，後 = 1、2、3 時的最高
    function rise(before, after) {
        const ok = a => a.filter(v => typeof v === 'number'), b = ok(before), c = ok(after);
        if (b.length < 2 || c.length < 2) return null;
        const base = b.reduce((s, v) => s + v, 0) / b.length, peak = Math.max(...c);
        return { base, peak, diff: peak - base };
    }

    const core = { N, HOURS, STEP_MIN, PASS_KM, PASS_SHARE, RISE, at, vec, windOf, simulate, summarize, describe, dirName, passing, rise };
    if (typeof document === 'undefined') return core;

    // ---------- 資料 ----------
    const RAW = `https://raw.githubusercontent.com/${nationalRepo()}/newyear-data`;
    const URLS = { conf: 'newyear-impact.json', wind: window.NEWYEAR_WIND_URL || `${RAW}/newyear-wind.json`, windBackup: 'newyear-wind.json', obs: window.NEWYEAR_OBS_URL || `${RAW}/newyear-obs.json` };
    const NEAR_KM = 15;
    const state = { conf: null, wind: null, runs: [], loading: null, obs: null, obsAt: 0, tab: 'now', year: null, focus: null, t: null, playing: false };
    const midnight = () => Date.UTC(state.conf.year - 1, 11, 31, 16);

    function load() {
        state.loading ??= (async () => {
            state.conf = await fetchPage(URLS.conf);
            const good = w => w?.schema_version === 1 && w.year === state.conf.year && state.conf.sites.every(s => w.town.sites[s.id]);
            state.wind = await fetchPage(`${URLS.wind}?t=${Math.floor(Date.now() / 600000)}`).then(w => { if (!good(w)) throw new Error('預報風格式不符'); return w; }).catch(() => fetchPage(URLS.windBackup));
            state.runs = state.conf.sites.map((site, i) => {
                const wind = windOf(state.wind, site.id), tracks = simulate(site, wind, 7 + i);
                return { site, wind, tracks, sum: summarize(tracks) };
            });
            state.year = Math.max(...Object.keys(state.conf.past.years).map(Number));
        })().catch(e => { state.loading = null; throw e; });
        return state.loading;
    }

    // 元旦的實測：先讀存檔，沒有就讀 24 小時趨勢 (元旦晚上以後趨勢檔就不含跨年前了)
    async function loadObs() {
        const now = Date.now();
        if (now < midnight() + 2 * HOUR || state.obs?.done || now < state.obsAt) return;
        state.obsAt = now + 5 * 60 * 1000;
        for (const url of [URLS.obs, `${TREND_URL}?t=${Math.floor(now / 600000)}`]) {
            const doc = await fetchPage(url).catch(() => null), got = doc && readObs(doc);
            if (got) { state.obs = got; return; }
        }
    }
    function readObs(doc) {
        const col = Math.round((midnight() - Date.parse(doc.start)) / HOUR), out = {};
        let last = 0;
        for (const [id, s] of Object.entries(doc.stations)) {
            const v = h => s.pm25?.[col + h] ?? null, r = col >= 1 ? rise([-3, -2, -1, 0].map(v), [1, 2, 3].map(v)) : null;
            if (v(3) !== null) last++;
            if (r) out[id] = { ...r, hrs: [-4, -3, -2, -1, 0, 1, 2, 3, 4].map(v) };
        }
        return Object.keys(out).length < 20 ? null : { stations: out, done: last > 40 };
    }

    // ---------- 小工具 ----------
    const el = (tag, cls = '', text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
    const clock = ms => HM_FMT.format(new Date(ms));
    const day = ms => { const p = twParts(ms); return `${p.month}/${p.day} ${clock(ms)}`; };
    const r0 = v => Math.round(v);
    const stationOf = id => { const [name, county, lat, lng, p95] = state.conf.past.stations[id]; return { id, name, county, lat, lng, p95 }; };
    const notable = (diff, p95) => diff >= RISE && diff > p95;
    const kmTo = (a, b) => Math.hypot((a.lng - b.lng) * 111.32 * Math.cos(a.lat * RAD), (a.lat - b.lat) * 110.57);

    // ---------- 地圖 ----------
    const VIEW = [[21.9, 119.9], [25.4, 122.1]];
    const RAMP = [[40, '#ffd9a0'], [20, '#f2913a'], [RISE, '#b5651d']], CALM = '#6f7f9f';
    let root = null, lmap = null, canvas = null, ctx = null, dots = null, sites = null, raf = 0, before = null;

    function build() {
        root = el('div'); root.id = 'nyi'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-labelledby', 'nyi-title');
        const head = el('header'), title = el('h2', '', '跨年煙火的煙往哪飄'), close = el('button', 'nyi-close', '回到地圖 ×');
        title.id = 'nyi-title'; close.type = 'button'; close.onclick = hide;
        const tabs = el('div', 'nyi-tabs');
        for (const [k, t] of [['now', '今年推估'], ['past', '過去跨年'], ['obs', '元旦對照'], ['how', '準不準']]) {
            const b = el('button', '', t); b.type = 'button'; b.dataset.tab = k; b.onclick = () => show(k); tabs.appendChild(b);
        }
        head.append(title, tabs, close);
        const mapBox = el('div', 'nyi-map'), m = el('div'), bar = el('div', 'nyi-bar'), play = el('button', 'nyi-play'), range = el('input'), when = el('output'), legend = el('div', 'nyi-legend');
        m.id = 'nyi-map'; play.type = 'button'; range.type = 'range'; range.step = 1; range.setAttribute('aria-label', '時間');
        bar.append(play, range, when); mapBox.append(m, legend, bar);
        const side = el('div', 'nyi-side'); side.tabIndex = 0;
        root.append(head, mapBox, side);
        document.body.appendChild(root);
        play.onclick = () => (state.playing ? pause() : start(state.t >= range.max * 60000 + base() ? midnight() - 10 * 60000 : state.t));
        range.oninput = () => { pause(); setTime(base() + range.value * 60000); };
        root.addEventListener('keydown', e => {
            if (e.key === 'Escape') { hide(); return; }
            if (e.key !== 'Tab') return;   // 焦點留在這個畫面裡
            const all = [...root.querySelectorAll('button, input, a[href], select, summary, [tabindex="0"]')].filter(x => x.offsetParent !== null), i = all.indexOf(document.activeElement);
            if (e.shiftKey && i <= 0) { e.preventDefault(); all.at(-1).focus(); } else if (!e.shiftKey && i === all.length - 1) { e.preventDefault(); all[0].focus(); }
        });
    }
    const base = () => midnight() - 220 * 60000;   // 滑桿起點 20:20
    const $ = s => root.querySelector(s);

    function buildMap() {
        lmap = L.map('nyi-map', { zoomControl: false, attributionControl: true, zoomSnap: 0.25 });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 14, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 貢獻者' }).addTo(lmap);
        canvas = el('canvas', 'nyi-smoke');
        lmap.getContainer().appendChild(canvas);
        ctx = canvas.getContext('2d');
        dots = L.layerGroup().addTo(lmap); sites = L.layerGroup().addTo(lmap);
        lmap.on('move resize zoomend viewreset', draw);
        lmap.on('zoomstart', () => { canvas.style.opacity = 0; });
        lmap.on('zoomend', () => { canvas.style.opacity = 1; });
    }

    const fitAll = () => lmap.fitBounds(VIEW, { paddingTopLeft: [8, 8], paddingBottomRight: [8, state.tab === 'now' || state.tab === 'how' ? 76 : 24], animate: false });   // 下方留給時間軸

    function drawSites() {
        sites.clearLayers();
        const past = state.tab === 'past';
        const list = past ? state.conf.past.years[state.year].sites.map(([name, lat, lng]) => ({ name, lat, lng })) : state.runs.map(r => r.site);
        for (const s of list) {
            const on = !past && state.focus === s.id;
            const mk = L.marker([s.lat, s.lng], { keyboard: !past, title: s.name, icon: L.divIcon({ className: `nyi-site${on ? ' on' : ''}${state.tab === 'past' || state.tab === 'obs' ? ' small' : ''}`, iconSize: [26, 26], html: '<svg viewBox="-12 -12 24 24" aria-hidden="true"><path d="M0-9V-3M0 9V3M-9 0H-3M9 0H3M-6-6L-2.4-2.4M6-6L2.4-2.4M-6 6L-2.4 2.4M6 6L2.4 2.4"/></svg>' }) });
            mk.bindTooltip(s.name, { direction: 'top', offset: [0, -8], permanent: on });
            if (!past) mk.on('click', () => focus(s.id));
            mk.addTo(sites);
        }
    }

    // 煙：亮點是粒子位置，越久越淡
    function draw() {
        if (!lmap || root.hidden) return;
        const size = lmap.getSize(), dpr = Math.min(2, window.devicePixelRatio || 1);
        if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) { canvas.width = size.x * dpr; canvas.height = size.y * dpr; canvas.style.width = `${size.x}px`; canvas.style.height = `${size.y}px`; }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size.x, size.y);
        if (state.tab !== 'now' && state.tab !== 'how') return;
        const pr = lmap.getZoom() >= 9 ? 2.6 : 1.7;
        for (const { site, tracks } of state.runs) {
            const min = (state.t - Date.parse(site.start)) / 60000;
            if (min < 0 || min > HOURS * 60 + 20) continue;
            const o = lmap.latLngToContainerPoint([site.lat, site.lng]), e = lmap.latLngToContainerPoint([site.lat, site.lng + 0.1]), n = lmap.latLngToContainerPoint([site.lat + 0.1, site.lng]);
            const sx = (e.x - o.x) / (11.132 * Math.cos(site.lat * RAD)), sy = (o.y - n.y) / 11.057;
            const k = Math.min(HOURS * 60, min) / STEP_MIN, i = Math.min(HOURS * 60 / STEP_MIN - 1, Math.floor(k)), f = k - i;
            const dim = state.focus && state.focus !== site.id ? 0.25 : 1;
            ctx.fillStyle = '#ffdcae';
            ctx.globalAlpha = dim * Math.max(0.1, 0.75 - min / 60 * 0.24);
            ctx.beginPath();
            for (const { from, xy } of tracks) {
                if (from > min) continue;
                const x = o.x + (xy[i * 2] * (1 - f) + xy[i * 2 + 2] * f) * sx, y = o.y - (xy[i * 2 + 1] * (1 - f) + xy[i * 2 + 3] * f) * sy;
                ctx.moveTo(x + pr, y); ctx.arc(x, y, pr, 0, 7);
            }
            ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function setTime(t) {
        state.t = t;
        const range = $('.nyi-bar input');
        range.min = 0; range.max = 400; range.value = r0((t - base()) / 60000);
        $('.nyi-bar output').textContent = `${clock(t)} 推估`;
        range.setAttribute('aria-valuetext', day(t));
        draw();
    }
    function start(t) {
        state.playing = true; $('.nyi-play').textContent = '❚❚'; $('.nyi-play').setAttribute('aria-label', '暫停');
        let prev = performance.now(); setTime(t);
        cancelAnimationFrame(raf);
        const step = now => {
            if (!state.playing || root.hidden) return;
            const next = state.t + Math.min(100, now - prev) * 600; prev = now;   // 1 秒走 10 分鐘
            if (next >= base() + 400 * 60000) { setTime(base() + 400 * 60000); pause(); return; }
            setTime(next); raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
    }
    function pause() { state.playing = false; cancelAnimationFrame(raf); const b = $('.nyi-play'); b.textContent = '▶'; b.setAttribute('aria-label', '播放'); }

    // ---------- 面板 ----------
    function passList(run) {
        return Object.keys(state.conf.past.stations).map(stationOf).map(s => ({ s, share: passing(run.site, run.tracks, s) })).filter(x => x.share >= PASS_SHARE).sort((a, b) => b.share - a.share);
    }
    const windName = ([d, s]) => (s === 0 ? '靜風' : `${NAMES[d / 45]}風 ${s} m/s`);

    function panelNow() {
        const nodes = [el('p', 'nyi-lead', '亮點是煙可能在的位置，散得越開越沒把握。這是推估，不是官方預報，也不代表濃度。')];
        const turn = state.runs.filter(({ site }) => { const w = state.wind.town.sites[site.id]; return angle(w[1][0], w[3][0]) >= 90; });
        if (turn.length >= 3) nodes.push(el('p', 'nyi-warn', `跨年夜風向會轉：${turn.length} 處從 21 時到 3 時轉了 90 度以上。鋒面早到或晚到，煙的方向就會不同。`));
        const list = el('ul', 'nyi-list');
        for (const run of state.runs) {
            const { site, sum } = run, li = el('li', state.focus === site.id ? 'on' : ''), b = el('button');
            b.type = 'button'; b.setAttribute('aria-expanded', String(state.focus === site.id)); b.dataset.site = site.id;
            b.append(el('strong', '', site.name), el('span', 'nyi-time', `${day(Date.parse(site.start))}${site.sec ? `・${site.sec} 秒` : '・長度未公布'}`), el('span', `nyi-dir ${sum.level}`, describe(sum)));
            b.onclick = () => focus(state.focus === site.id ? null : site.id);
            li.appendChild(b);
            if (state.focus === site.id) {
                const more = el('div', 'nyi-more'), pass = passList(run), w = state.wind.town.sites[site.id];
                more.append(el('p', '', `地面預報風：21 時${windName(w[1])}、0 時${windName(w[2])}、3 時${windName(w[3])}`),
                    el('p', '', pass.length ? `3 小時內可能經過的測站：${pass.slice(0, 8).map(x => x.s.name).join('、')}${pass.length > 8 ? ` 等 ${pass.length} 站` : ''}` : '3 小時內沒有測站在可能經過的範圍'));
                if (site.note) more.append(el('p', '', site.note));
                const src = el('p', '', '時間地點：'), a = el('a', '', site.src);
                a.href = site.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; src.appendChild(a); more.appendChild(src);
                li.appendChild(more);
            }
            list.appendChild(li);
        }
        nodes.push(list, el('p', 'nyi-foot', `預報風：${state.wind.source}，${day(Date.parse(state.wind.fetchedAt))} 抓取。23:30 之後不再更新，元旦用同一份和實測對照。只列查得到公告或報導的煙火；活動可能因天候取消，以主辦單位為準。`));
        return nodes;
    }
    const angle = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

    // 小圖：橘線是跨年夜，灰線是前後 14 天同時段的中位數
    function spark(hrs, usual) {
        const W = 132, H = 40, top = Math.max(20, ...hrs.filter(v => v !== null), ...(usual ?? []).filter(v => v !== null)), x = i => 3 + i * (W - 6) / 8, y = v => H - 4 - v / top * (H - 8);
        const s = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, 'aria-hidden': 'true' });
        const line = (a, c, w) => { let d = '', pen = false; a.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); s.appendChild(svgEl('path', { d, fill: 'none', stroke: c, 'stroke-width': w, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); };
        s.appendChild(svgEl('line', { x1: x(4), x2: x(4), y1: 2, y2: H - 2, stroke: '#5b6b8c', 'stroke-dasharray': '2 3' }));
        if (usual) line(usual, '#8d9bb8', 1.5);
        line(hrs, '#f2913a', 2);
        return s;
    }

    function stationRows(rows) {
        const list = el('ul', 'nyi-list nyi-rows');
        for (const r of rows) {
            const li = el('li'), b = el('button'), txt = el('span', 'nyi-st');
            b.type = 'button'; txt.append(el('strong', '', `${r.s.county} ${r.s.name}`), el('span', 'nyi-val', `${r0(r.base)} → ${r0(r.peak)}`), el('span', 'nyi-time', `+${r0(r.diff)} μg/m³`));
            b.append(txt, spark(r.hrs, r.usual)); b.onclick = () => lmap.setView([r.s.lat, r.s.lng], 11, { animate: false });
            li.appendChild(b); list.appendChild(li);
        }
        return list;
    }
    function paintStations(rows) {
        dots.clearLayers();
        for (const r of [...rows].sort((a, b) => a.diff - b.diff)) {
            const hot = notable(r.diff, r.s.p95), color = hot ? RAMP.find(([v]) => r.diff >= v)[1] : CALM;
            L.circleMarker([r.s.lat, r.s.lng], { radius: hot ? 9 : 4.5, color: hot ? '#fff' : '#26324d', weight: hot ? 1.5 : 1, fillColor: color, fillOpacity: hot ? 0.95 : 0.8 })
                .bindTooltip(`${r.s.name}：${r0(r.base)} → ${r0(r.peak)} μg/m³`, { direction: 'top' }).addTo(dots);
        }
    }
    const pastRows = year => Object.entries(state.conf.past.years[year].stations).map(([id, x]) => ({ s: { ...stationOf(id), p95: x.p95 }, hrs: x.hrs, usual: x.usual, ...rise(x.hrs.slice(1, 5), x.hrs.slice(5, 8)) })).filter(r => typeof r.diff === 'number');

    function panelPast() {
        const y = state.conf.past.years[state.year], rows = pastRows(state.year), hot = rows.filter(r => notable(r.diff, r.s.p95)).sort((a, b) => b.diff - a.diff);
        const near = r => y.sites.some(([, lat, lng]) => kmTo(r.s, { lat, lng }) <= NEAR_KM), c = (list, f) => list.filter(f).length;
        const pick = el('div', 'nyi-years');
        for (const k of Object.keys(state.conf.past.years)) { const b = el('button', '', `${k} 元旦`); b.type = 'button'; b.setAttribute('aria-pressed', String(+k === state.year)); b.onclick = () => { state.year = +k; render(); }; pick.appendChild(b); }
        return [pick, el('p', 'nyi-lead', `${rows.length} 站裡有 ${hot.length} 站在零點後明顯升高，平常的夜裡大約只有 ${y.usual_count} 站。`),
            el('p', '', `離煙火 ${NEAR_KM} 公里內：${c(rows, near)} 站中 ${c(hot, near)} 站。更遠的：${c(rows, r => !near(r))} 站中 ${c(hot, r => !near(r))} 站。`),
            el('p', 'nyi-key', '橘線是跨年夜 20 時到 4 時的 PM2.5，灰線是前後 14 天同時段的中位數，虛線是零點。數字是跨年前平均 → 1 到 3 時最高。'),
            stationRows(hot),
            el('p', 'nyi-foot', `明顯升高：升高 ${RISE} μg/m³ 以上，而且超過該站前後 14 天同時段升幅的 95%。時間吻合不等於就是煙火造成，民眾自己放的煙火、車流、風變弱都有影響。2025 元旦 1 到 3 時環境部的 PM2.5 幾乎都缺，不能比。資料：環境部 aqx_p_488。`)];
    }

    function panelObs() {
        const t0 = midnight(), now = Date.now();
        if (!state.obs) {
            return [el('p', 'nyi-lead', now < t0 + 2 * HOUR ? '元旦凌晨 4 點左右，測站資料到齊後，這裡會自動出現對照結果。' : '測站資料還沒到齊，或暫時抓不到，稍後會再試。'),
                el('p', '', '會比三群測站：推估會經過的、離煙火近但推估不會經過的、離得遠的，看各有幾站在零點後明顯升高。')];
        }
        const rows = Object.entries(state.obs.stations).filter(([id]) => state.conf.past.stations[id]).map(([id, x]) => ({ s: stationOf(id), ...x }));
        const g = groups(rows), hot = rows.filter(r => notable(r.diff, r.s.p95)).sort((a, b) => b.diff - a.diff);
        return [el('p', 'nyi-lead', `${rows.length} 站裡有 ${hot.length} 站在零點後明顯升高。${state.obs.done ? '' : '3 時的資料還沒到齊，數字會再變。'}`), groupTable(g), stationRows(hot),
            el('p', 'nyi-foot', '推估用的是零點前就定案的預報風。時間吻合不等於就是煙火造成。')];
    }
    // 三群：推估會經過、近但不經過、遠
    function groups(rows) {
        const mid = state.runs.filter(r => Date.parse(r.site.start) > midnight() - HOUR), g = { pass: [0, 0], near: [0, 0], far: [0, 0] };
        for (const r of rows) {
            const k = mid.some(m => passing(m.site, m.tracks, r.s) >= PASS_SHARE) ? 'pass' : mid.some(m => kmTo(r.s, m.site) <= NEAR_KM) ? 'near' : 'far';
            g[k][1]++; if (notable(r.diff, r.s.p95)) g[k][0]++;
        }
        return g;
    }
    function groupTable(g) {
        const t = el('table', 'nyi-table'), tr = (a, tag) => { const r = el('tr'); a.forEach(x => r.appendChild(el(tag, '', x))); return r; };
        t.append(tr(['測站', '明顯升高'], 'th'), ...[['pass', '推估會經過'], ['near', `${NEAR_KM} 公里內，推估不經過`], ['far', '更遠']].map(([k, n]) => tr([n, `${g[k][1]} 站中 ${g[k][0]} 站${g[k][1] ? `（${r0(g[k][0] / g[k][1] * 100)}%）` : ''}`], 'td')));
        return t;
    }

    function panelHow() {
        const c = state.conf.past.check;
        const ul = items => { const u = el('ul', 'nyi-plain'); items.forEach(t => u.appendChild(el('li', '', t))); return u; };
        return [el('p', 'nyi-lead', '離煙火近的測站比較常升高，但方向推估還沒有證明有用。'),
            el('p', '', '用同一套算法回頭算 2024 和 2026 兩次元旦（風用當時測站的實測），結果是：'), groupTable(c),
            el('p', '', '推估會經過的測站，沒有比附近其他測站更常升高。只有兩次跨年，民眾也會在各處自己放煙火，所以還不能下定論。今年元旦會再對一次。'),
            el('h3', '', '怎麼算'),
            ul([`每場煙火放 ${N} 顆粒子，跟著預報風走 ${HOURS} 小時。`, '粒子平均散在地面到離地 200 公尺之間。', `每顆的風向（約 ±${DIR_SD} 度）、風速、鋒面時間（約 ±${TIME_SD} 小時）都隨機偏一點，用來表示預報的誤差。`, '地面風用氣象署鄉鎮預報，每 3 小時一筆、只有 8 個方位；高處風用氣象署 WRF 3 公里模式，每 6 小時一筆。']),
            el('h3', '', '沒有算的'),
            ul(['煙火用了多少藥量：沒有資料，所以不寫濃度，也不比較哪一場比較嚴重。', '地形、建築和下雨。山區和都市街道的方向可能差很多。', '民眾自己放的煙火和鞭炮。'])];
    }

    const LEGEND = {
        now: [['#ffdcae', '煙可能的位置（推估）']], how: [['#ffdcae', '煙可能的位置（推估）']],
        past: [['#ffd9a0', '升高 40 以上'], ['#f2913a', '20 到 40'], ['#b5651d', '10 到 20'], [CALM, '沒有明顯升高']]
    };
    function render() {
        root.dataset.tab = state.tab;
        root.querySelectorAll('.nyi-tabs button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab)));
        $('.nyi-side').replaceChildren(...{ now: panelNow, past: panelPast, obs: panelObs, how: panelHow }[state.tab]());
        const smoke = state.tab === 'now' || state.tab === 'how';
        $('.nyi-bar').hidden = !smoke;
        $('.nyi-legend').replaceChildren(...LEGEND[state.tab === 'obs' ? 'past' : state.tab].map(([c, t]) => { const d = el('div'), i = el('i'); i.style.background = c; d.append(i, t); return d; }), Object.assign(el('div'), { innerHTML: '<b>✳</b>煙火地點' }));
        dots.clearLayers();
        if (state.tab === 'past') paintStations(pastRows(state.year));
        if (state.tab === 'obs' && state.obs) paintStations(Object.entries(state.obs.stations).filter(([id]) => state.conf.past.stations[id]).map(([id, x]) => ({ s: stationOf(id), ...x })));
        drawSites(); draw();
    }

    function show(tab) {
        state.tab = tab;
        if (tab !== 'now') { pause(); state.focus = null; }
        render(); fitAll();
        $('.nyi-side').scrollTop = 0;
        if (tab === 'obs') loadObs().then(() => { if (state.tab === 'obs' && state.obs) render(); });
    }

    function focus(id) {
        state.focus = id;
        const run = state.runs.find(r => r.site.id === id);
        render();
        if (!run) { fitAll(); return; }
        const s = run.site, k = 60 / STEP_MIN * 2, pts = run.tracks.map(({ xy }) => [s.lat + xy[k + 1] / 110.57, s.lng + xy[k] / (111.32 * Math.cos(s.lat * RAD))]);
        lmap.fitBounds(L.latLngBounds([[s.lat, s.lng], ...pts]), { paddingTopLeft: [30, 40], paddingBottomRight: [30, 90], maxZoom: 12, animate: false });
        pause(); setTime(Date.parse(s.start) + HOUR);
        $(`button[data-site="${id}"]`)?.focus({ preventScroll: true });
        $(`button[data-site="${id}"]`)?.scrollIntoView({ block: 'nearest' });
    }

    async function open(tab = null) {
        if (!root) build();
        before = document.activeElement;
        root.hidden = false; document.body.classList.add('nyi-open');
        $('.nyi-close').focus();
        if (typeof pauseAutoPlay === 'function') pauseAutoPlay();
        try { if (!state.conf) $('.nyi-side').replaceChildren(el('p', 'nyi-lead', '載入中…')); await load(); }
        catch (e) { console.warn('跨年煙塵資料載入失敗', e); $('.nyi-side').replaceChildren(el('p', 'nyi-lead', '資料暫時抓不到，請關掉再開一次。')); return; }
        if (!lmap) buildMap(); else lmap.invalidateSize();
        fitAll();
        const done = Date.now() >= midnight() + 4 * HOUR;
        state.focus = null;
        setTime(midnight() + HOUR);
        show(tab ?? (done ? 'obs' : 'now'));
        if (state.tab === 'now' && !matchMedia('(prefers-reduced-motion: reduce)').matches) start(midnight() - 10 * 60000); else pause();
    }
    function hide() {
        if (!root || root.hidden) return;
        pause(); root.hidden = true; document.body.classList.remove('nyi-open');
        if (location.hash === '#fireworks') history.replaceState(null, '', location.pathname + location.search);
        (before && before !== document.body ? before : document.querySelector('#nyi-entry:not([hidden]), #ny-card:not([hidden]) .ny-more'))?.focus();
    }

    // 入口：12/30 到 1/7 出現在側欄；跨年卡片上已有同樣的按鈕時不重複
    function tick(now = Date.now()) {
        const b = document.getElementById('nyi-entry');
        if (!b) return;
        const { month, day: d } = twParts(now), season = (month === 12 && d >= 30) || (month === 1 && d <= 7);
        b.hidden = !season || !!document.querySelector('#ny-card:not([hidden]) .ny-more');
    }
    window.addEventListener('load', () => {
        const b = document.getElementById('nyi-entry');
        if (b) b.onclick = () => open();
        tick(); setInterval(tick, 60 * 1000);
        if (location.hash === '#fireworks') { closeStartModal(); open(); }
    });
    window.addEventListener('hashchange', () => { if (location.hash === '#fireworks') { closeStartModal(); open(); } });

    return { ...core, open, hide, show, focus, tick, readObs, state };
})();
if (typeof module === 'object') module.exports = NewYearImpact;   // 給 Node 測試與分析用
