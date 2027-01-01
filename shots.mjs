// 上線後核對公開網站：定位、幾個測站的時鐘，和 repo 裡的資料檔逐字比對
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { launchBrowser } from './site/tests/lib/cdp.mjs';
await mkdir('shots', { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms)), URL0 = 'https://taiwan-air-quality-map.github.io/';
const b = await launchBrowser(), p = await b.newPage();
await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await p.goto(URL0);
await p.waitFor(`typeof nationalMarkers !== 'undefined' && nationalMarkers.has('moenv-54')`, { timeout: 40000 });
await p.evaluate(`document.getElementById('auto-play-check') && (document.getElementById('auto-play-check').checked = false); closeStartModal(); true`);
console.log('RESULT title', await p.evaluate('document.title'));
const { stations } = JSON.parse(await readFile('site/air-clock/index.json', 'utf8'));
let same = 0; const diff = [];
for (const s of stations) { const live = await (await fetch(`${URL0}air-clock/${s.id}.json`)).text(), mine = await readFile(`site/air-clock/${s.id}.json`, 'utf8'); if (live.trim() === mine.trim()) same++; else diff.push(s.name); }
console.log('RESULT files same', same, 'of', stations.length, diff.join());
await wait(1500);
await p.evaluate(`document.getElementById('clock-near').scrollIntoView({ block: 'center' }); true`); await wait(400);
await writeFile('shots/live-panel.png', await p.screenshot());
await p.conn.send('Browser.grantPermissions', { permissions: ['geolocation'] });
const state = `(() => { const d = document.querySelector('.ac-dialog'); return { t: d?.querySelector('h2').textContent, c: [...d.querySelectorAll('.ac-choices button')].map(x => x.innerText.replace(/\\s+/g, ' ')), h: d.querySelector('.ac-head')?.textContent, s: d.querySelector('.ac-sub')?.textContent, n: d.querySelector('.ac-caution')?.textContent }; })()`;
for (const [n, latitude, longitude] of [['kaohsiung', 22.6565, 120.2866], ['taipei', 25.0478, 121.517], ['yushan', 23.47, 120.96], ['lanyu', 22.05, 121.54]]) {
    await p.send('Emulation.setGeolocationOverride', { latitude, longitude, accuracy: 30 });
    await p.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); LOCATE.attempts.forEach(a => { a.maximumAge = 0; }); document.getElementById('clock-near').click(); true`);
    await wait(3000);
    console.log('RESULT', n, JSON.stringify(await p.evaluate(state)), n === 'lanyu' ? await p.evaluate(`document.querySelector('.ac-status')?.textContent`) : '');
    if (n === 'kaohsiung') await writeFile('shots/live-near.png', await p.screenshot());
}
for (const [id, name] of [['54', '左營'], ['31', '忠明'], ['203', '鹿谷']]) {
    await p.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); window.scrollTo(0, 0); map.closePopup(); { const m = nationalMarkers.get('moenv-${id}'); map.setView(m.getLatLng(), 12, { animate: false }); m.openPopup(); } true`);
    await p.waitFor(`!!document.querySelector('.ac-open')`, { timeout: 15000 }); await wait(2000);
    if (id === '54') await writeFile('shots/live-popup.png', await p.screenshot());
    await p.evaluate(`document.querySelector('.ac-open').click(); true`); await wait(1500);
    console.log('RESULT', name, JSON.stringify(await p.evaluate(state)));
}
console.log('RESULT errors', JSON.stringify(p.errors).slice(0, 800));
await b.close(); process.exit(0);
