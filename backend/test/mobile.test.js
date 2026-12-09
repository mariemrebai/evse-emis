/**
 * Application mobile : jeton de session et filtrage des accès venus d'Internet.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SessionService } from '../src/services/sessionService.js';
import { createApp } from '../src/app.js';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const silentLogger = { info() {}, warn() {}, error() {} };
const profile = { id: 'p1', name: 'Mariem', vehicle: { brand: 'Kia', model: 'Niro PHEV', batteryKwh: 11.1, phases: 1 } };
const plan = { currentSoc: 30, targetSoc: 80, chargeCurrentA: 16, powerKw: 3.7, durationH: 1.5 };

function makeSessions() {
  return new SessionService({
    meter: { readAll: async () => [] },
    charger: { stopCharge: async () => {} },
    grid: { voltageV: 230, phases: 1 },
    chargerSettings: { efficiency: 0.9 },
    pollMs: 0,
    logger: silentLogger,
    mobilePublicUrl: 'https://borne.example.tn/',
  });
}

const tokenOf = (view) => new URL(view.mobileUrl).hash.replace('#t=', '');

test('chaque session a un jeton ; seul ce jeton donne accès à la vue mobile', async () => {
  const sessions = makeSessions();
  assert.equal(sessions.viewForToken('x'), null);

  const view = await sessions.start(profile, plan);
  assert.match(view.mobileUrl, /^https:\/\/borne\.example\.tn\/m\/#t=[\w-]{24}$/);
  const token = tokenOf(view);

  const mobile = sessions.viewForToken(token);
  assert.equal(mobile.status, 'waiting');
  assert.equal(mobile.socNow, 30);
  assert.equal(mobile.mobileUrl, undefined); // le jeton n'est jamais renvoyé au téléphone
  assert.equal(sessions.viewForToken(`${token.slice(0, -1)}A`), null);
  assert.equal(sessions.viewForToken(undefined), null);

  // Nouvelle session -> nouveau jeton, l'ancien ne marche plus
  await sessions.release();
  assert.equal(sessions.viewForToken(token), null);
  const second = await sessions.start(profile, plan);
  assert.notEqual(tokenOf(second), token);
});

test('API : route mobile protégée, reste de l\'API fermé aux requêtes du tunnel', async () => {
  const sessions = makeSessions();
  const stub = {};
  const server = createApp({ sessions, profiles: stub, vehicles: stub, webFinder: stub, settings: stub, charging: stub }, { logger: silentLogger }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const token = tokenOf(await sessions.start(profile, plan));
    const tunnel = { 'Cf-Connecting-Ip': '203.0.113.7' };

    const ok = await fetch(`${base}/api/mobile/session`, { headers: { ...tunnel, Authorization: `Bearer ${token}` } });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.equal((await ok.json()).name, 'Mariem');

    // Application Android : appel depuis une autre origine (CORS)
    const preflight = await fetch(`${base}/api/mobile/session`, {
      method: 'OPTIONS',
      headers: { ...tunnel, Origin: 'https://localhost', 'Access-Control-Request-Headers': 'authorization' },
    });
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization/);
    assert.equal(ok.headers.get('access-control-allow-origin'), '*');

    const bad = await fetch(`${base}/api/mobile/session`, { headers: { Authorization: 'Bearer faux' } });
    assert.equal(bad.status, 404);
    const none = await fetch(`${base}/api/mobile/session`);
    assert.equal(none.status, 404);

    // Via le tunnel : la vue de la borne (qui contient le jeton) est inaccessible
    const blocked = await fetch(`${base}/api/session`, { headers: tunnel });
    assert.equal(blocked.status, 404);
    const blockedXff = await fetch(`${base}/api/profiles`, { headers: { 'X-Forwarded-For': '203.0.113.7' } });
    assert.equal(blockedXff.status, 404);
  } finally {
    server.close();
  }
});

test('APK Android téléchargeable sur /m/ma-recharge.apk (même via le tunnel)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evse-apk-'));
  const apkFile = join(dir, 'ma-recharge.apk');
  const stub = {};
  const container = { sessions: makeSessions(), profiles: stub, vehicles: stub, webFinder: stub, settings: stub, charging: stub };
  const server = createApp(container, { apkFile, logger: silentLogger }).listen(0);
  const url = `http://127.0.0.1:${server.address().port}/m/ma-recharge.apk`;
  try {
    assert.equal((await fetch(url)).status, 404); // pas encore d'APK déposé
    await writeFile(apkFile, 'PK-fake-apk');
    const res = await fetch(url, { headers: { 'Cf-Connecting-Ip': '203.0.113.7' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.match(res.headers.get('content-disposition'), /ma-recharge\.apk/);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
