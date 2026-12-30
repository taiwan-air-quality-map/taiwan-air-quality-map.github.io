// 煙火秀的聲音 (newyear.js 使用，預設關閉)。只有現場聲，沒有旋律，全部即時合成、不下載音檔。
//
// 兩層：
//   1. bank()：把爆炸、劈啪、升空哨音、引信、掌聲各算成幾段短音 (純運算，不需要瀏覽器，也能離線算)
//   2. cues()：依煙火秀的時間表排出「幾秒、放哪一段、多大聲、多遠、左右」
// 引信和掌聲是頭尾淡入淡出的短片段，每隔半段接一次就連續，中途才開聲音也接得上。

const NewYearSound = (() => {
    const RATE = 32000;           // 合成用的取樣率；瀏覽器播放時自動轉換
    const FUSE_STEP = 0.5, CLAP_STEP = 0.6;
    const TAU = Math.PI * 2;

    function rng(seed) {
        let a = seed >>> 0;
        return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    }
    const lowpass = (f, rate = RATE) => 1 - Math.exp(-TAU * f / rate);   // 一階低通的係數

    function normalize(x, peak = 0.95) {
        let m = 0;
        for (const v of x) m = Math.max(m, Math.abs(v));
        if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
        return x;
    }

    // 爆炸：一瞬間的脆響 → 頻率快速往下掉的轟聲 → 建築物之間的幾次回聲
    // 低音加飽和，產生的泛音讓手機小喇叭也聽得出重量
    function boom(seed, weight) {
        const r = rng(seed), n = Math.floor((1.6 + 1.2 * weight) * RATE), dry = new Float32Array(n);
        let l1 = 0, l2 = 0, brown = 0, ph = 0;
        const f0 = 150 - 60 * weight + r() * 30, bright = 7500 - 2500 * weight, fall = 0.05 + 0.07 * weight;
        for (let i = 0; i < n; i++) {
            const t = i / RATE, w = r() * 2 - 1;
            const cut = lowpass(180 + bright * Math.exp(-t / fall) + 900 * Math.exp(-t / 0.4));
            l1 += (w - l1) * cut;
            l2 += (l1 - l2) * cut;
            brown = brown * 0.996 + w * 0.06;
            ph += TAU * (38 + f0 * Math.exp(-t / 0.055)) / RATE;
            const rise = Math.min(1, t / 0.0012);
            const body = l2 * (2.6 * Math.exp(-t / 0.09) + 1.5 * Math.exp(-t / (0.22 + 0.25 * weight)) + 0.5 * Math.exp(-t / 0.8));
            const thump = Math.sin(ph) * (0.45 + 0.35 * weight) * Math.exp(-t / (0.12 + 0.1 * weight));
            const rumble = brown * 0.3 * weight * Math.exp(-t / 0.7) * Math.min(1, t / 0.05);
            dry[i] = rise * Math.tanh(2 * (1.35 * body + thump + rumble) + 1.6 * w * Math.exp(-t / 0.0035));
        }
        const out = Float32Array.from(dry);
        for (const [d, g, f] of [[0.09 + r() * 0.05, 0.3, 2400], [0.19 + r() * 0.08, 0.24, 1500], [0.36 + r() * 0.12, 0.17, 900], [0.6 + r() * 0.2, 0.1, 600]]) {
            const off = Math.floor(d * RATE), k = lowpass(f);
            let y = 0;
            for (let i = off; i < n; i++) { y += (dry[i - off] - y) * k; out[i] += y * g * (0.5 + weight); }
        }
        const tail = Math.floor(0.25 * RATE);
        for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
        return normalize(out);
    }

    // 劈啪：幾百個各自不同音高的小爆點，先密後疏
    function crackle(seed, sec, count) {
        const r = rng(seed), n = Math.floor(sec * RATE), out = new Float32Array(n);
        for (let k = 0; k < count; k++) {
            const at = Math.floor((0.02 + 0.93 * r() ** 1.5) * n), len = Math.floor((0.002 + r() * 0.007) * RATE);
            const f = 1800 + r() * 5200, a = (0.12 + r() ** 4) * (1 - 0.75 * at / n), dec = len / 4.5;
            for (let i = 0; i < len && at + i < n; i++) out[at + i] += a * Math.exp(-i / dec) * (0.55 * Math.sin(TAU * f * i / RATE) + 0.7 * (r() * 2 - 1));
        }
        return normalize(out, 0.9);
    }

    // 升空哨音「咻」：帶氣音、音高往上又稍微回落
    function whistle(seed) {
        const r = rng(seed), n = Math.floor(1.05 * RATE), out = new Float32Array(n), base = 850 + r() * 350, top = 1500 + r() * 900;
        let ph = 0, l = 0, wob = 0;
        for (let i = 0; i < n; i++) {
            const k = i / n, w = r() * 2 - 1;
            wob += (w - wob) * 0.004;
            ph += TAU * (base + top * Math.sin(k * 1.9) ** 1.4 + wob * 1800 + 14 * Math.sin(TAU * 11 * i / RATE)) / RATE;
            l += (w - l) * lowpass(2200 + 3500 * k);
            out[i] = Math.min(1, k / 0.12) * (1 - k) ** 0.8 * (0.42 * Math.sin(ph) + 0.12 * Math.sin(2 * ph) + 0.5 * l);
        }
        return normalize(out, 0.9);
    }

    // 引信：嘶嘶聲加零星火星，頭尾淡入淡出
    function fuse(seed) {
        const r = rng(seed), n = Math.floor(FUSE_STEP * 2 * RATE), out = new Float32Array(n);
        let lo = 0, am = 0.6, pop = 0;
        for (let i = 0; i < n; i++) {
            const w = r() * 2 - 1;
            lo += (w - lo) * lowpass(2600);
            am += ((r() < 0.5 ? 0.25 : 1) - am) * 0.006;
            if (r() < 55 / RATE) pop = 0.8 + r();
            pop *= 0.985;
            out[i] = ((w - lo) * 0.32 * am + (w - lo) * pop) * Math.sin(Math.PI * i / n) ** 2;
        }
        return normalize(out, 0.8);
    }

    // 掌聲：很多人各拍各的，每一下是短促的中頻雜訊
    function applause(seed) {
        const r = rng(seed), n = Math.floor(CLAP_STEP * 2 * RATE), out = new Float32Array(n + 2000);
        for (let k = 0; k < 420; k++) {
            const at = Math.floor(r() * n), f = lowpass(1500 + r() * 2600), h = lowpass(450 + r() * 500), a = 0.15 + r() ** 3, dec = (0.004 + r() * 0.007) * RATE;
            let x = 0, y = 0;
            for (let i = 0; i < 1100; i++) { const w = r() * 2 - 1; x += (w - x) * f; y += (x - y) * h; out[at + i] += (x - y) * a * Math.exp(-i / dec); }
        }
        const cut = out.slice(0, n);
        for (let i = 0; i < n; i++) cut[i] *= Math.sin(Math.PI * i / n) ** 2;
        return normalize(cut, 0.8);
    }

    // 逐段算，每段之間可以讓出時間給畫面 (每段在電腦上約 10～40 毫秒)
    const RECIPES = [
        ['fuse0', () => fuse(11)], ['fuse1', () => fuse(12)],
        ['near0', () => boom(21, 1)], ['near1', () => boom(22, 0.85)], ['near2', () => boom(23, 0.95)],
        ['mid0', () => boom(31, 0.45)], ['mid1', () => boom(32, 0.55)], ['mid2', () => boom(33, 0.35)],
        ['pop0', () => boom(41, 0.05)], ['pop1', () => boom(42, 0.15)],
        ['crackle0', () => crackle(51, 2.2, 420)], ['crackle1', () => crackle(52, 1.7, 260)], ['crackle2', () => crackle(53, 2.8, 640)],
        ['whistle0', () => whistle(61)], ['whistle1', () => whistle(62)], ['whistle2', () => whistle(63)],
        ['clap0', () => applause(71)], ['clap1', () => applause(72)]
    ];

    // 殘響：戶外的開闊感，前段有幾道明顯反射
    // 殘響的取樣率一定要和播放的裝置相同 (手機多半是 48000)，瀏覽器不會幫忙轉
    function reverb(channel, rate) {
        const r = rng(90 + channel), n = Math.floor(2.6 * rate), out = new Float32Array(n);
        let l = 0;
        for (let i = 0; i < n; i++) { const t = i / rate; l += ((r() * 2 - 1) - l) * lowpass(5200 * Math.exp(-t * 1.3) + 500, rate); out[i] = l * Math.exp(-t * 2.3) * Math.min(1, t / 0.02); }
        let e = 0;
        for (const v of out) e += v * v;
        const k = 1 / Math.sqrt(e);
        for (let i = 0; i < n; i++) out[i] *= k;
        return out;
    }

    // ---------- 時間表 ----------
    // 每個 cue：{ t 秒, buf 哪一段, gain, rate 播放速度 (也改變音高), pan 左右, cut 低通 Hz (愈低愈遠), wet 殘響 }
    const pick = (r, name, n) => name + Math.floor(r() * n);

    // dist 0 近～1 遠：愈遠愈小聲、愈悶、殘響愈多，聲音也晚一點到
    function shot(list, r, t, size, dist, pan, sparkle) {
        const buf = size > 0.75 ? pick(r, 'near', 3) : size > 0.35 ? pick(r, 'mid', 3) : pick(r, 'pop', 2);
        list.push({ t: t + dist * 0.16, buf, gain: (0.12 + 0.88 * size ** 1.4) * (1 - 0.72 * dist), rate: 0.84 + r() * 0.36, pan, cut: 14000 * (1 - dist) ** 2 + 700, wet: 0.2 + 0.45 * dist });
        if (sparkle > 0) list.push({ t: t + dist * 0.16 + 0.22 + r() * 0.2, buf: pick(r, 'crackle', 3), gain: 0.5 * sparkle * (1 - 0.6 * dist), rate: 0.85 + r() * 0.4, pan, cut: 0, wet: 0.35 });
    }

    // plan：煙火秀的時間 { fuse, morph, encore } (秒)
    function cues(scene, plan) {
        const list = [], r = rng(2027), n = scene.stations.length, pan = s => Math.max(-0.75, Math.min(0.75, (s.lng - 120.7) * 0.6));
        // 倒數：引信愈燒愈響；最後 5 秒每秒一聲悶響，愈來愈重
        for (let k = 0; k * FUSE_STEP < plan.fuse; k++) {
            const t = -plan.fuse + k * FUSE_STEP;
            list.push({ t: t - FUSE_STEP / 2, buf: `fuse${k % 2}`, gain: 0.3 + 0.4 * (k * FUSE_STEP / plan.fuse) ** 2, rate: 1, pan: -0.4 * Math.sin(k * FUSE_STEP / plan.fuse * TAU), cut: 0, wet: 0.08 });
        }
        for (let s = 1; s < plan.fuse; s++) list.push({ t: -s, buf: 'mid2', gain: s <= 5 ? 0.62 - 0.07 * s : 0.16, rate: 0.72, pan: 0, cut: s <= 5 ? 1500 : 900, wet: 0.35 });
        list.push({ t: -1.0, buf: 'whistle1', gain: 0.3, rate: 1.02, pan: 0, cut: 0, wet: 0.3 });
        // 由南到北：有近有遠，愈往北愈密集、愈大聲；每隔幾發來一次近的
        let sinceNear = 0;
        scene.stations.forEach((s, i) => {
            const k = i / Math.max(1, n - 1), near = ++sinceNear >= 5 + Math.floor(r() * 4), lift = 0.6 + 0.4 * k;
            if (near) {
                sinceNear = 0;
                list.push({ t: s.at - 0.95, buf: pick(r, 'whistle', 3), gain: 0.13 + r() * 0.1, rate: 0.9 + r() * 0.3, pan: pan(s), cut: 0, wet: 0.4 });
            }
            const from = list.length;
            shot(list, r, s.at + r() * 0.07, near ? 0.8 + r() * 0.2 : 0.1 + r() * 0.55, near ? 0.1 + r() * 0.15 : 0.35 + r() * 0.5, pan(s), s.kind === 'willow' ? 0.35 + r() * 0.3 : near ? 0.5 : r() < 0.25 ? 0.25 : 0);
            for (let j = from; j < list.length; j++) list[j].gain *= lift;
        });
        // 齊放：每三站一發當底，大煙火壓在上面
        scene.stations.forEach((s, i) => { if (i % 3 === 0) shot(list, r, s.volley + r() * 0.15, 0.3 + r() * 0.4, 0.3 + r() * 0.3, pan(s), r() < 0.5 ? 0.45 : 0); });
        scene.big.forEach((g, i) => {
            const p = g.tip ? 0 : (g.x - 0.5) * 1.3;
            shot(list, r, g.at, 1, 0, p, 0.9);
            list.push({ t: g.at + 0.02, buf: `near${(i + 1) % 3}`, gain: 0.55, rate: 0.7, pan: -p * 0.5, cut: 2500, wet: 0.5 });   // 疊一層低的，加重量
            if (i > 0) list.push({ t: g.at - 0.9, buf: `whistle${i % 3}`, gain: 0.16, rate: 1.05 + 0.06 * i, pan: p, cut: 0, wet: 0.35 });
        });
        // 排出年份：掌聲響起，金色火星沙沙落下，排好的瞬間補一聲大的
        const m = plan.morph;
        for (let k = 0; k < 14; k++) {
            const x = (k + 0.5) / 14;
            list.push({ t: m - 0.2 + k * CLAP_STEP, buf: `clap${k % 2}`, gain: 0.8 * Math.min(1, x / 0.2) * Math.min(1, (1 - x) / 0.55), rate: 1, pan: k % 2 ? 0.15 : -0.15, cut: 0, wet: 0.3 });
        }
        for (let k = 0; k < 7; k++) list.push({ t: m + 0.1 + k * 0.5, buf: pick(r, 'crackle', 3), gain: 0.2 + r() * 0.12, rate: 1 + r() * 0.4, pan: r() * 1.2 - 0.6, cut: 0, wet: 0.45 });
        shot(list, r, m + 3.45, 1, 0.12, 0, 0.8);
        // 遠方零星的煙火，把空檔補滿
        for (let t = 1.5; t < plan.encore; t += 1.1 + r() * 1.3) shot(list, r, t, 0.4 + r() * 0.3, 0.86 + r() * 0.08, r() * 1.4 - 0.7, 0);
        return list.sort((a, b) => a.t - b.t);
    }

    // 安可第 k 發：大小、遠近、有沒有劈啪都不同，每發後面偶爾跟一兩聲遠的
    function encoreCues(k, t, s) {
        const list = [], r = rng(8000 + k), pan = Math.max(-0.75, Math.min(0.75, (s.lng - 120.7) * 0.6));
        const near = k % 5 === 3;
        if (near) list.push({ t: t - 0.95, buf: pick(r, 'whistle', 3), gain: 0.15, rate: 0.9 + r() * 0.3, pan, cut: 0, wet: 0.4 });
        shot(list, r, t, near ? 0.9 : 0.2 + r() * 0.5, near ? 0.15 : 0.35 + r() * 0.35, pan, r() < 0.6 ? 0.45 : 0);
        for (let j = 0; j < 2; j++) if (r() < 0.6) shot(list, r, t + 0.25 + r() * 0.9, 0.3 + r() * 0.3, 0.8 + r() * 0.12, r() * 1.4 - 0.7, 0);
        return list;
    }

    // ---------- 播放 ----------
    // ctx 也可以是 OfflineAudioContext；sliced 時分段算，不卡住畫面
    function makeRig(ctx, sliced = false) {
        const bank = {}, toBuffer = (chans, rate = RATE) => { const b = ctx.createBuffer(chans.length, chans[0].length, rate); chans.forEach((c, i) => b.copyToChannel(c, i)); return b; };
        const master = ctx.createGain(), limit = ctx.createDynamicsCompressor(), soft = ctx.createWaveShaper(), wet = ctx.createConvolver(), curve = new Float32Array(2049);
        master.gain.value = MASTER;
        limit.threshold.value = -10; limit.ratio.value = 3; limit.knee.value = 10; limit.attack.value = 0.005; limit.release.value = 0.22;
        // 壓縮器來不及壓住爆開的瞬間：最後用柔性曲線收在 0.92 以內，不破音
        for (let i = 0; i < curve.length; i++) curve[i] = 0.92 * Math.tanh((i / 1024 - 1) * 1.25);
        soft.curve = curve;
        wet.normalize = false;
        wet.buffer = toBuffer([reverb(0, ctx.sampleRate), reverb(1, ctx.sampleRate)], ctx.sampleRate);
        wet.connect(master);
        master.connect(limit).connect(soft).connect(ctx.destination);
        const steps = RECIPES.map(([name, make]) => () => { bank[name] = toBuffer([make()]); });
        if (!sliced) steps.forEach(f => f());
        else (function next() { const f = steps.shift(); if (f) { f(); setTimeout(next, 0); } })();
        return { ctx, bank, master, wet };
    }
    const MASTER = 0.62;

    function play(rig, cue, when) {
        const { ctx } = rig, b = rig.bank[cue.buf];
        if (!b) return;   // 還沒算好：這一聲略過
        const src = ctx.createBufferSource(), g = ctx.createGain(), w = ctx.createGain();
        src.buffer = b;
        src.playbackRate.value = cue.rate;
        g.gain.value = cue.gain;
        w.gain.value = cue.wet;
        let node = src;
        if (cue.cut > 0) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.min(cue.cut, ctx.sampleRate / 2.2); f.Q.value = 0.3; node.connect(f); node = f; }
        node = node.connect(g);
        if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = cue.pan; node = node.connect(p); }
        node.connect(rig.master);
        node.connect(w).connect(rig.wet);
        src.start(Math.max(0, when));
    }

    return { makeRig, play, cues, encoreCues, _test: { RATE, RECIPES, reverb, MASTER } };
})();
