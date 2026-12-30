import { writeFile, mkdir } from 'node:fs/promises';
import { launchBrowser } from '../tests/lib/cdp.mjs';
import { startServer } from '../tests/lib/server.mjs';
await mkdir('out', { recursive: true });
const server = await startServer('.'), browser = await launchBrowser();
const wait = ms => new Promise(r => setTimeout(r, ms));
const info = {};
for (const [n, width, height, mobile] of [['pc', 1366, 768, false], ['phone', 390, 844, true], ['small', 320, 568, true]]) {
    const page = await browser.newPage();
    await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    const shot = async s => writeFile(`out/${n}-${s}.png`, await page.screenshot());
    await page.goto(server.url);
    await page.evaluate(`localStorage.clear(); true`);
    await page.goto(server.url);
    await page.waitFor(`nationalLayer.getLayers().length > 50`, { timeout: 60000 });
    await page.evaluate(`document.querySelector('#modal .close-btn').click(); true`);
    if (n !== 'small') await page.waitFor(`stations.size > 4000`, { timeout: 150000 }).catch(() => {});
    await wait(3000); await shot('home');
    await page.evaluate(`(() => { const r = national.recs.filter(r => +r.aqi > 0 && r.level !== '異常').sort((a, b) => b.aqi - a.aqi)[0]; window.top1 = r.id; map.setView([r.lat, r.lng], 11, { animate: false }); return true; })()`);
    await wait(2500);
    await page.evaluate(`nationalMarkers.get(top1).openPopup(); true`); await wait(2500); await shot('popup');
    await page.evaluate(`map.closePopup(); document.getElementById('help-btn').click(); true`); await wait(600); await shot('help');
    await page.evaluate(`document.getElementById('help').close(); if (document.getElementById('legend-trigger').getAttribute('aria-expanded') === 'false') document.getElementById('legend-trigger').click(); true`); await wait(500); await shot('legend');
    info[n] = await page.evaluate(`({ sensors: stations.size, nat: national.recs.length, latest: national.latest, levels: Object.fromEntries(qualityLevels.map(l => [l, [...stations.values()].filter(r => r.level === l).length])), old: [35, 75, 150].map(b => [...stations.values()].filter(r => r.level !== '異常' && r.val <= b).length) })`);
    info[n].errors = page.errors;
    await page.close();
}
await writeFile('out/info.json', JSON.stringify(info, null, 1));
await browser.close(); await server.close();
