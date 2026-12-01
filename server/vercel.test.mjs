import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import handler from '../api/signage.mjs';

test('Vercel rewrite routes nested API requests through the existing auth and CORS checks', async (t) => {
  const variables = {
    FIREBASE_WEB_CONFIG: JSON.stringify({ projectId: 'demo-signage-example',
      authDomain: 'demo-signage-example.firebaseapp.com', apiKey: 'fixture', appId: 'fixture' }),
  };
  for (const [key, value] of Object.entries(variables)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const host = 'http://127.0.0.1:' + server.address().port;
  const origin = host.replace('http:', 'https:');
  const get = (path, options) => fetch(host + path, { headers: { Origin: origin }, ...options });
  const player = '/api/signage?_signage_namespace=player&_signage_path=';
  const admin = '/api/signage?_signage_namespace=admin&_signage_path=devices';

  const preflight = await get(player + 'ack', { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.equal((await get(player + 'release&version=fixture')).status, 401);
  assert.equal((await get(player + 'media/fixture&v=fixture')).status, 401);
  assert.equal((await get(admin)).status, 401);
  assert.equal((await get('/api/player/release')).status, 401);
  assert.equal((await get(player + 'release', { headers: { Origin: 'https://unapproved.example' } })).status, 403);
  assert.equal((await get(player + 'release&_signage_namespace=admin')).status, 404);
});
