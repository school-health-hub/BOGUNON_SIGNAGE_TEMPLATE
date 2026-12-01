import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { createApi } from './api.mjs';

function memoryFirestore() {
  const data = new Map();
  const snapshot = (path) => ({ data: () => structuredClone(data.get(path)) });
  function ref(path) {
    return {
      path,
      collection: (name) => ref(path + '/' + name),
      doc: (id) => ref(path + '/' + id),
      get: async () => snapshot(path),
      create: async (value) => data.set(path, structuredClone(value)),
      update: async (value) => data.set(path, { ...data.get(path), ...structuredClone(value) }),
    };
  }
  return {
    collection: ref,
    async recursiveDelete(target) {
      for (const path of data.keys()) if (path === target.path || path.startsWith(target.path + '/')) data.delete(path);
    },
    async runTransaction(callback) {
      const changes = [];
      const set = (target, value) => changes.push(() => target.create(value));
      const result = await callback({
        get: (target) => target.get(), create: set, set,
        update: (target, value) => changes.push(() => target.update(value)),
        delete: (target) => changes.push(() => data.delete(target.path)),
      });
      for (const change of changes) await change();
      return result;
    },
  };
}

test('admin selection, versioned dispatch, device-scoped media, ACK and revocation', async (t) => {
  let db = memoryFirestore();
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^127\.0\.0\.1:\d+$/);
    const { initializeApp, deleteApp } = await import('firebase-admin/app');
    const { getFirestore } = await import('firebase-admin/firestore');
    const app = initializeApp({ projectId: 'demo-signage-example' });
    db = getFirestore(app);
    t.after(() => deleteApp(app));
  }
  await db.collection('admins').doc('admin').create({ active: true, verifiedEmail: 'example@example.test' });
  const bytes = await readFile(new URL('../public/fixtures/card.png', import.meta.url));
  let time = 100000;
  const server = createServer(createApi({
    db, now: () => time, origins: new Set(['https://signage.example.org']),
    auth: { verifyIdToken: async (token) => ({
      uid: 'admin', email: 'example@example.test', email_verified: true,
      firebase: { sign_in_provider: token === 'approved' ? 'google.com' : 'password' },
    }) },
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const request = async (path, token, data, origin = 'https://signage.example.org') => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path, {
      method: data ? 'POST' : 'GET',
      headers: { Origin: origin, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    });
    return [response.status, response.headers.get('content-type') === 'image/png' ?
      Buffer.from(await response.arrayBuffer()) : await response.json()];
  };
  const admin = (path, body) => request('/admin' + path, 'approved', body);
  const get = async (promise) => {
    const [status, result] = await promise;
    assert.equal(status, 200, JSON.stringify(result));
    return result;
  };
  assert.equal((await request('/admin/devices'))[0], 401);
  assert.equal((await request('/admin/devices', 'denied'))[0], 403);
  assert.equal((await request('/admin/devices', 'approved', undefined, 'https://untrusted.example'))[0], 403);

  const details = { name: 'Lobby', location: 'Test', orientation: 'portrait' };
  const key = () => randomBytes(32).toString('base64url');
  const pair = (session) => request('/player/pair', null, { key: session });
  async function register() {
    const session = key();
    const { code } = await get(pair(session));
    assert.match(code, /^\d{6}$/);
    assert.equal((await get(pair(session))).code, code);
    assert.equal((await request('/admin/connect', null, { ...details, code }))[0], 401);
    const { deviceId } = await get(admin('/connect', { ...details, code }));
    assert.equal((await admin('/connect', { ...details, code }))[0], 404);
    const { token } = await get(pair(session));
    assert.equal(token, deviceId + '.' + session);
    assert.equal((await get(pair(session))).token, token);
    return token;
  }
  const session = key();
  const { code: expired } = await get(pair(session));
  time += 300000;
  assert.equal((await admin('/connect', { ...details, code: expired }))[0], 404);
  assert.notEqual((await get(pair(session))).code, expired);
  const began = time;
  const token = await register();
  const other = await register();
  const deviceId = token.split('.')[0];
  const image = { data: bytes.toString('base64'), mimeType: 'image/png', seconds: 5 };
  const frames = [image, { ...image, seconds: 9 }];
  assert.equal((await get(request('/player/release', token))).release, null);
  assert.equal((await admin('/broadcast', { deviceId, images: [{ ...image, mimeType: 'image/jpeg' }] }))[0], 400);
  const { version } = await get(admin('/broadcast', { deviceId, images: frames }));
  const { release } = await get(request('/player/release', token));
  assert.deepEqual(release.durations, [5, 9]);
  const media = '/player/media/' + release.mediaIds[0] + '?v=' + version;
  assert.deepEqual(await get(request(media, token)), bytes);
  assert.equal((await request(media, other))[0], 404);
  assert.equal((await request('/player/ack', other, { version, stage: 'playing' }))[0], 409);
  assert.equal((await get(request('/player/ack', token, { version, stage: 'playing' }))).stage, 'requested');
  for (const stage of ['received', 'downloading', 'ready', 'started', 'playing']) {
    assert.equal((await get(request('/player/ack', token, { version, stage }))).stage, stage);
  }
  for (const id of release.mediaIds) {
    assert.ok((await db.collection('signageTransfers').doc(id).get()).data());
  }
  assert.deepEqual(await get(request(media, token)), bytes);
  time += 46000;
  assert.equal((await get(request('/player/release?version=' + version, token))).release, null);
  const device = (await db.collection('devices').doc(deviceId).get()).data();
  assert.equal(device.firstFrameAt, began);
  assert.equal(device.lastSeenAt, time);
  assert.equal(device.playing.version, version);

  const configuration = { schoolName: '합성 학교', boardName: '학교 게시판', orientation: 'landscape',
    externalName: '외부 안내', externalUrl: 'https://example.org/display' };
  assert.equal((await request('/admin/settings', null, configuration))[0], 401);
  assert.equal((await admin('/settings', { ...configuration, externalUrl: 'https://127.0.0.1/' }))[0], 400);
  assert.equal((await admin('/settings', { ...configuration, externalUrl: 'https://user@example.org/' }))[0], 400);
  assert.deepEqual(await get(admin('/settings', configuration)), { ...configuration, logo: '', setupComplete: false });
  assert.equal((await request('/admin/finish-setup', null, { deviceId }))[0], 401);
  assert.equal((await admin('/finish-setup', { deviceId: other.split('.')[0] }))[0], 409);
  assert.deepEqual(await get(admin('/finish-setup', { deviceId })), { setupComplete: true });
  assert.equal((await get(admin('/settings', configuration))).setupComplete, true);
  const startAt = time + 2000;
  const endAt = time + 8000;
  assert.equal((await admin('/broadcast', { deviceId, mode: 'external', startAt, endAt }))[0], 400);
  const exam = await get(admin('/broadcast', { deviceId, mode: 'external', startAt, endAt, privacyConfirmed: true }));
  assert.equal((await get(request('/player/release', token))).version, version);
  time = startAt;
  const externalRelease = (await get(request('/player/release', token))).release;
  assert.equal(externalRelease.mode, 'external');
  assert.equal(externalRelease.url, configuration.externalUrl);
  assert.equal((await get(request('/player/release', token))).version, exam.version);
  assert.equal((await request(media, token))[0], 404);
  time = endAt;
  assert.equal((await get(request('/player/release', token))).version, version);

  const promotion = await get(admin('/broadcast', { deviceId, mode: 'promotion', images: [image] }));
  const promotionRelease = (await get(request('/player/release', token))).release;
  assert.equal(promotionRelease.mode, 'promotion');
  assert.equal(promotionRelease.version, promotion.version);
  await get(admin('/broadcast', { deviceId, mode: 'return' }));
  assert.equal((await db.collection('signageTransfers').doc(promotionRelease.mediaIds[0]).get()).data(), undefined);
  assert.equal((await get(request('/player/release', token))).version, version);
  const replacement = await get(admin('/broadcast', { deviceId, images: [image] }));
  assert.notEqual(replacement.version, version);
  assert.equal((await db.collection('signageTransfers').doc(release.mediaIds[0]).get()).data(), undefined);
  assert.equal((await db.collection('devices').doc(deviceId).get()).data().playing.version, version);
  assert.equal((await request('/player/ack', token, { version, stage: 'playing' }))[0], 409);
  assert.equal((await admin('/delete-device', { deviceId }))[0], 409);
  await get(admin('/revoke', { deviceId }));
  await get(admin('/delete-device', { deviceId }));
  assert.equal((await db.collection('devices').doc(deviceId).get()).data(), undefined);
  time += 60001;
  const guess = { ...details, code: expired };
  for (let attempt = 0; attempt < 10; attempt++) assert.equal((await admin('/connect', guess))[0], 404);
  assert.equal((await admin('/connect', guess))[0], 429);
  for (let attempt = 0; attempt < 8; attempt++) await get(pair(key()));
  assert.equal((await pair(key()))[0], 429);
  assert.equal((await request('/player/release', token))[0], 401);
});
