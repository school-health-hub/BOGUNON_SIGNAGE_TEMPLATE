import { isIP } from 'node:net';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { acknowledge } from './dispatch.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const pairingCode = /^[0-9]{6}$/;
const pairingKey = /^[A-Za-z0-9_-]{43}$/;
const pairingLifetime = 5 * 60 * 1000;
const docId = (value) => typeof value === 'string' &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const stages = new Set(['received', 'downloading', 'ready', 'started', 'playing', 'failed']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireValue(condition, message, status = 400) {
  if (!condition) throw new HttpError(status, message);
}

async function readBytes(request, limit) {
  const chunks = [];
  let total = 0;
  // Leave the connection open long enough to return a 413 on oversized bodies.
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > limit) throw new HttpError(413, 'Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}

async function readJson(request, limit = 16384) {
  const body = await readBytes(request, limit);
  try {
    const value = JSON.parse(body.toString('utf8'));
    requireValue(value && typeof value === 'object' && !Array.isArray(value), 'Invalid JSON');
    return value;
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function externalUrl(input, host) {
  if (!input) return '';
  requireValue(typeof input === 'string' && input.length <= 512, 'Invalid web page URL');
  let url;
  try { url = new URL(input); } catch { throw new HttpError(400, 'Invalid web page URL'); }
  const name = url.hostname.toLowerCase().replace(/\.$/, '');
  requireValue(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    !isIP(name) && !name.startsWith('[') && name.includes('.') &&
    !/\.(localhost|local|internal|lan|test|invalid)$/.test(name) && name !== host?.split(':')[0],
    'Use a public HTTPS page on a different host');
  return url.href;
}

const defaultSettings = { schoolName: '', boardName: '우리 학교 전자게시판', orientation: 'portrait',
  externalName: '외부 웹페이지', externalUrl: '', logo: '', setupComplete: false };

function activeRelease(device, time) {
  const { baseline, alternate } = device.board || {};
  return alternate && alternate.startAt <= time &&
    (alternate.endAt === null || time < alternate.endAt) ? alternate : baseline || null;
}

export function createApi({ db, auth, origins, now = Date.now }) {
  const devices = db.collection('devices');
  const pairs = db.collection('devicePairings');
  const codes = db.collection('devicePairingCodes');
  const limits = db.collection('devicePairingLimits');
  const polling = new Map();

  function allowPoll(ip, time) {
    let counter = polling.get(ip);
    if (!counter || counter.until <= time) {
      if (polling.size >= 512) {
        for (const [address, entry] of polling) if (entry.until <= time) polling.delete(address);
        if (polling.size >= 512) return false;
      }
      counter = { count: 0, until: time + 60000 };
      polling.set(ip, counter);
    }
    return ++counter.count <= 120;
  }

  async function consumeAttempt(tx, scope, id, maximum, time) {
    const ref = limits.doc(digest(scope + ':' + id));
    const current = (await tx.get(ref)).data();
    const open = current?.expiresAt > time;
    if (open && current.count >= maximum) return null;
    return () => tx.set(ref, { count: open ? current.count + 1 : 1, expiresAt: open ? current.expiresAt : time + 60000 });
  }
  const transfers = db.collection('signageTransfers');

  function removeTransfer(tx, dispatch) {
    if (dispatch?.delivery === 'direct') {
      for (const image of dispatch.images) tx.delete(transfers.doc(image.id));
    }
  }


  function bearer(request) {
    return /^Bearer ([^ ]+)$/i.exec(request.headers.authorization || '')?.[1];
  }

  async function admin(request) {
    const token = bearer(request);
    requireValue(token, 'Administrator login required', 401);
    let claims;
    try { claims = await auth.verifyIdToken(token, true); }
    catch { throw new HttpError(401, 'Administrator login required'); }
    const entry = (await db.collection('admins').doc(claims.uid).get()).data();
    requireValue(claims.firebase?.sign_in_provider === 'google.com' && claims.email_verified &&
      entry?.active === true && entry.verifiedEmail === claims.email, 'Administrator access denied', 403);
    return claims.uid;
  }

  function deviceCredentials(request) {
    const [id, key] = (bearer(request) || '').split('.');
    requireValue(docId(id) && /^[\w-]{43}$/.test(key), 'Device registration required', 401);
    return { id, key, ref: devices.doc(id) };
  }

  function authorizeDevice(snapshot, key) {
    const device = snapshot.data();
    requireValue(device?.active === true && device.keyHash === digest(key), 'Device registration required', 401);
    return device;
  }

  async function administrator(request, path, params, method) {
    const uid = await admin(request);
    const settingsRef = db.collection('schoolSettings').doc('display');
    if (method === 'GET' && path === '/settings') {
      return { ...defaultSettings, ...(await settingsRef.get()).data() };
    }
    if (method === 'POST' && path === '/settings') {
      const { schoolName, boardName, orientation, externalName, externalUrl: input, logo = '' } =
        await readJson(request, 150000);
      requireValue([schoolName, boardName, externalName].every((value) => typeof value === 'string' &&
        value.trim().length > 0 && value.trim().length <= 80) &&
        ['portrait', 'landscape'].includes(orientation), 'Invalid school settings');
      const url = externalUrl(input, request.headers.host);
      requireValue(typeof logo === 'string' && logo.length <= 131072, 'Invalid logo');
      let safeLogo = '';
      if (logo) {
        requireValue(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(logo), 'Invalid logo');
        const image = sharp(Buffer.from(logo.split(',')[1], 'base64'), { limitInputPixels: 1000000 });
        const info = await image.metadata().catch(() => null);
        requireValue(['png', 'jpeg'].includes(info?.format), 'Invalid logo');
        const bytes = await image.resize(160, 160, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        requireValue(bytes.length <= 95000, 'Logo is too large');
        safeLogo = 'data:image/png;base64,' + bytes.toString('base64');
      }
      const next = { schoolName: schoolName.trim(), boardName: boardName.trim(), orientation,
        externalName: externalName.trim(), externalUrl: url, logo: safeLogo };
      return db.runTransaction(async (tx) => {
        const existing = (await tx.get(settingsRef)).data();
        const saved = { ...next, setupComplete: existing?.setupComplete === true };
        tx.set(settingsRef, saved);
        return saved;
      });
    }
    if (method === 'POST' && path === '/finish-setup') {
      const { deviceId } = await readJson(request);
      requireValue(docId(deviceId), 'Select a connected device');
      return db.runTransaction(async (tx) => {
        const settings = (await tx.get(settingsRef)).data();
        requireValue(settings?.schoolName && settings.boardName, 'Save school settings first', 409);
        if (settings.setupComplete) return { setupComplete: true };
        const device = (await tx.get(devices.doc(deviceId))).data();
        const baseline = device?.board?.baseline;
        requireValue(device?.active && baseline && device.playing?.version === baseline.version,
          'Wait for the first broadcast to play', 409);
        tx.update(settingsRef, { setupComplete: true });
        return { setupComplete: true };
      });
    }
    if (method === 'POST' && path === '/broadcast') {
      const { deviceId, images, mode = 'newsletter', startAt, endAt = null, privacyConfirmed } = await readJson(request, 4 * 1024 * 1024 + 8192);
      const requestedAt = now();
      const start = startAt ?? requestedAt;
      requireValue(docId(deviceId) && ['newsletter', 'external', 'promotion', 'return'].includes(mode) &&
        Number.isSafeInteger(start) && (endAt === null || Number.isSafeInteger(endAt) && endAt > start && endAt > requestedAt) &&
        (start <= requestedAt || endAt !== null), 'Invalid broadcast');
      requireValue(mode !== 'external' || privacyConfirmed === true, 'Public display privacy confirmation required');
      requireValue(mode !== 'newsletter' || (startAt === undefined && endAt === null), 'Invalid baseline schedule');
      const settings = mode === 'external' ? (await settingsRef.get()).data() : null;
      const url = settings ? externalUrl(settings.externalUrl, request.headers.host) : '';
      requireValue(mode !== 'external' || url, 'Set the external page in school settings');
      const frames = [];
      if (mode === 'newsletter' || mode === 'promotion') {
        requireValue(Array.isArray(images) && images.length > 0 && images.length <= 20, 'Invalid broadcast images');
        let total = 0;
        for (const image of images) {
          const { data, mimeType, seconds } = image || {};
          requireValue(typeof data === 'string' && /^[a-z0-9+/]+={0,2}$/i.test(data) && data.length % 4 === 0 &&
            ['image/png', 'image/jpeg'].includes(mimeType) && Number.isInteger(seconds) && seconds >= 2 && seconds <= 60,
            'Invalid broadcast image');
          const bytes = Buffer.from(data, 'base64');
          total += bytes.length;
          requireValue(bytes.length > 0 && bytes.length <= 768 * 1024 && total <= 3 * 1024 * 1024,
            'Image delivery limit exceeded', 413);
          const input = sharp(bytes, { limitInputPixels: 6000000 });
          const info = await input.metadata().catch(() => null);
          requireValue(info?.format === (mimeType === 'image/png' ? 'png' : 'jpeg') && (info.pages || 1) === 1,
            'Invalid image format');
          await input.raw().toBuffer().catch(() => { throw new HttpError(400, 'Image could not be decoded'); });
          frames.push({ id: randomUUID(), mimeType, seconds, bytes });
        }
      }
      const ref = devices.doc(deviceId);
      const version = randomUUID();
      const slot = mode === 'newsletter' ? 'baseline' : 'alternate';
      return db.runTransaction(async (tx) => {
        const device = (await tx.get(ref)).data();
        requireValue(device?.active, 'Device unavailable', 409);
        const board = { baseline: null, alternate: null, ...device.board };
        const previous = board[slot];
        if (previous) {
          const previousRef = ref.collection('dispatches').doc(previous.version);
          removeTransfer(tx, (await tx.get(previousRef)).data());
          tx.delete(previousRef);
        }
        if (mode === 'return') {
          board.alternate = null;
          tx.update(ref, { board });
          return { version: board.baseline?.version ?? null };
        }
        const title = mode === 'external' ? settings.externalName : { newsletter: '보건소식지', promotion: '안내·홍보' }[mode];
        for (const { id, mimeType, bytes } of frames) {
          tx.create(transfers.doc(id), { mimeType, bytes, ...(endAt === null ? {} : { expiresAt: endAt }) });
        }
        board[slot] = { version, mode, startAt: start, endAt };
        tx.create(ref.collection('dispatches').doc(version), {
          deviceId, version, title, mode, ...(url ? { url } : {}), intervalSeconds: frames[0]?.seconds ?? 5, delivery: 'direct',
          images: frames.map(({ id, seconds }) => ({ id, seconds })),
          stage: 'requested', requestedAt, requestedBy: uid,
        });
        tx.update(ref, { board });
        return { version };
      });
    }
    if (method === 'GET' && path === '/screen') {
      const deviceId = params.get('device');
      requireValue(docId(deviceId), 'Invalid device');
      return db.runTransaction(async (tx) => {
        const ref = devices.doc(deviceId);
        const device = (await tx.get(ref)).data();
        const current = device?.active && activeRelease(device, now());
        requireValue(current && current.mode !== 'external', 'Image unavailable', 404);
        const dispatch = (await tx.get(ref.collection('dispatches').doc(current.version))).data();
        requireValue(dispatch?.images.length, 'Image unavailable', 404);
        const item = (await tx.get(transfers.doc(dispatch.images[0].id))).data();
        requireValue(item?.bytes && (item.expiresAt === undefined || item.expiresAt > now()), 'Image unavailable', 404);
        return { bytes: Buffer.from(item.bytes), mimeType: item.mimeType };
      });
    }
    if (method === 'GET' && path === '/devices') {
      const result = await devices.get();
      return Promise.all(result.docs.map(async (doc) => {
        const { keyHash, ...device } = doc.data();
        const age = now() - device.lastSeenAt;
        const playing = device.playing || (device.stage === 'playing' ? {
          version: device.version, newsletterId: device.newsletterId ?? null, title: device.title,
          firstFrameAt: device.firstFrameAt,
        } : null);
        const current = activeRelease(device, now());
        if (current?.mode === 'external') {
          const dispatch = (await doc.ref.collection('dispatches').doc(current.version).get()).data();
          return { ...device, playing, current: { ...current, url: dispatch?.url, title: dispatch?.title },
            online: device.active && age < 90000, delayed: device.active && age >= 65000 && age < 90000 };
        }
        return { ...device, playing, current, online: device.active && age < 90000, delayed: device.active && age >= 65000 && age < 90000 };
      }));
    }
    if (method === 'GET' && path === '/history') {
      const id = params.get('device');
      requireValue(docId(id), 'Invalid device');
      const result = await devices.doc(id).collection('dispatches').orderBy('requestedAt', 'desc').limit(10).get();
      return result.docs.map((doc) => {
        const { images, ...dispatch } = doc.data();
        return dispatch;
      });
    }
    if (method === 'POST' && path === '/connect') {
      const { code, name, location, orientation, model = '' } = await readJson(request);
      requireValue(typeof code === 'string' && pairingCode.test(code) &&
        [name, location].every((value) => typeof value === 'string' &&
          value.trim().length > 0 && value.trim().length <= 80) &&
        ['portrait', 'landscape'].includes(orientation) && typeof model === 'string' && model.length <= 80, 'Invalid device details');
      const time = now();
      const id = randomUUID();
      const result = await db.runTransaction(async (tx) => {
        const recordAttempt = await consumeAttempt(tx, 'approval', uid, 10, time);
        if (!recordAttempt) return 429;
        const ref = codes.doc(code);
        const reservation = (await tx.get(ref)).data();
        const pairRef = reservation?.pairHash && reservation.expiresAt > time ? pairs.doc(reservation.pairHash) : null;
        const pair = pairRef ? (await tx.get(pairRef)).data() : null;
        recordAttempt();
        if (!pair || pair.expiresAt <= time || pair.deviceId || pair.code !== code) return 404;
        tx.create(devices.doc(id), { id, name: name.trim(), location: location.trim(), orientation, model: model.trim(),
          active: true, keyHash: reservation.pairHash, lastSeenAt: time, version: null });
        tx.set(pairRef, { deviceId: id, expiresAt: time + pairingLifetime });
        tx.set(ref, { expiresAt: time + pairingLifetime });
        return 200;
      });
      requireValue(result === 200, result === 429 ? 'Too many connection attempts' : 'Connection code expired or already used', result);
      return { deviceId: id };
    }
    if (method === 'POST' && path === '/delete-device') {
      const { deviceId } = await readJson(request);
      requireValue(docId(deviceId), 'Invalid device');
      const ref = devices.doc(deviceId);
      const device = (await ref.get()).data();
      requireValue(!device?.active, 'Disconnect the device before deleting it', 409);
      if (device) await db.recursiveDelete(ref);
      return { ok: true };
    }
    if (method === 'POST' && path === '/revoke') {
      const { deviceId } = await readJson(request);
      requireValue(docId(deviceId), 'Invalid device');
      const ref = devices.doc(deviceId);
      await db.runTransaction(async (tx) => {
        const device = (await tx.get(ref)).data();
        requireValue(device, 'Device unavailable', 404);
        const slots = Object.values(device.board || {}).filter(Boolean);
        const references = slots.map((slot) => ref.collection('dispatches').doc(slot.version));
        const dispatches = await Promise.all(references.map((dispatch) => tx.get(dispatch)));
        dispatches.forEach((dispatch, index) => {
          removeTransfer(tx, dispatch.data());
          tx.delete(references[index]);
        });
        tx.update(ref, { active: false, keyHash: null, board: null });
      });
      return { ok: true };
    }
    throw new HttpError(404, 'Unknown route');
  }

  async function player(request, path, params, method) {
    if (method === 'POST' && path === '/pair') {
      const { key } = await readJson(request);
      requireValue(typeof key === 'string' && pairingKey.test(key), 'Invalid pairing session');
      const pairHash = digest(key);
      const ref = pairs.doc(pairHash);
      const time = now();
      const ip = request.headers['x-vercel-forwarded-for'] || request.socket.remoteAddress || 'unknown';
      requireValue(allowPoll(ip, time), 'Too many connection requests', 429);
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = String(randomInt(1000000)).padStart(6, '0');
        const result = await db.runTransaction(async (tx) => {
          const existing = (await tx.get(ref)).data();
          if (existing?.expiresAt > time) {
            if (existing.deviceId) return { token: existing.deviceId + '.' + key };
            return { code: existing.code, expiresInMs: existing.expiresAt - time };
          }
          const recordAttempt = await consumeAttempt(tx, 'issuance', ip, 8, time);
          if (!recordAttempt) return { limited: true };
          const codeRef = codes.doc(code);
          if (existing?.code === code || (await tx.get(codeRef)).data()?.expiresAt > time) return null;
          const expiresAt = time + pairingLifetime;
          recordAttempt();
          tx.set(codeRef, { pairHash, expiresAt });
          tx.set(ref, { code, expiresAt });
          return { code, expiresInMs: pairingLifetime };
        });
        requireValue(!result?.limited, 'Too many connection requests', 429);
        if (result) return result;
      }
      throw new HttpError(503, 'No connection code available');
    }
    const { id, key, ref } = deviceCredentials(request);
    if (method === 'GET' && path === '/release') {
      return db.runTransaction(async (tx) => {
        const device = authorizeDevice(await tx.get(ref), key);
        let release = null;
        const current = activeRelease(device, now());
        if (current && current.version !== params.get('version')) {
          const dispatch = (await tx.get(ref.collection('dispatches').doc(current.version))).data();
          if (dispatch) {
            const { version, stage, intervalSeconds, images, title, mode, url } = dispatch;
            release = { version, stage, intervalSeconds, title, mode, ...(url ? { url } : {}),
              layout: { mode: 'original' }, mediaIds: images.map((media) => media.id),
              durations: images.map((media) => media.seconds) };
          }
        }
        if (now() - device.lastSeenAt >= 45000) tx.update(ref, { lastSeenAt: now() });
        return { version: current?.version ?? null, release, orientation: device.orientation };
      });
    }
    if (method === 'GET' && path.startsWith('/media/')) {
      const mediaId = path.slice('/media/'.length);
      const version = params.get('v');
      requireValue(docId(mediaId) && docId(version), 'Invalid media request');
      return db.runTransaction(async (tx) => {
        const device = authorizeDevice(await tx.get(ref), key);
        requireValue(activeRelease(device, now())?.version === version, 'Release unavailable', 404);
        const dispatch = (await tx.get(ref.collection('dispatches').doc(version))).data();
        const entry = dispatch?.images.find((image) => image.id === mediaId);
        requireValue(entry, 'Image unavailable', 404);
        requireValue(dispatch.delivery === 'direct', 'Previous release is available on its player cache', 404);
        const item = (await tx.get(transfers.doc(mediaId))).data();
        requireValue(item?.bytes && (item.expiresAt === undefined || item.expiresAt > now()), 'Image unavailable', 404);
        return { bytes: Buffer.from(item.bytes), mimeType: item.mimeType };
      });
    }
    if (method === 'POST' && path === '/ack') {
      const { version, stage } = await readJson(request);
      requireValue(docId(version) && stages.has(stage), 'Invalid acknowledgment');
      return db.runTransaction(async (tx) => {
        const device = authorizeDevice(await tx.get(ref), key);
        requireValue(activeRelease(device, now())?.version === version, 'Release superseded', 409);
        const dispatchRef = ref.collection('dispatches').doc(version);
        const current = (await tx.get(dispatchRef)).data();
        const next = acknowledge(current, id, version, stage, now());
        if (next !== current) {
          tx.set(dispatchRef, next);
          const update = { stage: next.stage, firstFrameAt: next.firstFrameAt ?? null, lastSeenAt: now() };
          if (next.stage === 'playing') {
            const { version, newsletterId = null, title, intervalSeconds, images, firstFrameAt, layout } = next;
            update.playing = { version, newsletterId, title, intervalSeconds, imageCount: images.length,
              firstFrameAt, layout: layout || { mode: 'original' } };
          }
          tx.update(ref, update);
        }
        return { stage: next.stage };
      });
    }
    throw new HttpError(404, 'Unknown route');
  }

  return async (request, response) => {
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Vary', 'Origin');
    try {
      const origin = request.headers.origin;
      if (origin) {
        const host = request.headers.host;
        const sameOrigin = host && origin === 'https://' + host;
        requireValue(sameOrigin || origins.has(origin), 'Origin denied', 403);
        response.setHeader('Access-Control-Allow-Origin', origin);
      }
      if (request.method === 'OPTIONS') {
        response.writeHead(204, { 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' }).end();
        return;
      }
      const { pathname, searchParams } = new URL(request.url, 'http://localhost');
      const match = /^\/api\/(admin|player)(\/.*)$/.exec(pathname);
      requireValue(match, 'Unknown route', 404);
      const result = await (match[1] === 'admin' ? administrator : player)(request, match[2], searchParams, request.method);
      if (result.bytes) {
        response.writeHead(200, { 'Content-Type': result.mimeType }).end(result.bytes);
      } else {
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
      }
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof RangeError ? 400 : 503;
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({
        error: status === 503 ? 'Service unavailable' : error.message,
      }));
    }
  };
}
