// 私人預覽頁：四個模擬地點都按一次，確認打得開
import { mkdir, writeFile } from 'node:fs/promises';
import { startServer } from './site/tests/lib/server.mjs';
import { launchBrowser } from './site/tests/lib/cdp.mjs';
await mkdir('shots', { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));
const server = await startServer('preview'), b = await launchBrowser(), p = await b.newPage();
await p.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await p.goto(server.url);
await wait(500);
await writeFile('shots/preview-page.png', await p.screenshot());
for (let i = 0; i < 4; i++) {
    await p.evaluate(`document.querySelector('.ac-dialog[open]')?.close(); document.querySelectorAll('.try button')[${i}].click(); true`);
    await wait(900);
    console.log('RESULT', JSON.stringify(await p.evaluate(`({ t: document.querySelector('.ac-dialog h2').textContent, c: [...document.querySelectorAll('.ac-choices button')].map(b => b.innerText.replace(/\\s+/g, ' ')), k: document.querySelector('.ac-caution')?.textContent, d: !!document.querySelector('.ac-dialog .ac-dial') })`)));
    if (i === 0) await writeFile('shots/preview-near.png', await p.screenshot());
}
console.log('RESULT errors', JSON.stringify(p.errors));
await b.close(); await server.close(); process.exit(0);
