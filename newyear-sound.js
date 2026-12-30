// 煙火秀的聲音 (newyear.js 使用，預設關閉)：復古 8 位元遊戲風。
// 音效和過關小調都是自己寫的，沒有取用任何遊戲的音檔或旋律；全部即時合成，不下載音檔。
//
// 兩層：
//   1. RECIPES：像早期遊戲機一樣，只用方波、階梯三角波和雜訊，算成一段段短音 (純運算，不需要瀏覽器)
//   2. cues()：依煙火秀的時間表排出「幾秒、放哪一段、多大聲、音高、左右」
//
// 測站的音色跟著空品等級：良好是往上跳的兩個音，普通是一個音，不良往下掉，危害是低沉的警示聲。
// 由南到北每 8 站一組、音高一路往上爬，像連擊加分。

const NewYearSound = (() => {
    const RATE = 32000;                 // 合成用的取樣率；瀏覽器播放時自動轉換
    const OVER = 4;                     // 先用 4 倍細的時間算再平均，方波才不會刺耳
    const TICK = 1 / 60;                // 音量和音高每 1/60 秒才變一次，這是老遊戲機聲音的特徵
    const midi = n => 440 * 2 ** ((n - 69) / 12);

    function rng(seed) {
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    function normalize(x, peak = 0.9) {
        let m = 0;
        for (const v of x) m = Math.max(m, Math.abs(v));
        if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
        return x;
    }
    const level = v => Math.round(Math.max(0, Math.min(1, v)) * 15) / 15;   // 音量只有 16 階

    // 一個聲部：freq(t)、vol(t) 每 1/60 秒取一次值。duty 是方波的寬度，'tri' 是三角波，'noise' 是雜訊
    function voice(out, at, sec, wave, freq, vol) {
        const from = Math.floor(at * RATE), n = Math.min(out.length - from, Math.floor(sec * RATE)), per = Math.floor(TICK * RATE);
        let ph = 0, f = 0, v = 0, lfsr = 1, bit = 1, smooth = 0;
        for (let i = 0; i < n; i++) {
            if (i % per === 0) { const t = i / RATE; f = freq(t); v = level(vol(t)); }
            let s = 0;
            for (let k = 0; k < OVER; k++) {
                ph += f / (RATE * OVER);
                if (ph >= 1) { ph -= Math.floor(ph); if (wave === 'noise') { const x = (lfsr ^ (lfsr >> 1)) & 1; lfsr = (lfsr >> 1) | (x << 14); bit = lfsr & 1 ? 1 : -1; } }
                s += wave === 'noise' ? bit : wave === 'tri' ? Math.round((ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph) * 7.5) / 7.5 : (ph < wave ? 1 : -1) + (1 - 2 * wave);
            }
            smooth += (s / OVER * v - smooth) * 0.72;   // 最後磨掉一點最尖的高頻
            out[from + i] += smooth;
        }
    }
    const make = (sec, build, peak) => { const out = new Float32Array(Math.floor(sec * RATE)); build((...a) => voice(out, ...a)); return normalize(out, peak); };
    const fall = (sec, pow = 1) => t => (1 - t / sec) ** pow;

    // 爆開：雜訊的音高一階一階往下掉，加上一個往下滑的方波當重量
    const boom = (sec, top, low, body) => make(sec, v => {
        v(0, sec, 'noise', t => top * (low / top) ** (Math.floor(t / sec * 12) / 11), fall(sec, 1.6));
        v(0, sec * 0.55, 0.5, t => Math.max(45, body * 0.5 ** (t / 0.07)), t => 0.8 * fall(sec * 0.55)(t));
        v(0, sec * 0.7, 'tri', t => Math.max(40, body * 0.8 * 0.5 ** (t / 0.12)), fall(sec * 0.7));
    });
    // 升空：方波往上滑，速度愈來愈快
    const launch = (from, to, sec, duty) => make(sec, v => v(0, sec, duty, t => from * (to / from) ** ((t / sec) ** 1.35), t => 0.85 * Math.min(1, t / 0.03) * (1 - 0.5 * t / sec)), 0.8);
    // 火星：很快的高音琶音，愈來愈小聲
    const glitter = (notes, step, sec) => make(sec, v => v(0, sec, 0.125, t => midi(notes[Math.floor(t / step) % notes.length]), t => 0.8 * fall(sec, 1.3)(t) * (Math.floor(t / step) % 2 ? 0.6 : 1)), 0.7);
    // 測站的聲音，基準音 C5 (72)，播放時再變調
    const note = (n, at, sec, duty) => v => v(at, sec, duty, () => midi(n), fall(sec, 0.8));

    // 過關小調：自己寫的，F 大調，約 2 秒。[拍, 長度, 音]
    const BEAT = 0.13;
    const TUNE = [[0, 1, 72], [1, 1, 77], [2, 1, 79], [3, 2, 81], [5, 1, 77], [6, 2, 82], [8, 1, 81], [9, 1, 79], [10, 1, 84], [11, 6, 89]];
    const HARMONY = [[0, 3, 69], [3, 3, 72], [6, 2, 74], [8, 3, 76], [11, 6, 81]];
    const BASS = [[0, 2, 53], [3, 2, 53], [6, 2, 58], [8, 1, 48], [9, 1, 52], [10, 1, 55], [11, 6, 53]];
    const fanfare = () => make(BEAT * 18, v => {
        const play = (list, duty, vol, hold) => { for (const [b, len, n] of list) { const sec = len * BEAT * hold; v(b * BEAT, sec, duty, t => midi(n) * (t > 0.25 ? 1 + 0.006 * Math.sin(t * 38) : 1), t => vol * (len > 3 ? fall(sec, 0.7)(t) : 1 - 0.45 * t / sec)); } };
        play(TUNE, 0.25, 0.8, 0.92);
        play(HARMONY, 0.5, 0.42, 0.85);
        play(BASS, 'tri', 1, 0.8);
        for (let k = 0; k < 11; k++) v(k * BEAT, 0.04, 'noise', () => k % 2 ? 9000 : 5000, t => 0.28 * fall(0.04)(t));
    });

    const RECIPES = [
        ['beep', () => make(0.16, v => v(0, 0.16, 0.5, () => midi(72), t => 0.8 * fall(0.16, 0.5)(t)))],
        ['go', () => make(0.7, v => { v(0, 0.7, 0.25, () => midi(84), fall(0.7, 0.7)); v(0, 0.7, 0.5, () => midi(79), t => 0.5 * fall(0.7, 0.7)(t)); })],
        ['fuse', () => make(0.12, v => v(0, 0.12, 'noise', t => 7000 + 5000 * (Math.floor(t * 60) % 2), t => 0.7 * fall(0.12)(t)))],
        ['good', () => make(0.26, v => { note(72, 0, 0.07, 0.5)(v); note(79, 0.07, 0.19, 0.5)(v); })],
        ['fair', () => make(0.2, note(72, 0, 0.2, 0.25))],
        ['poor', () => make(0.28, v => v(0, 0.28, 0.25, t => midi(67 - 7 * Math.floor(t / 0.07)), fall(0.28, 0.6)))],
        ['bad', () => make(0.34, v => v(0, 0.34, 0.125, t => midi(Math.floor(t / 0.06) % 2 ? 48 : 54), fall(0.34, 0.6)))],
        ['pop', () => boom(0.28, 9000, 700, 300)],
        ['blast0', () => boom(0.75, 8000, 260, 260)],
        ['blast1', () => boom(0.65, 11000, 380, 330)],
        ['big', () => boom(1.5, 9000, 130, 200)],
        ['launch0', () => launch(210, 1150, 0.42, 0.5)],
        ['launch1', () => launch(260, 1500, 0.5, 0.25)],
        ['launch2', () => launch(170, 1900, 0.85, 0.25)],
        ['glitter0', () => glitter([72, 77, 81, 84, 81, 77], 1 / 30, 0.75)],
        ['glitter1', () => glitter([74, 79, 82, 86], 1 / 30, 0.6)],
        ['tally', () => make(0.06, v => v(0, 0.06, 0.25, () => midi(84), t => 0.7 * fall(0.06, 0.5)(t)))],
        ['fanfare', fanfare]
    ];

    // ---------- 時間表 ----------
    // 每個 cue：{ t 秒, buf 哪一段, gain, rate 播放速度 (也改變音高), pan 左右, wet 回音 }
    const SCALE = [0, 2, 4, 7, 9];      // 五聲音階：怎麼疊都不刺耳
    const pitch = step => 2 ** ((SCALE[((step % 5) + 5) % 5] + 12 * Math.floor(step / 5)) / 12);
    const CLIMB = [[0, 1, 2, 3, 4, 5, 6, 7], [0, 2, 1, 3, 2, 4, 3, 7], [0, 1, 3, 2, 4, 3, 5, 7]];   // 三種往上爬的走法輪流，才不會一直重複
    const VOICE = { '普通': 'fair', '不良': 'poor', '危害': 'bad' };
    const panOf = s => Math.max(-0.7, Math.min(0.7, (s.lng - 120.7) * 0.6));

    // plan：煙火秀的時間 { fuse, morph, encore } (秒)
    function cues(scene, plan) {
        const list = [], r = rng(2027), add = (t, buf, gain, rate = 1, pan = 0, wet = 0.15) => list.push({ t, buf, gain, rate, pan, wet });
        // 倒數：引信滋滋響；前 5 秒輕輕嗶，最後 5 秒一聲比一聲高、比一聲響，零點換成長音
        for (let k = 0; k < plan.fuse * 5; k++) add(-plan.fuse + (k + 0.5) / 5, 'fuse', 0.07 + 0.13 * (k / plan.fuse / 5) ** 2, 0.8 + r() * 0.4, -0.5 * Math.sin(k / plan.fuse / 5 * Math.PI * 2), 0);
        for (let s = plan.fuse - 1; s > 0; s--) add(-s, 'beep', s > 5 ? 0.2 : 0.56 - 0.05 * s, s > 5 ? pitch(-3) : pitch(5 - s));
        add(-0.85, 'launch2', 0.34);
        add(0, 'go', 0.42);
        // 由南到北：每 8 站一組往上爬，下一組從高一階開始；每組最後一站是大發的
        scene.stations.forEach((s, i) => {
            const group = Math.floor(i / 8), k = i % 8, near = k === 7, p = panOf(s), lift = 0.62 + 0.3 * i / scene.stations.length;
            add(s.at, VOICE[s.level] || 'good', (0.3 + 0.012 * k) * lift, pitch(CLIMB[group % 3][k] - 4 + Math.floor(group * 0.4)), p, 0.25);
            add(s.at, near ? `blast${group % 2}` : 'pop', (near ? 0.62 : 0.2 + r() * 0.1) * lift, 0.85 + r() * 0.35, p, 0.15);
            if (near) add(s.at + 0.1, `glitter${group % 2}`, 0.2, pitch(group % 3), p, 0.35);
            if (k === 5) add(s.at + 0.02, `launch${group % 2}`, 0.2, 0.9 + r() * 0.25, p, 0.1);
        });
        // 齊放：小發連環爆，大煙火壓在上面，每一發的火星都再高一點
        scene.stations.forEach((s, i) => { if (i % 5 === 0) add(s.volley, 'pop', 0.4, 0.8 + r() * 0.5, panOf(s)); });
        scene.big.forEach((g, i) => {
            const p = g.tip ? 0 : (g.x - 0.5) * 1.3;
            add(g.at, 'big', 1.15, 0.9 + 0.05 * i, p, 0.2);
            add(g.at + 0.12, `glitter${i % 2}`, 0.42, pitch(i), -p, 0.4);
            if (i > 0) add(g.at - 0.45, `launch${i % 2}`, 0.26, 1 + 0.06 * i, p, 0.1);
        });
        // 排出年份：像結算分數，愈數愈高；排好的瞬間放過關小調
        const m = plan.morph, count = 42;
        for (let k = 0; k < count; k++) add(m + 0.1 + k * 0.075, 'tally', 0.3 + 0.12 * k / count, pitch(Math.floor(k / 4) - 5), k % 2 ? 0.2 : -0.2, 0.15);
        add(m + 3.35, 'fanfare', 0.62, 1, 0, 0.2);
        add(m + 3.35 + BEAT * 11, 'blast0', 0.4, 0.9);
        add(m + 3.35 + BEAT * 12, 'glitter0', 0.24, 1, 0.3, 0.4);
        return list.sort((a, b) => a.t - b.t);
    }

    // 安可第 k 發：咻、碰、亮晶晶，三發一組往上爬
    function encoreCues(k, t, s) {
        const r = rng(8000 + k), pan = panOf(s), big = k % 6 === 5, step = k % 6;
        return [
            { t: t - 0.42, buf: `launch${k % 2}`, gain: 0.2, rate: 0.9 + r() * 0.25, pan, wet: 0.1 },
            { t, buf: big ? 'big' : k % 3 === 2 ? 'blast1' : 'pop', gain: big ? 0.7 : 0.42, rate: 0.85 + r() * 0.3, pan, wet: 0.2 },
            { t, buf: VOICE[s.level] || 'good', gain: 0.32, rate: pitch(step - 1), pan, wet: 0.35 },
            { t: t + 0.1, buf: `glitter${k % 2}`, gain: big ? 0.3 : 0.14, rate: pitch(step % 3), pan: -pan, wet: 0.4 }
        ];
    }

    // ---------- 播放 ----------
    // ctx 也可以是 OfflineAudioContext；sliced 時分段算，不卡住畫面
    const MASTER = 0.85;
    function makeRig(ctx, sliced = false) {
        const bank = {}, master = ctx.createGain(), wet = ctx.createGain(), delay = ctx.createDelay(1), back = ctx.createGain(), soft = ctx.createWaveShaper(), curve = new Float32Array(2049);
        master.gain.value = MASTER;
        // 回音：老遊戲機那種短短的「答、答、答」
        delay.delayTime.value = 0.17;
        back.gain.value = 0.35;
        wet.connect(delay).connect(master);
        delay.connect(back).connect(delay);
        // 很多聲音疊在一起時用柔性曲線收在 0.92 以內，不破音
        for (let i = 0; i < curve.length; i++) curve[i] = 0.92 * Math.tanh((i / 1024 - 1) * 1.25);
        soft.curve = curve;
        master.connect(soft).connect(ctx.destination);
        const steps = RECIPES.map(([name, build]) => () => { const x = build(), b = ctx.createBuffer(1, x.length, RATE); b.copyToChannel(x, 0); bank[name] = b; });
        if (!sliced) steps.forEach(f => f());
        else (function next() { const f = steps.shift(); if (f) { f(); setTimeout(next, 0); } })();
        return { ctx, bank, master, wet };
    }

    function play(rig, cue, when) {
        const { ctx } = rig, b = rig.bank[cue.buf];
        if (!b) return;   // 還沒算好：這一聲略過
        const src = ctx.createBufferSource(), g = ctx.createGain(), w = ctx.createGain();
        src.buffer = b;
        src.playbackRate.value = cue.rate;
        g.gain.value = cue.gain;
        w.gain.value = cue.wet;
        let node = src.connect(g);
        if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = cue.pan; node = node.connect(p); }
        node.connect(rig.master);
        node.connect(w).connect(rig.wet);
        src.start(Math.max(0, when));
    }

    return { makeRig, play, cues, encoreCues, _test: { RATE, RECIPES, MASTER } };
})();
