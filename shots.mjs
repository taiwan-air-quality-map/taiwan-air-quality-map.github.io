// 全國版：用真實資料截幾站的手機畫面
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer } from './site/tests/lib/server.mjs';
import { launchBrowser } from './site/tests/lib/cdp.mjs';
await mkdir('shots', { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const server = await startServer('site'), b = await launchBrowser(), p = await b.newPage();
const size = (w, h, mobile = true) => p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
const shot = async n => { await writeFile(`shots/${n}.png`, await p.screenshot()); console.log(n); };
await size(390, 844);
await p.goto(server.url);
await p.evaluate(`document.getElementById('auto-play-check').checked = false; closeStartModal(); true`);
await p.waitFor(`nationalMarkers.has('moenv-54')`);
for (const [n, id, season] of [['zuoying', 54, 'winter'], ['zhongming', 31, 'winter'], ['xindian', 4, 'spring'], ['lugu', 203, 'winter'], ['pingzhen', 20, 'winter']]) {
    await p.evaluate(`(() => { const m = nationalMarkers.get('moenv-${id}'); map.setView(m.getLatLng(), 12, { animate: false }); m.openPopup(); })()`);
    await p.waitFor(`!!document.querySelector('.ac-open')`);
    await wait(1500);
    if (n === 'xindian') await shot('popup');
    await p.evaluate(`document.querySelector('.ac-open').click(); true`);
    await p.waitFor(`!!document.querySelector('.ac-dialog .ac-dial')`);
    await p.evaluate(`document.querySelector('[data-season=${season}]').click(); document.querySelector('.ac-dialog').scrollTop = 0; true`);
    await wait(300); await shot(n);
    await p.evaluate(`document.querySelector('.ac-close').click(); map.closePopup(); true`);
}
console.log('errors', JSON.stringify(p.errors));
await b.close(); await server.close(); process.exit(0);
// Wed Dec 30 15:37:41 UTC 2026
// Wed Dec 30 15:44:53 UTC 2026
