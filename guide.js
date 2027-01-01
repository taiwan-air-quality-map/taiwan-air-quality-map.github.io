// 使用說明與第一次進站的提示。沿用 scripts.js 的 map、national、AQI_OFFICIAL、newYear。
//   提示：開場畫面關掉、大圓畫好後才出現一句話；點開任何大圓或按 × 之後不再出現，都沒做的話出現滿 3 次進站就停。
//   說明頁：右上角「？」、彈窗裡的連結，或網址加 #help。
// 只在使用者自己的瀏覽器記「看過幾次」，不傳出去；瀏覽器不讓存時照常運作，每次進站出現一次。
const Guide = (() => {
    const KEY = 'aq-guide', MAX_SHOWS = 3, POLL_MS = 400;
    const TEXT = '點黑框大圓，看空氣品質和活動建議';
    const SOURCE = 'https://airtw.moenv.gov.tw/CHT/Information/Standard/AirQualityIndicatorNew.aspx';
    const $ = id => document.getElementById(id);
    const node = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

    // ---- 記憶 ----
    function load() {
        try {
            const v = JSON.parse(localStorage.getItem(KEY));
            return { seen: Number.isInteger(v?.seen) ? v.seen : 0, done: v?.done === true };
        } catch { return { seen: 0, done: false }; }
    }
    function save() {
        try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 不讓存就算了 */ }
    }
    const state = load();

    // ---- 提示 ----
    let timer = null;
    const ready = () => $('modal').style.display === 'none' && !newYear.active && !document.querySelector('dialog[open]')
        && !document.body.classList.contains('rain-mode') && !document.body.classList.contains('nyi-open') && nationalLayer.getLayers().length > 0 && $('national-check').checked;

    function watch() {
        clearInterval(timer);
        timer = null;
        if (state.done || state.seen >= MAX_SHOWS) return;
        timer = setInterval(() => { if (ready()) show(); }, POLL_MS);
    }
    function show() {
        clearInterval(timer);
        timer = null;
        state.seen++;
        save();
        $('tip').hidden = false;
        $('tip-text').textContent = TEXT;
        place();
    }
    // 「資料過期」警示出現時，提示排在它下面，兩個都看得到
    function place() {
        const b = $('stale-banner');
        $('tip').style.top = b.offsetHeight ? `${b.offsetTop + b.offsetHeight + 8}px` : '';
    }
    function hide() {
        $('tip').hidden = true;
        $('tip-text').textContent = '';
    }
    function finish() {
        clearInterval(timer);
        timer = null;
        hide();
        if (state.done) return;
        state.done = true;
        save();
    }
    function again() {
        Object.assign(state, { seen: 0, done: false });
        save();
        hide();
        close();
        watch();
    }

    // ---- 說明頁 ----
    function build() {
        const box = $('help');
        const head = node('div', undefined, 'help-head'), title = node('h2', '使用說明'), x = node('button', '×');
        title.id = 'help-title';
        x.id = 'help-close';
        x.type = 'button';
        x.setAttribute('aria-label', '關閉使用說明');
        x.onclick = close;
        head.append(title, x);

        const levels = AQI_OFFICIAL.map(a => {
            const sec = node('div', undefined, 'help-level'), h = node('h4');
            h.append(node('span', undefined, `dot ${a.dot}`), `AQI ${a.range} ${a.name}`);
            const line = (who, text) => { const p = node('p'); p.append(node('strong', `${who}：`), text); return p; };
            sec.append(h, line('一般民眾', a.general));
            if (a.students) sec.append(line('學生', a.students));
            sec.append(line('敏感族群', a.sensitive.join('')));
            return sec;
        });
        const src = node('p'), link = node('a', '環境部空氣品質指標');
        link.href = SOURCE;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        src.append('以上是環境部的原文，出處：', link, '。地圖上 AQI 151 以上都用紅色。');

        const list = items => { const ul = node('ul'); ul.append(...items.map(t => node('li', t))); return ul; };
        const retry = node('button', '再顯示一次提示');
        retry.id = 'help-again';
        retry.type = 'button';
        retry.onclick = again;

        box.replaceChildren(head,
            node('h3', '大圓和小點'),
            list(['黑框大圓是環境部國家測站，顏色看 AQI。適不適合活動，看離你最近的大圓。',
                  '小點是微型感測器，顏色看當下的 PM2.5。只看哪裡相對高，不適合拿來判斷健康影響。',
                  '兩種點用同一組顏色，小點的分界是環境部 PM2.5 分界。官方分界對應的是長時間平均，小點是當下的數值，所以小點常比大圓偏黃、偏紅。',
                  'AQI 裡的 PM2.5 用過去 12 小時和 4 小時的平均計算，所以和彈窗上這一小時的 PM2.5 對不起來是正常的。']),
            node('h3', '顏色與活動建議'), ...levels, src,
            node('h3', '哪些只是估計'),
            list(['上風範圍是方向提示，不是污染來源判定。', '未來 1 小時雨量在小雨時可能不準。', '降雨機率是會不會下雨的機會，不是雨量。']),
            node('h3', '資料多久更新'),
            list(['國家測站每小時一次，偶爾會延遲。實際時間寫在彈窗的「發布」。', `超過 ${NATIONAL_STALE_MS / 3600000} 小時沒更新的國家測站會變灰，也不提供活動建議。`]),
            retry);
    }
    let opener = null;
    function open(from) {
        const box = $('help');
        if (box.open) return;
        opener = from instanceof HTMLElement ? from : $('help-btn');
        if (!box.childElementCount) build();
        box.showModal();   // 瀏覽器原生：焦點留在裡面、Esc 可關
        box.scrollTop = 0;
    }
    function close() { if ($('help').open) $('help').close(); }

    // 彈窗裡的文字連結
    function link(text) {
        const b = node('button', text, 'guide-link');
        b.type = 'button';
        b.onclick = () => open(b);
        return b;
    }

    // ---- 事件 ----
    $('help-btn').onclick = () => open($('help-btn'));
    $('tip-close').onclick = finish;
    new ResizeObserver(place).observe($('stale-banner'));
    $('help').addEventListener('click', e => { if (e.target === $('help')) close(); });   // 點旁邊的暗處
    $('help').addEventListener('close', () => {
        if (location.hash === '#help') history.replaceState(null, '', location.pathname + location.search);
        (opener?.isConnected ? opener : $('help-btn')).focus();
    });
    map.on('popupopen', e => { if (e.popup._source?.nationalRec) finish(); });
    const fromHash = () => { if (location.hash === '#help') open(); };
    window.addEventListener('hashchange', fromHash);
    window.addEventListener('load', () => {
        if (location.hash === '#help' && !newYear.active) closeStartModal();   // 直接看說明：不必先關開場畫面
        fromHash();
        watch();
    });

    return { open, close, link, state, get tipShown() { return !$('tip').hidden; } };
})();
