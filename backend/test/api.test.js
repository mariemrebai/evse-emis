/**
 * Test de bout en bout de l'API, en mode simulation, avec un dossier de
 * données temporaire (les vrais fichiers ne sont pas touchés).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createContainer } from '../src/container.js';
import { createApp } from '../src/app.js';

const silentLogger = { info() {}, warn() {}, error() {} };
let server;
let baseUrl;
let dataDir;

before(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'evse-test-'));
  await copyFile(new URL('../data/vehicles.json', import.meta.url), join(dataDir, 'vehicles.json'));
  const container = await createContainer(dataDir, silentLogger);
  server = createApp(container, { logger: silentLogger }).listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  server.close();
  await rm(dataDir, { recursive: true, force: true });
});

const api = async (path, options = {}) => {
  const res = await fetch(baseUrl + path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body && JSON.stringify(options.body),
  });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};

test('parcours complet : recherche, profil, recharge, paramètres', async () => {
  const station = await api('/station');
  assert.equal(station.body.busy, false);
  assert.ok(station.body.maxKw > 0);

  const search = await api('/vehicles?q=tucson');
  assert.equal(search.body.length, 1);
  assert.equal(search.body[0].aliases, undefined); // alias internes non exposés

  const typo = await api('/vehicles?q=hyundia%20tuscon');
  assert.equal(typo.body[0].model, 'Tucson PHEV');

  const brands = await api('/vehicles/brands');
  assert.ok(brands.body.some((b) => b.brand === 'Hyundai' && b.count >= 1));

  const created = await api('/profiles', {
    method: 'POST',
    body: { name: 'Mariem', vehicle: search.body[0] },
  });
  assert.equal(created.status, 201);

  const plan = await api('/charge/prepare', {
    method: 'POST',
    body: { profileId: created.body.id, currentSoc: 30 },
  });
  assert.equal(plan.status, 200);
  assert.equal(plan.body.targetSoc, 100);
  assert.equal(typeof plan.body.authorized, 'boolean');

  // Confirmation -> session en attente du véhicule, borne occupée
  const started = await api('/charge/start', {
    method: 'POST',
    body: { profileId: created.body.id, currentSoc: 30 },
  });
  assert.equal(started.status, 200);
  if (started.body.session) {
    assert.equal((await api('/session')).body.status, 'waiting');
    const busy = await api('/charge/prepare', {
      method: 'POST',
      body: { profileId: created.body.id, currentSoc: 30 },
    });
    assert.equal(busy.status, 409);
    assert.equal(busy.body.code, 'STATION_BUSY');
    await api('/charge/stop', { method: 'POST' });
  }
  assert.equal((await api('/session')).body.status, 'idle');

  const badPin = await api('/settings', { method: 'PUT', body: { pin: '0000', imaxA: 40 } });
  assert.equal(badPin.status, 403);

  const updated = await api('/settings', {
    method: 'PUT',
    body: { pin: '1234', imaxA: 40, safetyMarginA: 2 },
  });
  assert.equal(updated.body.imaxA, 40);

  const removed = await api(`/profiles/${created.body.id}`, { method: 'DELETE' });
  assert.equal(removed.status, 204);
});

test('erreurs de validation renvoyées en 400 avec un message lisible', async () => {
  const res = await api('/profiles', { method: 'POST', body: { name: '' } });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /nom/);
});
