// 跨年煙火秀 (scripts.js 的跨年倒數會呼叫；這個檔案沒載入時，scripts.js 退回原本的隨機煙火)
//
// 演出 (t = 距離元旦 00:00 的秒數)：
//   -10～0   引信從鵝鑾鼻出發，沿海岸順時針燒一圈，零點回到鵝鑾鼻點火
//   0～20    環境部國家測站由南到北各放一發：位置就是測站，顏色和形狀是該站當下的空品等級
//   21～25   全台齊放
//   25～     火星從測站飛起排成年份，台灣和年份留在畫面上，之後每秒左右再放一發
//   關閉時   光點飛回地圖上真正的測站圓點
//   聲音     預設關閉；打開後只有煙火聲
//
// 整場是「時間 → 畫面」的純函式 (draw(ctx, t))：不累積狀態，掉幀、切到背景再回來都接得上，也能逐格錄影。
// 閃光：沒有全螢幕閃白，每發都是小範圍細線；系統設定「減少動態」時改成逐站亮起的靜態畫面。

const NewYearShow = (() => {
    const FUSE_S = 10;            // 引信燒完一圈的秒數，與 NY_COUNTDOWN_MS 相同
    const FIRST_S = 0.35, SWEEP_S = 19;   // 第一發、由南到北放完一輪的時間
    const VOLLEY_S = 21, MORPH_S = 25, HOLD_S = 28.5;
    const ENCORE_S = 31, ENCORE_GAP_S = 1.1;
    const RISE_S = 0.6;           // 升空時間
    const LABEL_GAP_S = 1.15;    // 站名一次只出現一個，看得完再換下一個

    // 海岸線：Natural Earth 1:10m (公有領域)，簡化到約 1 公里；[經度, 緯度, ...] × 100，第一圈是本島、從鵝鑾鼻起順時針
    const COAST = [[12084,2190,12077,2196,12074,2197,12073,2194,12070,2195,12068,2201,12070,2211,12062,2229,12051,2242,12038,2248,12029,2258,12033,2253,12033,2255,12025,2264,12025,2269,12020,2279,12020,2284,12014,2298,12017,2303,12014,2303,12011,2301,12011,2305,12007,2303,12005,2306,12010,2310,12006,2311,12009,2312,12006,2315,12009,2318,12008,2321,12012,2329,12012,2332,12015,2332,12012,2334,12013,2336,12016,2336,12013,2345,12016,2349,12012,2349,12012,2352,12014,2354,12014,2364,12019,2377,12029,2391,12034,2402,12041,2410,12042,2415,12049,2423,12057,2441,12065,2448,12070,2460,12078,2467,12083,2467,12082,2469,12091,2481,12093,2489,12106,2505,12138,2516,12144,2514,12140,2519,12146,2526,12154,2529,12158,2528,12165,2520,12168,2520,12168,2518,12170,2516,12191,2511,12190,2507,12192,2502,12201,2500,12191,2495,12182,2485,12181,2478,12182,2464,12188,2460,12184,2459,12186,2455,12183,2451,12184,2448,12178,2443,12176,2433,12177,2431,12166,2419,12161,2408,12163,2402,12152,2366,12146,2334,12141,2325,12140,2315,12135,2308,12130,2296,12119,2284,12118,2278,12103,2266,12095,2253,12088,2235,12088,2206,12084,2199,12084,2190],
        [11956,2352,11953,2354,11959,2355,11955,2356,11955,2359,11961,2361,11961,2359,11965,2360,11967,2355,11964,2356,11956,2352],
        [11832,2439,11828,2441,11828,2448,11832,2449,11836,2447,11838,2447,11839,2452,11842,2453,11845,2451,11846,2443,11845,2442,11837,2443,11832,2439],
        [11946,2356,11944,2357,11948,2358,11949,2364,11950,2365,11952,2364,11949,2357,11946,2356],
        [12157,2201,12150,2205,12149,2208,12157,2208,12156,2205,12159,2202,12157,2201],
        [12150,2263,12147,2264,12146,2268,12150,2268,12150,2263],
        [11958,2362,11954,2366,11958,2367,11959,2365,11958,2362],
        [12001,2343,12012,2355,12007,2348,12001,2343]];
    // 測站資料還沒載入或抓不到時用的位置 (2026-12-30 的 84 座國家測站，由南到北)；這時煙火一律金色，不代表空品
    const FALLBACK = [12079,2196,12065,2226,12038,2235,12041,2248,12056,2252,12043,2256,12034,2257,12031,2260,12031,2261,12036,2263,12029,2263,12049,2267,12029,2267,12033,2269,12033,2273,12115,2276,12031,2276,12053,2288,12022,2299,12022,2299,12116,2305,12022,2305,12030,2311,12032,2331,12044,2346,12025,2347,12035,2355,11957,2357,12020,2370,12054,2371,12079,2372,12025,2375,12068,2376,12035,2376,12027,2385,12069,2391,12041,2393,12056,2396,12097,2397,12160,2397,12054,2407,12068,2410,12047,2413,12064,2415,12066,2416,12062,2416,12057,2423,12074,2426,12076,2438,11831,2443,12082,2456,12179,2463,12090,2470,12109,2474,12175,2475,12097,2481,12122,2486,12104,2490,12138,2495,12120,2495,12122,2495,12154,2498,12145,2498,12131,2499,12146,2501,12152,2502,12153,2502,12108,2504,12143,2504,12151,2505,12158,2505,12120,2506,12153,2506,12151,2506,12164,2507,12148,2507,12149,2507,12137,2508,12152,2510,12176,2513,12145,2516,12153,2518,12154,2530,11995,2615];

    // 深色背景上看得清楚的等級色；形狀也跟著等級不同，不只靠顏色分辨
    const LOOK = {
        '良好': { color: '#4be37d', kind: 'peony' },
        '普通': { color: '#ffd84a', kind: 'willow' },
        '不良': { color: '#ff9a3c', kind: 'ring' },
        '危害': { color: '#ff5d6c', kind: 'double' },
        '異常': { color: '#b4bec9', kind: 'peony' }
    };
    const GOLD = '#ffd36b';
    const BOX = { w: 118.15, e: 122.15, s: 21.8, n: 26.25 };   // 含金門、馬祖、澎湖、蘭嶼
    const KX = Math.cos(23.7 * Math.PI / 180);

    const clamp01 = v => Math.max(0, Math.min(1, v));
    const ease = v => { const k = clamp01(v); return k * k * (3 - 2 * k); };
    function rng(seed) {   // mulberry32：同一發每次長得一樣
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }

    // ---------- 場景：測站、發射時間表 ----------
    // recs：[{ name, lat, lng, level, aqi }]；空陣列時用備用位置
    function buildScene(recs, year) {
        const real = recs.length >= 20;
        const list = (real ? recs : Array.from({ length: FALLBACK.length / 2 }, (_, i) => ({ lng: FALLBACK[i * 2] / 100, lat: FALLBACK[i * 2 + 1] / 100 })))
            .filter(r => r.lng > BOX.w && r.lng < BOX.e && r.lat > BOX.s && r.lat < BOX.n)
            .sort((a, b) => a.lat - b.lat);
        let lastLabel = -9;
        const stations = list.map((r, i) => {
            const look = real ? LOOK[r.level] || LOOK['異常'] : { color: GOLD, kind: i % 3 ? 'peony' : 'willow' };
            const at = FIRST_S + SWEEP_S * i / Math.max(1, list.length - 1);
            const label = real && at - lastLabel >= LABEL_GAP_S;
            if (label) lastLabel = at;
            return { lng: r.lng, lat: r.lat, id: r.id, name: r.name, aqi: r.aqi, level: r.level, ...look, at, label, shell: makeShell(look.kind, 1000 + i), volley: VOLLEY_S + 0.9 * (1 - i / list.length) + (i % 5) * 0.12 };
        });
        const count = {};
        if (real) for (const s of stations) count[s.level] = (count[s.level] || 0) + 1;
        return { year, real, stations, count, big: BIG.map((b, i) => ({ ...b, shell: makeShell(b.kind, 50 + i) })) };
    }

    // 每發的火星方向與速度 (單位圓)，開場前算好
    function makeShell(kind, seed) {
        const r = rng(seed);
        const n = kind === 'big' ? 150 : kind === 'ring' ? 32 : 44;
        const out = new Float32Array(n * 2);
        const turn = r() * Math.PI * 2;
        for (let i = 0; i < n; i++) {
            const a = turn + (i / n) * Math.PI * 2 + (kind === 'ring' ? 0 : (r() - 0.5) * 0.35);
            const v = kind === 'ring' ? 0.95 : kind === 'double' ? (i % 2 ? 1 : 0.5) : kind === 'willow' ? 0.45 + r() * 0.5 : Math.sqrt(0.12 + r() * 0.88);
            out[i * 2] = Math.cos(a) * v;
            out[i * 2 + 1] = Math.sin(a) * v;
        }
        return out;
    }

    // 大煙火：[時間, 位置 (畫面比例), 半徑 (短邊比例), 顏色]；第一發從引信終點鵝鑾鼻炸開
    const BIG = [
        { at: 0, tip: true, r: 0.3, color: GOLD, kind: 'big' },
        { at: 21.1, x: 0.2, y: 0.36, r: 0.24, color: '#ffd36b', kind: 'big' },
        { at: 21.8, x: 0.82, y: 0.3, r: 0.22, color: '#7fd4ff', kind: 'big' },
        { at: 22.5, x: 0.5, y: 0.22, r: 0.26, color: '#ff9ecb', kind: 'big' },
        { at: 23.2, x: 0.16, y: 0.7, r: 0.22, color: '#7fd4ff', kind: 'big' },
        { at: 23.9, x: 0.84, y: 0.66, r: 0.24, color: '#ffd36b', kind: 'big' }
    ];

    const STARS = (() => { const r = rng(42); return Array.from({ length: 90 }, () => [r(), r() * 0.92, 0.15 + r() * 0.45]); })();

    // ---------- 版面 ----------
    // 橫向：左邊文字與年份、右邊台灣；直向：上面文字與年份、下面台灣。HTML 文字的位置在 styles.css (.new-year.celebrate)
    function layout(w, h) {
        const wide = w > h;
        const map = wide ? { x: w * 0.47, y: h * 0.05, w: w * 0.51, h: h * 0.9 } : { x: w * 0.03, y: h * 0.335, w: w * 0.94, h: h * 0.525 };
        const digits = wide ? { x: w * 0.05, y: h * 0.44, w: w * 0.4, h: h * 0.34 } : { x: w * 0.12, y: h * 0.205, w: w * 0.76, h: h * 0.12 };
        const scale = Math.min(map.w / ((BOX.e - BOX.w) * KX), map.h / (BOX.n - BOX.s));
        const ox = map.x + (map.w - (BOX.e - BOX.w) * KX * scale) / 2, oy = map.y + (map.h - (BOX.n - BOX.s) * scale) / 2;
        return { w, h, wide, digits, scale, px: (lng, lat) => [ox + (lng - BOX.w) * KX * scale, oy + (BOX.n - lat) * scale] };
    }

    // 把年份畫在看不見的 canvas 上再取樣成點，任何年份都能用
    function digitPoints(year, box, makeCanvas) {
        const size = 160, c = makeCanvas(size * 3, size), g = c.getContext('2d', { willReadFrequently: true });
        g.font = `bold ${size}px Arial, "Liberation Sans", sans-serif`;
        g.textBaseline = 'alphabetic';
        const text = String(year), tw = Math.min(g.measureText(text).width, size * 3);
        g.fillText(text, 0, size * 0.86, size * 3);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        const step = 8;
        let raw = [];
        for (let y = step / 2; y < size; y += step) for (let x = step / 2; x < tw; x += step) if (px[(Math.floor(y) * c.width + Math.floor(x)) * 4 + 3] > 120) raw.push([x, y]);
        if (raw.length === 0) return [];
        // 圓弧數字 (0、2) 會比平的數字高出一點，那一列只有零星幾點：拿掉，邊緣才整齊
        const row = {};
        for (const [, y] of raw) row[y] = (row[y] || 0) + 1;
        const full = Object.keys(row).map(Number).filter(y => row[y] >= 8);
        raw = raw.filter(([, y]) => y >= Math.min(...full) && y <= Math.max(...full));
        const ys = raw.map(p => p[1]), top = Math.min(...ys), tall = Math.max(...ys) - top || 1;
        const k = Math.min(box.w / tw, box.h / tall);
        const x0 = box.x + (box.w - tw * k) / 2, y0 = box.y + (box.h - tall * k) / 2;
        return raw.map(([x, y]) => [x0 + x * k, y0 + (y - top) * k]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    }

    // 版面相關的座標：視窗大小改變時重算
    function place(scene, w, h, makeCanvas) {
        const lay = layout(w, h);
        const coast = COAST.map(ring => { const p = []; for (let i = 0; i < ring.length; i += 2) p.push(lay.px(ring[i] / 100, ring[i + 1] / 100)); return p; });
        const len = [0];
        for (let i = 1; i < coast[0].length; i++) len.push(len[i - 1] + Math.hypot(coast[0][i][0] - coast[0][i - 1][0], coast[0][i][1] - coast[0][i - 1][1]));
        const at = scene.stations.map(s => lay.px(s.lng, s.lat));
        const digits = digitPoints(scene.year, lay.digits, makeCanvas);
        // 由左到右一一對應，火星飛行時不會大量交叉
        const byX = at.map((p, i) => [p[0], i]).sort((a, b) => a[0] - b[0]);
        const from = digits.map((_, i) => byX[Math.floor(i * byX.length / digits.length)][1]);
        return { lay, coast, len, at, digits, from, tip: coast[0][0], burst: Math.max(20, lay.scale * 0.46), lift: lay.scale * 0.2 };
    }

    // ---------- 繪圖 ----------
    function strokeRing(ctx, pts, close) {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (close) ctx.closePath();
    }

    // 一發煙火在爆開後 τ 秒的樣子；整發只畫一兩條路徑，手機也畫得動
    function drawShell(ctx, shell, x, y, r, tau, life, droop, width, bright = 1) {
        if (tau < 0 || tau > life) return;
        const fade = 1 - (tau / life) ** 2.2;
        const past = Math.max(0, tau - 0.12 - tau * (droop > 0.15 ? 0.38 : 0.2));   // 尾巴的起點；垂柳的尾巴較長
        const d0 = 1 - Math.exp(-3.4 * past), d1 = 1 - Math.exp(-3.4 * tau);
        const g0 = droop * r * past ** 2, g1 = droop * r * tau * tau;
        // 爆開處的柔光，只有煙火本身的大小
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
        glow.addColorStop(0, ctx.strokeStyle);
        glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = 0.3 * bright * Math.max(0, 1 - tau / 0.9);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.lineWidth = width;
        for (let half = 0; half < 2; half++) {
            // 兩半火星交錯明暗，後段像在閃爍；幅度小、面積小
            ctx.globalAlpha = bright * fade * (tau > life * 0.45 ? 0.72 + 0.28 * Math.sin(tau * 13 + half * Math.PI) : 1);
            ctx.beginPath();
            for (let i = half * 2; i < shell.length; i += 4) {
                ctx.moveTo(x + shell[i] * r * d0, y + shell[i + 1] * r * d0 + g0);
                ctx.lineTo(x + shell[i] * r * d1, y + shell[i + 1] * r * d1 + g1);
            }
            ctx.stroke();
        }
    }

    function dots(ctx, pts, r) {
        ctx.beginPath();
        for (const [x, y] of pts) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }
        ctx.fill();
    }

    function drawStation(ctx, s, p, pl, t, at, bright = 1) {
        const top = [p[0], p[1] - pl.lift];
        const rise = (t - at + RISE_S) / RISE_S;
        ctx.strokeStyle = s.color;
        if (rise >= 0 && rise < 1) {
            const k = 1 - (1 - rise) ** 2, k0 = Math.max(0, k - 0.35);
            ctx.globalAlpha = 0.9;
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(p[0], p[1] - pl.lift * k0); ctx.lineTo(p[0], p[1] - pl.lift * k); ctx.stroke();
        }
        const willow = s.kind === 'willow';
        drawShell(ctx, s.shell, top[0], top[1], pl.burst, t - at, willow ? 2.3 : 1.7, willow ? 0.2 : 0.09, 1.7, bright);
    }

    function draw(ctx, scene, pl, t, still = false) {
        const { lay } = pl;
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        const sky = ctx.createLinearGradient(0, 0, 0, lay.h);
        sky.addColorStop(0, '#02040c'); sky.addColorStop(1, '#0a1630');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, lay.w, lay.h);
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.fillStyle = '#c9d8ff';
        for (const [x, y, a] of STARS) { ctx.globalAlpha = a; ctx.fillRect(x * lay.w, y * lay.h, 1.3, 1.3); }

        // 海岸線：倒數時由引信一路點亮，之後留著當背景
        const lit = clamp01((t + FUSE_S) / FUSE_S);
        ctx.lineWidth = 1;
        ctx.fillStyle = '#1b3463';
        ctx.globalAlpha = 0.3 + 0.5 * lit;
        for (const ring of pl.coast) { strokeRing(ctx, ring, true); ctx.fill(); }
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = '#5d79ad';
        for (const ring of pl.coast) { strokeRing(ctx, ring, true); ctx.stroke(); }
        if (t < 3) drawFuse(ctx, pl, lit, t, still);
        else { ctx.globalAlpha = 0.5; ctx.strokeStyle = GOLD; ctx.lineWidth = 1.2; strokeRing(ctx, pl.coast[0], true); ctx.stroke(); }

        // 放完的測站留下一顆亮點
        const r = Math.max(1.8, Math.min(3.6, lay.scale * 0.022));
        scene.stations.forEach((s, i) => {
            const on = ease((t - s.at) / 0.5);
            ctx.globalAlpha = 0.18 + 0.82 * on;
            ctx.fillStyle = on > 0 ? s.color : '#7f93b8';
            dots(ctx, [pl.at[i]], r * (0.75 + 0.25 * on));
        });

        if (!still) {
            ctx.globalCompositeOperation = 'lighter';
            const min = Math.min(lay.w, lay.h);
            for (const b of scene.big) {
                if (t < b.at || t > b.at + 2.8) continue;
                ctx.strokeStyle = b.color;
                const [x, y] = b.tip ? pl.tip : [b.x * lay.w, b.y * lay.h];
                drawShell(ctx, b.shell, x, y, b.r * min, t - b.at, 2.8, 0.07, 2);
            }
            if (t < 24) scene.stations.forEach((s, i) => {
                if (t < s.at + 2.4) drawStation(ctx, s, pl.at[i], pl, t, s.at);
                if (t > s.volley - RISE_S) drawStation(ctx, s, pl.at[i], pl, t, s.volley, 0.5);   // 齊放時很多發疊在一起，調暗才不會亮成一片白
            });
            // 安可：每秒左右一發，直到使用者回地圖
            for (let k = Math.max(0, Math.floor((t - ENCORE_S - 2.4) / ENCORE_GAP_S)); ENCORE_S + k * ENCORE_GAP_S < t + RISE_S; k++) {
                const i = Math.floor(rng(7000 + k)() * scene.stations.length);
                drawStation(ctx, scene.stations[i], pl.at[i], pl, t, ENCORE_S + k * ENCORE_GAP_S);
            }
            ctx.globalCompositeOperation = 'source-over';
        }
        drawDigits(ctx, scene, pl, t, still);
        drawLabels(ctx, scene, pl, t);
        ctx.globalAlpha = 1;
    }

    function drawFuse(ctx, pl, lit, t, still) {
        const { coast: [ring], len } = pl, goal = len[len.length - 1] * lit;
        const path = [ring[0]];
        let head = ring[0];
        for (let i = 1; i < ring.length; i++) {
            if (len[i] <= goal) { path.push(ring[i]); head = ring[i]; continue; }
            const k = (goal - len[i - 1]) / (len[i] - len[i - 1]);
            head = [ring[i - 1][0] + (ring[i][0] - ring[i - 1][0]) * k, ring[i - 1][1] + (ring[i][1] - ring[i - 1][1]) * k];
            path.push(head);
            break;
        }
        ctx.strokeStyle = GOLD;
        ctx.globalAlpha = t < 0 ? 0.95 : 0.95 - 0.45 * clamp01(t / 3);
        ctx.lineWidth = t < 0 ? 2.4 : 2.4 - 1.2 * clamp01(t / 3);
        strokeRing(ctx, path, false);
        ctx.stroke();
        if (t >= 0 || lit <= 0) return;
        ctx.fillStyle = '#fff6da';
        ctx.globalAlpha = 1;
        dots(ctx, [head], 3.4);
        if (still) return;
        const r = rng(Math.floor(t * 24) + 9999);   // 火花每秒換 24 次
        ctx.strokeStyle = '#ffe9a8';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
            const a = r() * Math.PI * 2, d = 5 + r() * 15;
            ctx.moveTo(head[0] + Math.cos(a) * 3, head[1] + Math.sin(a) * 3);
            ctx.lineTo(head[0] + Math.cos(a) * d, head[1] + Math.sin(a) * d);
        }
        ctx.stroke();
    }

    function drawDigits(ctx, scene, pl, t, still) {
        if (t < MORPH_S || pl.digits.length === 0) return;
        const n = pl.digits.length, r = Math.max(1.5, Math.min(4.2, pl.lay.digits.h * 0.021));
        const all = [], bright = [];
        for (let i = 0; i < n; i++) {
            const k = still ? 1 : ease((t - MORPH_S - (i / n) * 1.5) / 2);
            if (k <= 0) continue;
            const [x0, y0] = pl.at[pl.from[i]], [x1, y1] = pl.digits[i];
            const bow = Math.sin(k * Math.PI) * pl.lay.h * 0.06;
            const p = [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - bow];
            (!still && Math.sin(t * 2.2 + i * 2.4) > 0.75 ? bright : all).push(p);
        }
        const show = still ? clamp01((t - MORPH_S) / 2) : 1;
        ctx.fillStyle = GOLD;
        ctx.globalAlpha = 0.16 * show;
        dots(ctx, all.concat(bright), r * 2.4);
        ctx.globalAlpha = 0.95 * show;
        dots(ctx, all, r);
        ctx.fillStyle = '#fff6da';
        dots(ctx, bright, r * 1.15);
    }

    function drawLabels(ctx, scene, pl, t) {
        ctx.font = `bold ${pl.lay.w < 420 ? 13 : 15}px "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif`;
        ctx.textBaseline = 'middle';
        scene.stations.forEach((s, i) => {
            const k = t - s.at;
            if (!s.label || k < 0 || k > LABEL_GAP_S + 0.35) return;
            const text = `${s.name}　${s.aqi === null || s.aqi === undefined || s.aqi === '' ? '' : `AQI ${s.aqi} `}${s.level}`;
            const [x, y] = pl.at[i], w = ctx.measureText(text).width, right = s.lng > 120.95;
            const lx = Math.max(6, Math.min(pl.lay.w - w - 6, right ? x + 14 : x - 14 - w));
            const ly = lx < x + 8 && lx + w > x - 8 ? y + 18 : y;   // 靠邊放不下時移到測站下方，不壓住亮點
            ctx.globalAlpha = Math.min(1, k / 0.15, (LABEL_GAP_S + 0.35 - k) / 0.3);
            ctx.lineWidth = 4;
            ctx.strokeStyle = 'rgba(2, 6, 18, 0.9)';
            ctx.strokeText(text, lx, ly);
            ctx.fillStyle = '#fff';
            ctx.fillText(text, lx, ly);
        });
    }

    // ---------- 聲音 (預設關) ----------
    // 只有煙火聲，沒有旋律：升空的咻聲、爆開的悶響、火星的劈啪聲，全部即時合成，不下載音檔。
    // 遠近靠音量、高頻多寡和殘響；左右依測站的經度
    const sound = { ctx: null, on: false, rig: null };
    function setSound(on) {
        sound.on = on;
        const btn = document.getElementById('ny-sound');
        if (btn) { btn.setAttribute('aria-pressed', String(on)); btn.textContent = on ? '🔊 關聲音' : '🔇 開聲音'; }
        if (!on) { sound.ctx?.suspend?.(); return; }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) { setSound(false); return; }
        if (!sound.ctx) { sound.ctx = new AC(); sound.rig = makeRig(sound.ctx); }
        sound.ctx.resume?.();
    }

    // 共用的雜訊、殘響和總輸出；ctx 也可以是 OfflineAudioContext (測試和錄預覽用)
    function makeRig(ctx) {
        const r = rng(2027), rate = ctx.sampleRate;
        const buffer = (sec, ch, f) => { const b = ctx.createBuffer(ch, Math.floor(sec * rate), rate); for (let c = 0; c < ch; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = f(i / rate, d.length / rate); } return b; };
        const noise = buffer(3, 1, () => r() * 2 - 1);
        // 劈啪聲：稀疏的短爆點，愈後面愈少
        let pop = 0;
        const crackle = buffer(1.8, 1, (t, len) => { if (r() < 95 * (1 - t / len) / rate) pop = 0.4 + r() * 0.6; pop *= Math.exp(-900 / rate); return pop * (r() * 2 - 1); });
        const master = ctx.createGain(), limit = ctx.createDynamicsCompressor(), wet = ctx.createConvolver(), wetGain = ctx.createGain();
        wet.buffer = buffer(2.4, 2, t => (r() * 2 - 1) * Math.exp(-t * 2.6));
        wetGain.gain.value = 0.55;
        master.gain.value = 1.2;
        limit.threshold.value = -16; limit.ratio.value = 12; limit.attack.value = 0.004; limit.release.value = 0.25;
        wet.connect(wetGain).connect(master);
        // 壓縮器來不及壓住爆開的瞬間：最後再用柔性曲線收在 0.9 以內，不破音
        const soft = ctx.createWaveShaper(), curve = new Float32Array(2049);
        for (let i = 0; i < curve.length; i++) curve[i] = 0.9 * Math.tanh((i / 1024 - 1) * 1.15);
        soft.curve = curve;
        master.connect(limit).connect(soft).connect(ctx.destination);
        return { ctx, noise, crackle, master, wet };
    }

    function envelope(rig, when, peak, attack, dur) {
        const g = rig.ctx.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(peak, when + attack);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        return g;
    }
    function send(rig, node, pan, dry) {
        const d = rig.ctx.createGain();
        d.gain.value = dry;
        let out = node;
        if (rig.ctx.createStereoPanner) { out = rig.ctx.createStereoPanner(); out.pan.value = Math.max(-0.7, Math.min(0.7, pan)); node.connect(out); }
        out.connect(d).connect(rig.master);
        out.connect(rig.wet);
    }
    function noiseVoice(rig, buffer, type, f0, f1, sweep, q, when, peak, attack, dur, pan, dry, offset = 0) {
        const src = rig.ctx.createBufferSource(), f = rig.ctx.createBiquadFilter(), g = envelope(rig, when, peak, attack, dur);
        src.buffer = buffer;
        f.type = type; f.Q.value = q;
        f.frequency.setValueAtTime(f0, when);
        f.frequency.exponentialRampToValueAtTime(f1, when + sweep);
        src.connect(f).connect(g);
        send(rig, g, pan, dry);
        src.start(when, offset);
        src.stop(when + dur + 0.05);
    }

    // size 0～1：大發的低、響、拖得久，小發的像在遠處。
    // 主體放在中頻 (300～3000 Hz)，手機喇叭放不出低音也聽得到
    function boom(rig, when, size, pan, sparkle, seed) {
        const r = rng(seed), o = rig.ctx.createOscillator(), g = envelope(rig, when, 0.5 * size, 0.006, 0.25 + 0.4 * size);
        o.type = 'sine';
        o.frequency.setValueAtTime(125 - 45 * size + r() * 25, when);
        o.frequency.exponentialRampToValueAtTime(36 + r() * 8, when + 0.28);
        o.connect(g);
        send(rig, g, pan, 0.9);
        o.start(when);
        o.stop(when + 0.8);
        // 爆開的脆響、往下沉的轟聲
        noiseVoice(rig, rig.noise, 'bandpass', 1700 + 900 * r(), 700, 0.12, 0.7, when, 1.1 * size, 0.003, 0.1 + 0.12 * size, pan, 0.85, r() * 1.2);
        noiseVoice(rig, rig.noise, 'lowpass', 1800 + 2200 * size, 260, 0.5 + 0.5 * size, 0.5, when, 1.25 * size, 0.005, 0.6 + 1.1 * size, pan, 0.8, r() * 1.2);
        if (sparkle > 0) noiseVoice(rig, rig.crackle, 'highpass', 1500, 2400, 1, 0.5, when + 0.22 + r() * 0.12, 1.1 * sparkle, 0.12, 1.6, pan, 0.8);
    }
    const whoosh = (rig, when, pan, seed) => noiseVoice(rig, rig.noise, 'bandpass', 500, 1900, RISE_S, 2, when, 0.12, RISE_S * 0.7, RISE_S + 0.08, pan, 0.6, rng(seed)() * 1.5);
    const tick = (rig, when) => noiseVoice(rig, rig.noise, 'bandpass', 1100, 700, 0.05, 3, when, 1.6, 0.003, 0.11, 0, 0.9);
    const panOf = s => (s.lng - 120.7) * 0.55;

    // 在 (a, b] 之間該響的聲音；at(t) 把演出時間換成音訊時間
    function soundsBetween(rig, scene, a, b, at) {
        const hit = t => t > a && t <= b;
        for (let s = -FUSE_S + 1; s < 0; s++) if (hit(s)) tick(rig, at(s));
        scene.stations.forEach((s, i) => {
            if (hit(s.at - RISE_S) && i % 2 === 0) whoosh(rig, at(s.at - RISE_S), panOf(s), 300 + i);
            // 大小和間隔都不規則，才不會像節拍器
            if (hit(s.at)) boom(rig, at(s.at) + rng(900 + i)() * 0.09, 0.12 + rng(500 + i)() ** 3 * 0.5, panOf(s), s.kind === 'willow' ? 0.32 : 0.1, 500 + i);
            if (hit(s.volley) && i % 4 === 0) boom(rig, at(s.volley) + rng(950 + i)() * 0.12, 0.28, panOf(s), 0.3, 700 + i);
        });
        scene.big.forEach((g, i) => { if (hit(g.at)) boom(rig, at(g.at), 1, g.tip ? 0 : (g.x - 0.5) * 1.4, 0.7, 60 + i); });
        for (let k = Math.max(0, Math.floor((a - ENCORE_S) / ENCORE_GAP_S)); ENCORE_S + k * ENCORE_GAP_S <= b; k++) {
            if (!hit(ENCORE_S + k * ENCORE_GAP_S)) continue;
            const s = scene.stations[Math.floor(rng(7000 + k)() * scene.stations.length)];
            boom(rig, at(ENCORE_S + k * ENCORE_GAP_S) + rng(8000 + k)() * 0.25, 0.14 + rng(8100 + k)() * 0.22, panOf(s), 0.25, 8200 + k);
        }
    }
    function playBetween(scene, a, b) {
        if (!sound.on || !sound.ctx || sound.ctx.state !== 'running' || b - a > 1) return;   // 剛從背景回來就不補播
        const now = sound.ctx.currentTime;
        soundsBetween(sound.rig, scene, a, b, () => now);
    }

    // ---------- 播放 ----------
    const run = { rafId: null, scene: null, pl: null, canvas: null, clock: null, dpr: 1, last: null, slow: 0, still: false };
    const isRunning = () => run.rafId !== null;
    const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

    function fit() {
        run.canvas.width = Math.round(window.innerWidth * run.dpr);
        run.canvas.height = Math.round(window.innerHeight * run.dpr);
        run.pl = place(run.scene, window.innerWidth, window.innerHeight, newCanvas);
    }

    // clock()：回傳現在的 t (秒)。用時鐘推算，不用累加，所以和倒數數字永遠對得上
    function start(canvas, { recs, year, clock }) {
        stop();
        Object.assign(run, { canvas, clock, scene: buildScene(recs, year), dpr: Math.min(2, window.devicePixelRatio || 1), last: null, slow: 0, still: reducedMotion() });
        fit();
        window.addEventListener('resize', fit);
        frame();
    }

    function frame() {
        const begin = performance.now(), t = run.clock();
        const ctx = run.canvas.getContext('2d');
        ctx.setTransform(run.dpr, 0, 0, run.dpr, 0, 0);
        draw(ctx, run.scene, run.pl, t, run.still);
        playBetween(run.scene, run.last ?? t, t);
        run.last = t;
        // 連續多格畫太久 (舊手機)：降低解析度，煙火照放
        run.slow = performance.now() - begin > 14 ? run.slow + 1 : Math.max(0, run.slow - 1);
        if (run.slow > 20 && run.dpr > 1) { run.dpr = 1; run.slow = 0; fit(); }
        run.rafId = requestAnimationFrame(frame);
    }

    // 測站資料在倒數途中才到，或等級更新：換上新資料，不重播
    function refresh(recs) {
        if (!isRunning() || recs.length < 20 || run.scene.real) return false;
        run.scene = buildScene(recs, run.scene.year);
        fit();
        return true;
    }

    // target(id) 回傳該測站在畫面上的位置 [x, y]；有給就讓光點飛回地圖
    function stop(target = null) {
        if (!isRunning()) return;
        cancelAnimationFrame(run.rafId);
        run.rafId = null;
        window.removeEventListener('resize', fit);
        setSound(false);
        if (target && !run.still && run.clock() > 0) land(target);
        Object.assign(run, { scene: null, pl: null, canvas: null, clock: null });
    }

    const LAND_MS = 1500;
    function land(target) {
        const { scene, pl } = run;
        const pairs = scene.stations.map((s, i) => ({ from: pl.at[i], to: s.id ? target(s.id) : null, color: s.color })).filter(p => p.to);
        if (pairs.length === 0) return;
        const cv = newCanvas(window.innerWidth, window.innerHeight), g = cv.getContext('2d');
        cv.id = 'ny-landing';
        cv.setAttribute('aria-hidden', 'true');
        document.getElementById('ny-landing')?.remove();
        document.body.appendChild(cv);
        const begin = performance.now();
        (function step() {
            const k = (performance.now() - begin) / LAND_MS;
            if (k >= 1 || !cv.isConnected) { cv.remove(); return; }
            g.clearRect(0, 0, cv.width, cv.height);
            g.globalAlpha = 0.85 * (1 - ease(k * 1.6));
            g.fillStyle = '#050b1a';
            g.fillRect(0, 0, cv.width, cv.height);
            const fly = ease(k / 0.7), ring = clamp01((k - 0.62) / 0.38);
            for (const { from, to, color } of pairs) {
                const x = from[0] + (to[0] - from[0]) * fly, y = from[1] + (to[1] - from[1]) * fly - Math.sin(fly * Math.PI) * 40;
                g.fillStyle = g.strokeStyle = color;
                g.globalAlpha = 1 - ring;
                dots(g, [[x, y]], 4);
                if (ring > 0) { g.lineWidth = 2; g.beginPath(); g.arc(to[0], to[1], 9 + ring * 16, 0, Math.PI * 2); g.stroke(); }
            }
            requestAnimationFrame(step);
        })();
    }

    return { start, stop, refresh, setSound, isRunning, soundOn: () => sound.on, scene: () => run.scene, reducedMotion,
             FINALE_S: HOLD_S, _test: { buildScene, place, draw, layout, makeRig, soundsBetween } };
})();

// 側欄的跨年卡片：12/31 預告並可看預演，1/1 可重看；其他日子不顯示。
// 各地煙火的空品影響是另一個功能：頁面上有 NewYearImpact.open() 時才出現入口，沒有就不顯示。
const NewYearCard = (() => {
    let shown = '';
    const hasImpact = () => typeof NewYearImpact === 'object' && typeof NewYearImpact?.open === 'function';

    function openImpact() {
        if (newYear.active) closeStartModal();
        NewYearImpact.open();
    }

    function el(tag, text, onclick, cls) {
        const e = document.createElement(tag);
        e.textContent = text;
        if (onclick) { e.type = 'button'; e.onclick = onclick; e.className = cls; }
        return e;
    }

    // 每分鐘呼叫一次；內容沒變就不重畫
    function tick(now = Date.now()) {
        const box = document.getElementById('ny-card');
        if (!box) return;
        const { year, month, day } = twParts(now);
        const eve = month === 12 && day === 31, first = month === 1 && day === 1;
        const key = eve || first ? `${year}-${month}-${hasImpact()}` : '';
        if (key === shown) return;
        shown = key;
        box.hidden = key === '';
        if (box.hidden) return;
        box.replaceChildren(
            el('h2', eve ? '🎆 今晚跨年煙火' : `🎆 ${year} 新年快樂`),
            el('p', eve ? '讓這頁開著，23:59:50 自動開始倒數，零點由全台測站接力放煙火。' : '每座國家測站一發，顏色是它現在的空品。'),
            el('button', eve ? '先看預演' : '重看煙火', () => previewNewYear(), 'ny-play'),
            ...(hasImpact() ? [el('button', '看各地煙火的空品影響', openImpact, 'ny-more')] : []));
    }

    return { tick, hasImpact, openImpact };
})();

window.addEventListener('load', () => {
    document.getElementById('ny-sound').onclick = () => NewYearShow.setSound(!NewYearShow.soundOn());
    document.getElementById('ny-impact').onclick = () => NewYearCard.openImpact();
    NewYearCard.tick();
    setInterval(() => NewYearCard.tick(), 60 * 1000);
});
