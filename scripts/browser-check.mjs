import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';

const output = resolve('artifacts/screenshots');
const root = resolve('public');
const publicFiles = new Map([['/admin', '/admin/index.html'], ['/player', '/player/index.html']]);
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', json: 'application/json' };
const server = createServer(async (request, response) => {
  try {
    const route = new URL(request.url, 'http://localhost').pathname;
    const path = resolve(root, '.' + (publicFiles.get(route) || route));
    if (!path.startsWith(root + sep)) { response.writeHead(404).end(); return; }
    const body = await readFile(path);
    response.writeHead(200, { 'Content-Type': mime[path.split('.').pop()] || 'application/octet-stream' }).end(body);
  } catch { response.writeHead(404).end(); }
});
await mkdir(output, { recursive: true });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

let browser;
let playerContext;
const playerProfile = await mkdtemp(join(tmpdir(), 'signage-player-'));
const launchOptions = process.env.CHROMIUM_BIN ? { executablePath: process.env.CHROMIUM_BIN } : {};
const launchPlayer = () => chromium.launchPersistentContext(playerProfile, {
  ...launchOptions, viewport: { width: 864, height: 1536 },
});
try {
  browser = await chromium.launch(launchOptions);
  const base = 'http://127.0.0.1:' + server.address().port;
  const api = base;
  const pc = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const mobile = await browser.newContext({ viewport: { width: 375, height: 844 }, isMobile: true, hasTouch: true });
  playerContext = await launchPlayer();
  const device = { id: randomUUID(), name: '1층 사이니지', location: '학교 1층', model: 'Samsung QM55B',
    active: true, online: true, orientation: 'portrait', lastSeenAt: Date.now() };
  let release;
  let school = { schoolName: '', boardName: '우리 학교 전자게시판', orientation: 'portrait', externalName: '외부 웹페이지', externalUrl: '', logo: '', setupComplete: false };
  let uploaded = [];
  let mediaRequests = 0;
  let paired = false;
  let pairRequests = 0;
  let offline = false;
  const errors = [];

  async function mockServices(context, signedIn = true) {
    await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
      contentType: 'text/javascript',
      body: `window.firebase = {
        initializeApp() {},
        auth() { return { onAuthStateChanged(callback) { callback(${signedIn ? "{uid:'fixture', displayName:'테스트 관리자', async getIdToken() { return 'approved'; }}" : 'null'}); } }; },
        firestore() { return { collection() { return { doc() { return { async get() { return { exists:true }; } }; } }; } }; }
      };`,
    }));
    await context.route(api + '/api/**', async (route) => {
      if (offline) return route.abort();
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const data = request.method() === 'POST' ? request.postDataJSON() : null;
      const headers = { 'access-control-allow-origin': base };
      const reply = (json) => route.fulfill({ json, headers });
      if (path.endsWith('/settings')) {
        if (data) school = { ...school, ...data };
        return reply(school);
      }
      if (path.endsWith('/finish-setup')) {
        assert.equal(device.playing.version, device.board.baseline.version);
        school.setupComplete = true;
        return reply({ setupComplete: true });
      }
      if (path.endsWith('/devices')) return reply(paired ? [device] : []);
      if (path.endsWith('/screen')) return route.fulfill({ body: Buffer.from(uploaded[0].data, 'base64'), contentType: uploaded[0].mimeType, headers });
      if (path.endsWith('/history')) return reply([]);
      if (path.endsWith('/pair')) {
        pairRequests++;
        assert.match(data.key, /^[A-Za-z0-9_-]{43}$/);
        return reply(paired ? { token: device.id + '.' + data.key } : { code: '012345', expiresInMs: 300000 });
      }
      if (path.endsWith('/connect')) {
        assert.equal(data.code, '012345');
        assert.equal(request.headers().authorization, 'Bearer approved');
        paired = true;
        return reply({ deviceId: device.id });
      }
      if (path.endsWith('/broadcast')) {
        assert.equal(request.headers().authorization, 'Bearer approved');
        assert.equal(data.deviceId, device.id);
        uploaded = data.images;
        if (data.mode === 'external') {
          assert.equal(data.privacyConfirmed, true);
          release = { version: randomUUID(), title: '공개 안내', stage: 'requested', mode: 'external',
            url: 'https://example.org/display', mediaIds: [], durations: [] };
          Object.assign(device, { stage: 'requested', version: release.version, current: { version: release.version, mode: 'external', url: release.url } });
          return reply({ version: release.version });
        }
        release = { version: randomUUID(), title: '직접 송출', stage: 'requested', mode: 'newsletter', layout: { mode: 'original' },
          intervalSeconds: uploaded[0].seconds, durations: uploaded.map((item) => item.seconds),
          mediaIds: uploaded.map(() => randomUUID()) };
        device.board = { baseline: { version: release.version } };
        Object.assign(device, { stage: 'requested', title: release.title, version: release.version, current: { version: release.version, mode: 'newsletter' } });
        return reply({ version: release.version });
      }
      if (path.endsWith('/release')) {
        return reply({ version: release?.version, release: release?.version === url.searchParams.get('version') ? null : release,
          orientation: 'portrait' });
      }
      if (path.includes('/media/')) {
        mediaRequests++;
        const index = release.mediaIds.indexOf(path.split('/').at(-1));
        const item = uploaded[index];
        return route.fulfill({ body: Buffer.from(item.data, 'base64'), contentType: item.mimeType, headers });
      }
      if (path.endsWith('/ack')) {
        device.stage = release.stage = data.stage;
        if (data.stage === 'playing') device.playing = { version: release.version };
        return reply({ stage: release.stage });
      }
      throw new Error('Unexpected browser fixture request ' + path);
    });
    await context.route('**/api/config', (route) => route.fulfill({ json: { projectId: 'demo-signage-example' } }));
  }

  async function capture(page, name) {
    await page.screenshot({ path: resolve(output, name + '.png'), fullPage: true, animations: 'disabled' });
    const dimensions = await page.evaluate(() => ({
      visible: document.documentElement.clientWidth, actual: document.documentElement.scrollWidth,
      overflowing: [...document.querySelectorAll('body *')].filter((node) =>
        node.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 8)
        .map((node) => node.tagName + '.' + node.className),
    }));
    assert.ok(dimensions.actual <= dimensions.visible, `${name}: horizontal overflow ${JSON.stringify(dimensions)}`);
  }

  const login = await pc.newPage();
  await mockServices(pc, false);
  await login.route('**/admin/manage.js*', (route) => route.abort());
  await login.goto(base + '/admin');
  await login.getByText('승인된 Google 계정으로 로그인하세요.').waitFor();
  assert.equal(await login.locator('#sign-in').isEnabled(), true);
  await capture(login, '01-admin-login');
  const brokenSdk = await pc.newPage();
  await brokenSdk.route('**/firebase-auth-compat.js', (route) => route.abort());
  const errorsDuringStartup = [];
  brokenSdk.on('pageerror', (error) => errorsDuringStartup.push(error.message));
  await brokenSdk.goto(base + '/admin');
  await brokenSdk.getByText('로그인을 준비할 수 없습니다. 다시 시도해 주세요.').waitFor();
  assert.equal(await brokenSdk.locator('#retry-login').isVisible(), true);
  assert.equal(await brokenSdk.locator('#sign-in').isDisabled(), true);
  assert.deepEqual(errorsDuringStartup, []);
  await brokenSdk.close();
  await pc.unroute('https://www.gstatic.com/firebasejs/**');
  await pc.unroute('**/api/config');
  await pc.unroute(api + '/api/**');
  await mockServices(pc);
  await mockServices(mobile);
  await mockServices(playerContext);
  const admin = await pc.newPage();
  const phone = await mobile.newPage();
  const player = await playerContext.newPage();
  for (const page of [admin, phone, player]) page.on('pageerror', (error) => errors.push(error.message));
  admin.on('dialog', (dialog) => dialog.accept());
  await admin.goto(base + '/admin');
  await admin.getByText('STEP 3 / 7').waitFor();
  await capture(admin, '07-initial-setup');
  await admin.getByLabel('학교 이름', { exact: true }).fill('합성 학교');
  await admin.getByRole('button', { name: '다음', exact: true }).click();
  await admin.getByText('STEP 4 / 7').waitFor();
  await admin.getByLabel('전자게시판 이름', { exact: true }).fill('합성 게시판');
  for (const page of [admin, player]) await page.route('https://example.org/**', (route) => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: '<!doctype html><meta charset="utf-8"><h1>Signage public preview</h1>',
  }));
  await admin.getByLabel('외부 페이지 주소').fill('https://example.org/display');
  await admin.getByRole('button', { name: '외부 페이지 미리보기' }).click();
  await admin.frameLocator('#external-test iframe').getByText('Signage public preview').waitFor({ timeout: 8000 });
  await admin.getByRole('button', { name: '저장하고 계속' }).click();
  await admin.getByText('STEP 5 / 7').waitFor();
  await player.goto(base + '/player');
  await player.locator('#connection-code').getByText('012345').waitFor();
  assert.equal(await player.locator('#device-registration input').count(), 0);
  await admin.getByLabel('사이니지 연결 코드').fill('012345');
  await admin.getByLabel('장치 이름').fill('합성 장치');
  await admin.getByLabel('위치', { exact:true }).fill('테스트 위치');
  await admin.getByRole('button', { name:'연결하기' }).click();
  await admin.getByText('STEP 6 / 7').waitFor();
  await admin.locator('#broadcast-files').setInputFiles(['public/fixtures/card.png', 'public/fixtures/card.jpg']);
  const rows = admin.locator('#broadcast-images li');
  await rows.nth(1).dragTo(rows.nth(0));
  await rows.nth(0).getByRole('spinbutton').fill('2');
  await rows.nth(1).getByRole('spinbutton').fill('8');
  await admin.waitForFunction(() => [...document.querySelectorAll('#broadcast-images img')].every(img => img.naturalWidth > 0));
  await capture(admin, '03-direct-playlist');
  assert.equal(uploaded.length, 0);
  await admin.locator('#send-broadcast').click();
  await admin.getByText('장치에 송출을 요청했습니다.', { exact:false }).waitFor();
  assert.deepEqual(uploaded.map(({ mimeType, seconds }) => [mimeType, seconds]), [['image/jpeg', 2], ['image/png', 8]]);
  await player.waitForFunction(() => document.querySelector('#slide').naturalWidth > 0);

  await admin.getByRole('button', { name: '첫 송출 상태 확인' }).click();
  await admin.getByText('STEP 7 / 7').waitFor();
  await admin.getByRole('button', { name: '설정 완료 및 대시보드 이동' }).click();
  await admin.locator('#broadcast-status li').first().waitFor();
  await admin.reload();
  await admin.locator('#broadcast-status li').first().waitFor();
  assert.equal(await admin.locator('#setup-wizard').isVisible(), false);
  await admin.locator('[data-view=help]').click();
  await admin.getByText('프로그램 업데이트하기', { exact: true }).waitFor();
  await capture(admin, '02-help');
  await admin.locator('[data-view=devices]').click();
  await capture(admin, '06-device-management');

  await phone.goto(base + '/admin');
  await phone.locator('[data-view=home]').click();
  await phone.locator('#broadcast-status li').first().waitFor();
  await capture(phone, '04-mobile-dashboard');
  await phone.locator('[data-view=content]').click();
  await phone.locator('#broadcast-files').setInputFiles('public/fixtures/card.png');
  await capture(phone, '05-mobile-playlist');
  await capture(player, '06-portrait-player');
  assert.equal(mediaRequests, 2);
  const pairsBeforeReload = pairRequests;
  await player.reload();
  await player.waitForFunction(() => document.querySelector('#slide').naturalWidth > 0);

  assert.equal(mediaRequests, 4);
  assert.equal(pairRequests, pairsBeforeReload);
  await playerContext.close();
  playerContext = await launchPlayer();
  await mockServices(playerContext);
  const restarted = playerContext.pages()[0];
  restarted.on('pageerror', (error) => errors.push(error.message));
  await restarted.route('https://example.org/**', (route) => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta charset="utf-8"><h1>Signage public preview</h1>',
  }));
  await restarted.goto(base + '/player');
  await restarted.waitForFunction(() => document.querySelector('#slide').naturalWidth > 0);
  assert.equal(pairRequests, pairsBeforeReload);
  await admin.locator('[data-view=content]').click();
  await admin.locator('[data-mode=external]').click();
  await admin.locator('#exam-privacy').check();
  await admin.locator('#send-broadcast').click();
  await admin.getByText('장치에 송출을 요청했습니다.', { exact: false }).waitFor();
  await restarted.reload();
  await restarted.frameLocator('#exam-display').getByText('Signage public preview').waitFor();
  assert.equal(await restarted.locator('#exam-display').isVisible(), true);
  assert.deepEqual(errors, []);
  console.log('PASS: school onboarding, direct broadcast, device pairing, reload, browser restart and external page rendering');
} finally {
  await playerContext?.close();
  await browser?.close();
  await rm(playerProfile, { recursive: true, force: true });
  server.close();
}
