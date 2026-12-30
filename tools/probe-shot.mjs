import { writeFile, mkdir } from 'node:fs/promises';
import { launchBrowser } from '../tests/lib/cdp.mjs';
import { startServer } from '../tests/lib/server.mjs';
await mkdir('out', { recursive: true });
const server = await startServer('.'), browser = await launchBrowser(), page = await browser.newPage();
const shot = async n => writeFile(`out/${n}.png`, await page.screenshot());
const size = (width, height, mobile) => page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
const wait = ms => new Promise(r => setTimeout(r, ms));
await size(1366, 768, false);
await page.goto(server.url + '#fireworks');
await page.waitFor(`document.querySelectorAll('#nyi .nyi-list li').length > 10`);
for (const [n, w, h, m] of [['pc', 1366, 768, false], ['phone', 390, 844, true]]) {
    await size(w, h, m);
    await page.evaluate(`NewYearImpact.hide(); NewYearImpact.state.focus = null; NewYearImpact.open('now'); true`); await wait(600);
    await page.evaluate(`(() => { document.querySelector('.nyi-play').click(); const r = document.querySelector('.nyi-bar input'); r.value = 265; r.dispatchEvent(new Event('input')); return true; })()`); await wait(3500); await shot(`${n}-now`);
    await page.evaluate(`NewYearImpact.focus('t101'); true`); await wait(3500); await shot(`${n}-101`);
    await page.evaluate(`NewYearImpact.show('past'); true`); await wait(3500); await shot(`${n}-past`);
    await page.evaluate(`NewYearImpact.show('how'); true`); await wait(1500); await shot(`${n}-how`);
}
await page.evaluate(`NewYearImpact.hide(); true`); await wait(1500); await shot('phone-entry');
await browser.close(); await server.close();
console.log(page.errors);
