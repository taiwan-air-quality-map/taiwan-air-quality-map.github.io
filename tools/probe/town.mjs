import { writeFile } from 'node:fs/promises';
import { downloadJson, restUrl } from '../lib/cwa.mjs';
const ids = Array.from({ length: 22 }, (_, i) => `F-D0047-${String(1 + 4 * i).padStart(3, '0')}`);
const raws = [];
for (let i = 0; i < 22; i += 5) raws.push(await downloadJson(restUrl('F-D0047-093', `&locationId=${ids.slice(i, i + 5).join(',')}&ElementName=${encodeURIComponent('風速')},${encodeURIComponent('風向')}`)));
await writeFile('out/town-wind.json', JSON.stringify(raws));
