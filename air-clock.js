// --- 空氣時鐘 ---
// 這一站在這個季節，一天裡哪幾個小時空氣通常較差。數字由 tools/build-air-clock.mjs 先算好 (air-clock/<站號>.json)，這裡只負責畫。
// 是過去幾年的統計，不是預報；也不說「可以」或「不可以」做什麼。
// 季節名稱與月份分法沿用 rose.js。
const AirClock = (() => {
    const DATA_URL = window.AIR_CLOCK_URL || 'air-clock';
    const NOTICE = '過去的統計，不是今天的預報';
    const ORDER = ['spring', 'summer', 'autumn', 'winter'];
    // 只決定用詞，不是健康門檻：最高和最低的時段差不到 GAP 個百分點就說「差別不大」；每個時段都低於 RARE% 就說「很少偏高」
    const GAP = 10, RARE = 5;
    const MIN_YEARS = 3;                // 少於三年看不出各年是否一致，不下結論 (工具也不會標)
    const O3_NOTE = 20;                 // 較差的時段有這麼多比例是臭氧平均造成的，就要說明

    const sum = a => a.reduce((x, y) => x + y, 0);
    const pick = (s, v) => s.lean.flatMap((x, h) => (x === v ? [h] : []));
    const pct = x => (x === null ? '－' : x > 0 && x < 1 ? '不到 1%' : `${Math.round(x)}%`);
    // 多個小時合併的比例，依筆數加權
    const pooled = (s, hs) => sum(hs.map(h => s.share[h] * s.count[h])) / sum(hs.map(h => s.count[h]));

    // [22,23,0,1] → 「22 時到隔天 1 時」；[1,2,3,9] → 「1–3 時、9 時」
    function ranges(hs) {
        const has = new Set(hs);
        if (has.size === 24) return '整天';
        return hs.filter(h => !has.has((h + 23) % 24)).map(a => {
            let b = a;
            while (has.has((b + 1) % 24)) b = (b + 1) % 24;
            return a === b ? `${a} 時` : b < a ? `${a} 時到隔天 ${b} 時` : `${a}–${b} 時`;
        }).join('、');
    }

    // 一季的白話結論
    function verdict(doc, key) {
        const s = doc.seasons[key], who = `${Rose.SEASONS[key]}天的${doc.name}`, worse = pick(s, 1), better = pick(s, -1);
        const known = s.share.filter(x => x !== null), gap = Math.max(...known) - Math.min(...known), years = `過去 ${s.years.length} 年的${Rose.SEASONS[key]}天`;
        const part = (hs, t) => (hs.length ? [`${ranges(hs)}${t}`] : []), stat = hs => `${ranges(hs)}佔 ${pct(pooled(s, hs))}`;
        if (!known.length) return { level: 'none', head: `${who}，沒有資料`, sub: '這一季還沒有資料。', words: ['較差', '較好'] };
        if (s.years.length < MIN_YEARS) return { level: 'short', head: `${who}，資料還不夠下結論`, sub: `${doc.site_since ? `測站搬過家，只用現在位置的資料。` : ''}這一季只有 ${s.years.length} 年，滿 ${MIN_YEARS} 年才判斷哪個時段較差或較好。`, words: ['較差', '較好'] };
        if (Math.max(...known) < RARE) return { level: 'rare', head: `${who}，整天都很少偏高`, sub: `${years}，每個時段 AQI 超過 100 的時間最多只有 ${pct(Math.max(...known))}。`, words: ['較差', '較好'] };
        if (!worse.length && !better.length) return { level: 'flat', head: `${who}，各時段差不多`, sub: `${years}，AQI 超過 100 的時間平均佔 ${pct(s.mean)}。`, words: ['較差', '較好'] };
        const small = gap < GAP, words = small ? ['稍差', '稍好'] : ['較差', '較好'];
        const facts = [...[worse, better].filter(hs => hs.length).map(stat), ...(worse.length && better.length ? [] : [`整天平均 ${pct(s.mean)}`])].join('，');
        return {
            level: small ? 'small' : 'clear', words,
            head: `${who}，${[...part(worse, `通常${words[0]}`), ...part(better, `通常${words[1]}`)].join('，')}`,
            sub: `${small ? '各時段差別不大。' : ''}${years}，AQI 超過 100 的時間：${facts}。`
        };
    }

    const el = (tag, attrs = {}, text) => {
        const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
        if (text !== undefined) e.textContent = text;
        return e;
    };
    const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

    // 24 小時一圈，中午在上、半夜在下，順時針：左邊是早上、右邊是傍晚，和太陽的位置相同
    const R0 = 74, R1 = 134;
    const at = (hour, r) => { const a = ((hour - 12) * 15 - 90) * Math.PI / 180; return [r * Math.cos(a), r * Math.sin(a)]; };
    const xy = (hour, r) => at(hour, r).map(v => v.toFixed(2)).join(' ');
    const ring = (a, b, r0, r1) => { const big = b - a > 12 ? 1 : 0; return `M${xy(a, r0)}L${xy(a, r1)}A${r1} ${r1} 0 ${big} 1 ${xy(b, r1)}L${xy(b, r0)}A${r0} ${r0} 0 ${big} 0 ${xy(a, r0)}Z`; };
    const KIND = { 1: 'worse', '-1': 'better', 0: 'even' };

    function dial(doc, key, state) {
        const s = doc.seasons[key], { words, level } = verdict(doc, key);
        const top = Math.max(50, Math.ceil(Math.max(...ORDER.flatMap(k => doc.seasons[k].share.map(x => x ?? 0))) / 10) * 10);   // 四季同一把尺，才能互相比
        const r = v => R0 + v / top * (R1 - R0);
        const root = el('svg', { viewBox: '-178 -170 356 340', class: 'ac-dial', role: 'slider', tabindex: 0, 'aria-label': '選擇時間', 'aria-valuemin': 0, 'aria-valuemax': 23 });
        root.append(el('path', { d: ring(6, 18, R0, R1), class: 'ac-day' }), el('path', { d: ring(18, 30, R0, R1), class: 'ac-night' }));
        for (const v of [25, 50]) root.append(el('circle', { r: r(v), class: 'ac-grid' }));
        for (let h = 0; h < 24; h++) {
            const v = s.share[h], kind = KIND[s.lean[h]];
            if (v !== null) root.append(el('path', { d: ring(h - 0.44, h + 0.44, R0, Math.max(R0 + 2, r(v))), class: `ac-bar ac-${kind}`, 'data-hour': h }));
            if (s.lean[h] !== 0) {   // 不只靠顏色：較差朝上、較好朝下的三角形
                const [x, y] = at(h, R0 - 8), k = s.lean[h];
                root.append(el('path', { d: `M${(x - 4.5).toFixed(1)} ${(y + 3.5 * k).toFixed(1)}h9l-4.5 ${-7 * k}z`, class: `ac-mark ac-${kind}` }));
            }
        }
        // 刻度數字畫在長條上面，加白邊才看得清楚
        for (const v of [25, 50]) root.append(el('text', { x: 0, y: (r(v) + 3).toFixed(1), class: 'ac-scale' }, `${v}%`));
        for (const [h, a, b] of [[12, '中午 12'], [18, '傍晚', '18'], [0, '半夜 0'], [6, '早上', '6']]) {
            const [x, y] = at(h, h % 12 ? 156 : 153);
            root.append(el('text', { x: x.toFixed(1), y: (y + (b ? -4 : 6)).toFixed(1), class: 'ac-big' }, a));
            if (b) root.append(el('text', { x: x.toFixed(1), y: (y + 16).toFixed(1), class: 'ac-big' }, b));
        }
        for (const h of [3, 9, 15, 21]) { const [x, y] = at(h, 148); root.append(el('text', { x: x.toFixed(1), y: (y + 4).toFixed(1), class: 'ac-small' }, h)); }
        const nowMark = el('path', { d: `M${xy(state.now, R1 + 1)}L${xy(state.now - 0.32, R1 + 11)}L${xy(state.now + 0.32, R1 + 11)}Z`, class: 'ac-now' });
        nowMark.append(el('title', {}, '現在'));
        const chosen = el('path', { class: 'ac-chosen' });
        const mid = [['ac-mid-hour', -30], ['ac-mid-pct', 4], ['ac-mid-text', 22], ['ac-mid-kind', 42]].map(([cls, y]) => el('text', { x: 0, y, class: cls }));
        root.append(nowMark, chosen, ...mid);

        const show = h => {
            const k = s.lean[h], label = k ? `${k > 0 ? '▲' : '▼'} 通常${words[k > 0 ? 0 : 1]}` : level === 'short' ? `資料不足 ${MIN_YEARS} 年` : '差別不明顯';
            chosen.setAttribute('d', ring(h - 0.5, h + 0.5, R0, R1));
            [`${h === state.now ? '現在 ' : ''}${h} 時`, pct(s.share[h]), '過去 AQI 超過 100', label].forEach((t, i) => { mid[i].textContent = t; });
            root.setAttribute('aria-valuenow', h);
            root.setAttribute('aria-valuetext', `${h} 時，過去有 ${pct(s.share[h])} 的時間 AQI 超過 100，${label.replace(/^\S /, '')}`);
        };
        const choose = h => { state.hour = (h + 24) % 24; show(state.hour); };
        const point = e => {
            const b = root.getBoundingClientRect(), x = e.clientX - b.left - b.width / 2, y = e.clientY - b.top - b.height / 2;
            if (Math.hypot(x, y) < b.width * 0.1) return;   // 太靠近圓心時分不出是幾點
            choose(Math.round(Math.atan2(x, -y) * 12 / Math.PI + 12) % 24);
        };
        root.addEventListener('click', point);   // 用 click：手機上從時鐘往下捲時不會誤選
        root.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && e.buttons) point(e); });
        root.addEventListener('keydown', e => {
            const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
            if (step) { e.preventDefault(); choose(state.hour + step); }
        });
        show(state.hour);
        return root;
    }

    const yearName = (y, key) => (key === 'winter' ? `${y - 1}–${String(y).slice(2)}` : String(y));
    function table(doc, key) {
        const s = doc.seasons[key], t = node('table', 'ac-table'), row = (cells, tag) => { const tr = node('tr'); cells.forEach((c, i) => { const e = node(i ? tag : 'th', '', c); tr.append(e); }); return tr; };
        const head = node('thead'), body = node('tbody');
        head.append(row(['時', '合計', ...s.years.map(y => yearName(y.year, key)), ''], 'th'));
        for (let h = 0; h < 24; h++) body.append(row([h, pct(s.share[h]), ...s.years.map(y => pct(y.share[h])), { 1: '▲', '-1': '▼', 0: '' }[s.lean[h]]], 'td'));
        t.append(node('caption', '', 'AQI 超過 100 的時間比例'), head, body);
        return t;
    }

    function notes(doc, key) {
        const s = doc.seasons[key], hi = s.pm25.indexOf(Math.max(...s.pm25)), lo = s.pm25.indexOf(Math.min(...s.pm25)), ul = node('ul');
        for (const t of [
            '「13 時」是環境部 13 時發布的 AQI。其中 PM2.5 用前 4 小時和前 12 小時的平均，臭氧用前 8 小時的平均，所以它說的是前幾個小時的空氣，會比當下慢。',
            `每小時實測的 PM2.5，${Rose.SEASONS[key]}天平均在 ${hi} 時最高（${Math.round(s.pm25[hi])} μg/m³）、${lo} 時最低（${Math.round(s.pm25[lo])} μg/m³）。`,
            `▲▼ 要 ${MIN_YEARS} 年都在同一邊，而且差距不像是碰巧，才會標；其他時段寫「差別不明顯」。`,
            '環境部的 AQI 分界從 2025 年起變嚴，更早的資料已換算成現在的分界。',
            `來源：${doc.source}，${s.n.toLocaleString('en-US')} 小時、${s.days} 天。`
        ]) ul.append(node('li', '', t));
        return ul;
    }

    // 每個子句自成一塊，手機上只在逗號後換行，不會把「通常」拆成兩行
    function headline(text) {
        const h = node('h3', 'ac-head');
        h.append(...text.split(/(?<=，)/).map(t => node('span', '', t)));
        return h;
    }

    // 畫進任何容器：網站的對話框和預覽頁共用
    function mount(box, doc, { now = Date.now(), season = Rose.seasonOf(now) } = {}) {
        const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now));
        const state = { now: hour, hour, key: season };
        const tabs = node('div', 'ac-seasons'), body = node('div', 'ac-body');
        tabs.setAttribute('role', 'group');
        tabs.setAttribute('aria-label', '季節');
        const open = new Set();   // 換季時，展開的說明維持展開
        const fold = (title, content) => { const d = node('details'); d.open = open.has(title); d.addEventListener('toggle', () => (d.open ? open.add(title) : open.delete(title))); d.append(node('summary', '', title), content); return d; };
        const render = () => {
            const s = doc.seasons[state.key], v = verdict(doc, state.key), ym = d => d.slice(0, 7).replace('-', '/');
            for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.season === state.key));
            const legend = node('div', 'ac-legend');
            for (const [kind, t] of v.level === 'short' ? [['even', `資料不足 ${MIN_YEARS} 年，不分較差較好`]] : [['worse', `▲ 通常${v.words[0]}`], ['better', `▼ 通常${v.words[1]}`], ['even', '差別不明顯']]) { const i = node('span', `ac-key ac-${kind}`, t); legend.append(i); }
            const notice = node('p', 'ac-notice');
            notice.append(node('strong', '', NOTICE), node('span', '', `資料 ${ym(doc.period_start)}–${ym(doc.period_end)}，這一季共 ${s.n.toLocaleString('en-US')} 小時`));
            body.replaceChildren(
                headline(v.head), node('p', 'ac-sub', v.sub),
                ...(s.o3_share >= O3_NOTE ? [node('p', 'ac-sub ac-o3', `${ranges(pick(s, 1))}偏高時，有 ${s.o3_share}% 主要是臭氧。它用前 8 小時平均，留著下午的高值，不代表當下的臭氧還很高。`)] : []),
                dial(doc, state.key, state), legend, node('p', 'ac-tip', '長條越長，過去越常偏高。點一下可看每個小時。'), notice,
                node('p', 'ac-def', 'AQI 超過 100 是環境部的「對敏感族群不健康」以上。「好」與「差」是和同一季的其他時段比，不代表空氣一定好，出門前請看即時 AQI。'),
                fold('怎麼看、怎麼算', notes(doc, state.key)), fold('每小時的數字', table(doc, state.key)));
        };
        for (const k of ORDER) { const b = node('button', '', `${Rose.SEASONS[k]}天`); b.type = 'button'; b.dataset.season = k; b.onclick = () => { state.key = k; render(); }; tabs.append(b); }
        box.replaceChildren(tabs, body);
        render();
    }

    const files = new Map();
    function load(id) {
        if (!files.has(id)) files.set(id, fetch(`${DATA_URL}/${id}.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(d => { if (d?.schema_version !== 1) throw new Error('空氣時鐘資料格式不符'); return d; }).catch(e => { files.delete(id); throw e; }));
        return files.get(id);
    }

    let dialog = null;
    // 換上標題列與內容；已經開著就只換內容。near：標題列要不要放「離我最近」
    function frame(name, near) {
        if (!dialog) {
            // 跨年倒數與煙火秀會蓋滿畫面，對話框疊在最上層會擋住它
            new MutationObserver(() => { if (document.getElementById('modal').classList.contains('new-year')) dialog.close(); }).observe(document.getElementById('modal'), { attributeFilter: ['class'] });
            dialog = node('dialog', 'ac-dialog');
            dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // 點外面關閉
            document.body.append(dialog);
        }
        const close = node('button', 'ac-close', '×'), bar = node('div', 'ac-top'), box = node('div', 'ac-box', '載入中…'), title = node('h2');
        title.tabIndex = -1;
        title.autofocus = true;   // 開啟時焦點放標題，讀螢幕軟體先念名稱，也不會一打開就框住關閉鈕
        close.type = 'button';
        close.setAttribute('aria-label', '關閉空氣時鐘');
        close.onclick = () => dialog.close();
        bar.append(title, close);
        if (near) { const b = node('button', 'ac-near-btn', '📍 離我最近'); b.type = 'button'; b.onclick = openNearest; close.before(b); }
        dialog.replaceChildren(bar, box);
        rename(name);
        if (dialog.open) title.focus(); else dialog.showModal();
        dialog.scrollTop = 0;
        return box;
    }
    function rename(name) { dialog.querySelector('h2').textContent = `${name}空氣時鐘`; dialog.setAttribute('aria-label', `${name}空氣時鐘`); }
    const FAILED = '空氣時鐘暫時無法取得，請稍後再試';

    function open(id, name) {
        const box = frame(name, true);
        return load(id).then(doc => mount(box, doc), () => { box.textContent = FAILED; });
    }

    // --- 離你最近的測站 ---
    // 位置只在瀏覽器裡用來算距離，不送出、不儲存；也不動地圖。
    const CHOICES = 3, FAR_KM = 10, NONE_KM = 50;   // 超過 FAR_KM 要提醒；超過 NONE_KM 就不拿那一站代表你的位置
    const kmText = km => (km < 1 ? '不到 1 公里' : km < 100 ? `${km.toFixed(1)} 公里` : `${Math.round(km)} 公里`);
    function nearest(lat, lng, list = index.list) {
        const rad = Math.PI / 180, km = s => { const a = Math.sin((s.lat - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(s.lat * rad) * Math.sin((s.lng - lng) * rad / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
        return list.map(s => ({ ...s, km: km(s) })).sort((x, y) => x.km - y.km);
    }

    // 和地圖的定位鈕用同一組設定 (scripts.js 的 LOCATE)：先省電，逾時或拿不到再用高精度試一次；被拒絕或一直沒回應就停
    async function position(onRetry) {
        if (!navigator.geolocation) throw { code: 2 };
        for (const [i, { giveUpMs, ...options }] of LOCATE.attempts.entries()) {
            try {
                return await new Promise((ok, no) => {
                    const timer = setTimeout(() => no({ code: 0 }), giveUpMs);
                    navigator.geolocation.getCurrentPosition(p => { clearTimeout(timer); ok(p.coords); }, e => { clearTimeout(timer); no(e); }, options);
                });
            } catch (e) {
                if (e.code === 0 || e.code === 1 || i === LOCATE.attempts.length - 1) throw e;
                onRetry(Math.round(LOCATE.attempts[i + 1].timeout / 1000));
            }
        }
    }

    const LOCATE_FAILED = {
        1: '沒有取得定位權限。請在手機設定允許瀏覽器取得位置，再按「再試一次」。',
        0: '瀏覽器一直沒有回應。如果畫面上有詢問位置的視窗，請先按允許，再按「再試一次」。',
        2: '找不到你的位置。請確認手機的定位功能已開啟，到窗邊或戶外再按「再試一次」。'
    };
    const OTHER_WAY = '也可以在地圖上點國家測站，再按「空氣時鐘」。';

    async function openNearest() {
        const box = frame('離你最近的', false), say = t => { const p = node('p', 'ac-status', t); p.setAttribute('role', 'status'); box.replaceChildren(p); };
        const gone = () => !dialog.open || !box.isConnected;   // 等待時關掉或改看別站：晚到的位置不處理
        const retry = t => { say(t); const b = node('button', 'ac-retry', '再試一次'); b.type = 'button'; b.onclick = openNearest; box.append(b); };
        say('🛰️ 正在取得你的位置，如果跳出詢問視窗請按允許…');
        const list = loadIndex();
        let at;
        try { at = await position(sec => { if (!gone()) say(`🛰️ 還在找你的位置，改用高精度再試一次，最多再等 ${sec} 秒…`); }); }
        catch (e) { if (!gone()) retry(`${LOCATE_FAILED[e.code] ?? LOCATE_FAILED[2]}${OTHER_WAY}`); return; }
        await list;
        if (gone()) return;
        if (!index.list) { retry(`${FAILED}。`); return; }
        showNear(box, at.latitude, at.longitude, at.accuracy);
    }

    // 最近的測站直接打開，另外兩站可以切換：最近的那一站可能資料不足，或隔著山
    function showNear(box, lat, lng, acc) {
        const found = nearest(lat, lng), first = found[0], choices = found.slice(0, CHOICES).filter(s => s.km <= NONE_KM);
        if (!choices.length) { rename('離你最近的'); box.replaceChildren(node('p', 'ac-status', `離你最近的測站是${first.name}（${kmText(first.km)}），太遠了，看不出你那裡的情況。${OTHER_WAY}`)); return; }
        const near = node('div', 'ac-near'), row = node('div', 'ac-choices'), clock = node('div');
        near.append(node('p', '', '📍 離你最近的測站'), row);
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', '離你最近的測站');
        if (acc > LOCATE.coarseM) near.append(node('p', 'ac-caution', `※ 你的位置誤差約 ${kmText(acc / 1000)}，最近的不一定是${first.name}。`));
        if (first.km > FAR_KM) near.append(node('p', 'ac-caution', `※ ${first.name}離你 ${kmText(first.km)}，那裡的情況可能和你這裡不同。`));
        const choose = s => {
            const season = clock.querySelector('[aria-pressed="true"]')?.dataset.season;   // 換站時留在同一季
            for (const b of row.children) b.setAttribute('aria-pressed', String(b.dataset.id === s.id));
            rename(s.name);
            const mine = () => row.querySelector('[aria-pressed="true"]').dataset.id === s.id;   // 連按兩站時，先按的那站晚到不蓋掉
            return load(s.id).then(doc => { if (mine()) mount(clock, doc, season ? { season } : {}); }, () => { if (mine()) clock.textContent = FAILED; });
        };
        for (const s of choices) { const b = node('button'); b.type = 'button'; b.dataset.id = s.id; b.append(node('b', '', s.name), node('span', '', kmText(s.km))); b.onclick = () => choose(s); row.append(b); }
        box.replaceChildren(near, clock);
        return choose(first);
    }

    // 地圖定位後的「你附近的空氣」彈窗：多一個按鈕，直接打開最近測站的時鐘 (scripts.js 的 buildNearbyPopup 呼叫)
    function nearby(box, lat, lng) {
        if (!index.list) { loadIndex().then(() => { if (index.list) window.userMarker?.getPopup()?.update(); }); return box; }
        const s = nearest(lat, lng)[0];
        if (s.km > NONE_KM) return box;
        const b = node('button', 'ac-open', `🕐 ${s.name}空氣時鐘：幾點通常較好`);
        b.type = 'button';
        b.onclick = () => showNear(frame(s.name, false), lat, lng, window.userAccuracy?.getRadius());
        box.append(b);
        return box;
    }
    document.getElementById('clock-near')?.addEventListener('click', openNearest);

    // 目錄 (有哪些站、在哪裡) 在第一次開彈窗時才下載；抓不到時 10 分鐘內不重試
    const index = { ids: null, list: null, loading: null, nextAt: 0 };
    function loadIndex() {
        if (!index.loading && Date.now() >= index.nextAt) {
            index.nextAt = Date.now() + 10 * 60 * 1000;
            index.loading = fetch(`${DATA_URL}/index.json`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then(j => { index.ids = new Set(j.stations.map(s => s.id)); index.list = j.stations; }).catch(() => {}).finally(() => { index.loading = null; });
        }
        return index.loading ?? Promise.resolve();
    }

    // 由 upwind.js 的 decorate 呼叫：有資料的測站，彈窗多一個按鈕
    function decorate(box, before, rec) {
        const id = rec.id.replace(/^moenv-/, '');
        // 目錄晚到：請彈窗重建一次 (會重新呼叫這裡)，和歷史風向的目錄同一種做法
        if (!index.ids) { loadIndex().then(() => { if (index.ids?.has(id)) nationalMarkers.get(rec.id)?.getPopup()?.update(); }); return; }
        if (!index.ids.has(id)) return;
        const b = node('button', 'ac-open', '🕐 空氣時鐘：幾點通常較好');
        b.type = 'button';
        b.onclick = () => open(id, rec.name);
        box.insertBefore(b, before);
    }

    // 很窄的手機放不下多一行：有分頁的彈窗把按鈕收進分頁那一列（由 upwind.js 的 addTabs 呼叫）
    function dock(box, tabs) {
        const b = box.querySelector('.ac-open');
        if (!b || innerWidth > 340) return;
        b.textContent = '空氣時鐘';
        tabs.classList.add('ac-docked');
        tabs.append(b);
    }

    return { ranges, verdict, mount, open, openNearest, nearest, nearby, decorate, dock, NOTICE };
})();
