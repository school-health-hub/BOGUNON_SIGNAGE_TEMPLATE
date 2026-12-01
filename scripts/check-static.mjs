import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { Script } from 'node:vm';

const root = resolve('public');
const config = JSON.parse(await readFile('vercel.json', 'utf8'));
assert.equal(config.buildCommand, '');
assert.equal(config.outputDirectory, 'public');
for (const [route, destination] of [['/q', '/q/index.html'], ['/player', '/player/index.html']]) {
  assert.equal(config.rewrites.find((rule) => rule.source === route)?.destination, destination);
  const html = await readFile(root + destination, 'utf8');
  assert.match(html, /id="slide"/);
  for (const match of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) {
    const asset = resolve(root, '.' + match[1].split(/[?#]/, 1)[0]);
    assert.ok(asset.startsWith(root + sep));
    const file = await readFile(asset, 'utf8');
    if (asset.endsWith('.js')) new Script(file, { filename: asset });
  }
}
assert.equal(JSON.parse(await readFile(root + '/q/ping.json', 'utf8')).ok, true);
const jpg = await readFile(root + '/fixtures/card.jpg');
const png = await readFile(root + '/fixtures/card.png');
const webp = await readFile(root + '/fixtures/card.webp');
assert.equal(jpg.subarray(0, 3).toString('hex'), 'ffd8ff');
assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
assert.equal(webp.toString('ascii', 0, 4), 'RIFF');
assert.equal(webp.toString('ascii', 8, 12), 'WEBP');
assert.equal(webp.readUInt32LE(4) + 8, webp.length);
const admin = await readFile(root + '/admin/index.html', 'utf8');
for (const match of admin.matchAll(/(?:src|data-(?:api|studio|management))="(\/[^"?]+\.js)(?:\?[^"]*)?"/g)) {
  new Script(await readFile(root + match[1], 'utf8'), { filename: match[1] });
}
assert.equal(config.rewrites.find((rule) => rule.source === '/admin')?.destination, '/admin/index.html');
console.log('PASS: static routes, referenced assets, JavaScript syntax and fixture headers');
