import { writeFile, readFile } from 'node:fs/promises';
import { launchBrowser } from './lib/cdp.mjs'; import { startServer } from './lib/server.mjs'; import { ensureCdnCache, makeRouter, pagedApi, nationalApi } from './lib/routes.mjs';
const doc = JSON.parse(await readFile('tests/record-stations.json', 'utf8'));
await ensureCdnCache(); const server = await startServer(process.cwd()), browser = await launchBrowser(), page = await browser.newPage();
await page.setRouter(makeRouter(pagedApi([{ skip: 0, json: { value: [] } }]), nationalApi(doc))); await page.goto(server.url); await page.waitFor('national.recs.length > 80');
const b64 = await page.evaluate(`(async () => { const T = NewYearShow._test, rate = 44100, sec = 46, c = new OfflineAudioContext(2, rate * sec, rate), rig = NewYearSound.makeRig(c);
  for (const q of T.cuesBetween(T.buildScene(national.recs, 2027), -10.01, 35.9)) NewYearSound.play(rig, q, q.t + 10); const b = await c.startRendering(), l = b.getChannelData(0), r = b.getChannelData(1), o = new Int16Array(l.length * 2);
  for (let i = 0; i < l.length; i++) { o[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767; o[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
  const u = new Uint8Array(o.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); })()`);
await writeFile('sound.pcm', Buffer.from(b64, 'base64')); console.log('pcm', b64.length); await browser.close(); await server.close();
