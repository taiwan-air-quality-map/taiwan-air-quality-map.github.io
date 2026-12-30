// 定位後打開最近的空氣時鐘：用真實資料截手機畫面
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer } from './site/tests/lib/server.mjs';
import { launchBrowser } from './site/tests/lib/cdp.mjs';
await mkdir('shots', { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const server = await startServer('site'), b = await launchBrowser(), p = await b.newPage();
const size = (w, h, mobile = true) => p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
const shot = async n => { await writeFile(`shots/near-${n}.png`, await p.screenshot()); console.log(n); };
await size(390, 844);
await p.goto(server.url);
await p.evaluate(`document.getElementById('auto-play-check').checked = false; closeStartModal(); true`);
await p.waitFor(`nationalMarkers.has('moenv-54')`);
await wait(2000);
await p.evaluate(`document.getElementById('clock-near').scrollIntoView({ block: 'center' }); true`);
await wait(300); await shot('panel');
await p.conn.send('Browser.grantPermissions', { permissions: ['geolocation'] });
const go = async (n, latitude, longitude, accuracy) => {
    await p.send('Emulation.setGeolocationOverride', { latitude, longitude, accuracy });
    await p.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); LOCATE.attempts.forEach(a => { a.maximumAge = 0; }); document.getElementById('clock-near').click(); true`);
    await p.waitFor(`!!document.querySelector('.ac-dialog .ac-dial')`, { timeout: 15000 });
    await wait(400); await shot(n);
};
await go('kaohsiung', 22.655, 120.31, 30);
await go('coarse', 23.75, 120.95, 3200);
await p.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); window.scrollTo(0, 0); document.getElementById('locate-btn').click(); true`);
await wait(4000); await shot('popup');
console.log('errors', JSON.stringify(p.errors));
await b.close(); await server.close(); process.exit(0);
