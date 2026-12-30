import { writeFile } from 'node:fs/promises';
const out = {};
for (const q of ['橫山站 大園區 桃園市','新竹縣政府','水湳中央公園 臺中','膨鼠森林公園 斗六','宜蘭運動公園','羅東中山公園','東大門 花蓮市','臺東 國際地標','石雕公園 金門','基隆 虎仔山','義大世界購物廣場','劍湖山世界','麗寶樂園 后里','六福村主題遊樂園','水社碼頭','伊達邵碼頭','夢時代購物中心 高雄','台北101','淡水海關碼頭','淡水漁人碼頭']) {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=3&countrycodes=tw&accept-language=zh-TW&q=${encodeURIComponent(q)}`, { headers: { 'User-Agent': 'taiwan-air-quality-map one-off lookup' } });
    out[q] = r.ok ? (await r.json()).map(x => [x.lat, x.lon, x.display_name.slice(0, 60)]) : r.status;
    await new Promise(s => setTimeout(s, 1200));
}
await writeFile('out/osm.json', JSON.stringify(out, null, 1));
