// Bundle an offline route atlas from chart.mjs output. Nothing in the atlas starts SILENCE.
import os from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
os.setPriority(0, 19);
const [tag, ...seeds] = process.argv.slice(2);
if (!tag || !/^[a-z0-9_-]+$/i.test(tag) || !seeds.length || seeds.some(s => !/^\d+$/.test(s))) {
  throw new Error('Usage: node tools/playtest/atlas.mjs tag seed [seed ...]');
}
const base = new URL('../../work/map/', import.meta.url);
const png = name => 'data:image/png;base64,' + readFileSync(new URL(name + '.png', base)).toString('base64');
const data = seeds.map(s => {
  const name = s + '-' + tag;
  const chart = JSON.parse(readFileSync(new URL(name + '-chart.json', base)));
  return { ...chart, map: png(name + '-paper'), sites: png(name + '-sites'), prev: chart.before && png(s + '-' + chart.early + '-paper') };
});
const template = readFileSync(new URL('atlas.html', import.meta.url), 'utf8');
const html = template.replace('/*SURVEY_DATA*/[]', () => JSON.stringify(data).replaceAll('<', '\\u003c'));
const output = new URL('silence-atlas.html', base);
writeFileSync(output, html);
console.log(decodeURI(output.pathname), data.length, 'islands', (html.length / 1048576).toFixed(1), 'MiB');
