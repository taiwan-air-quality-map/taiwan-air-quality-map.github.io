// 改版文章圖 4：提示、說明頁、圖例（公開網站 v3.22.0）
import { mkdir, writeFile } from 'node:fs/promises';
import { launchBrowser } from './site/tests/lib/cdp.mjs';
await mkdir('shots', { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await launchBrowser(), p = await b.newPage();
await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
const shot = async n => { await writeFile(`shots/x-${n}.png`, await p.screenshot()); };
await p.goto('https://taiwan-air-quality-map.github.io/');
await p.waitFor(`typeof nationalMarkers !== 'undefined' && nationalMarkers.has('moenv-54')`, { timeout: 40000 });
await p.evaluate(`closeStartModal(); true`); await wait(2500);
await p.evaluate(`document.querySelector('.map-floating-legend > *').click(); true`); await wait(500); await shot('legend');
console.log('RESULT legend', JSON.stringify(await p.evaluate(`document.querySelector('.map-floating-legend').innerText`)), await p.evaluate('document.title'), await p.evaluate(`document.getElementById('auto-play-check').checked`));
await p.evaluate(`[...document.querySelectorAll('button')].find(x => x.innerText.trim() === '?').click(); true`); await wait(700); await shot('help');
console.log('RESULT help', JSON.stringify(await p.evaluate(`document.querySelector('dialog[open], [role=dialog]')?.innerText`)), JSON.stringify(p.errors));
await b.close(); process.exit(0);
