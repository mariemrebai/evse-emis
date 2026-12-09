import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceSession, createSession, sessionView } from '../src/domain/chargeSession.js';
import { SessionService } from '../src/services/sessionService.js';

const profile = { id: 'p1', name: 'Zaineb', vehicle: { brand: 'Kia', model: 'Niro', batteryKwh: 10, phases: 1 } };
const plan = { currentSoc: 20, targetSoc: 80, chargeCurrentA: 16, powerKw: 3.68, durationH: 1.8 };
const grid = { voltageV: 230, phases: 1, efficiency: 0.9 };
const MIN = 60_000;

test('attente puis détection du véhicule', () => {
  let s = createSession(profile, plan, 0);
  s = advanceSession(s, { currentA: 0, now: MIN }, grid);
  assert.equal(s.status, 'waiting');
  s = advanceSession(s, { currentA: 16, now: 2 * MIN }, grid);
  assert.equal(s.status, 'charging');
  assert.equal(s.startedAt, 2 * MIN);
});

test('progression : énergie, % et temps restant', () => {
  let s = advanceSession(createSession(profile, plan, 0), { currentA: 16, now: 0 }, grid);
  s = advanceSession(s, { currentA: 16, now: 60 * MIN }, grid); // 1 h à 3,68 kW
  assert.ok(Math.abs(s.energyKwh - 3.68) < 0.01);
  // 3,68 kWh × 0,9 = 3,31 kWh dans une batterie de 10 kWh -> +33 %
  assert.equal(Math.floor(s.socNow), 53);
  assert.ok(s.remainingH > 0.7 && s.remainingH < 0.9);
  assert.equal(sessionView(s, 60 * MIN).socNow, 53);
});

test('fin : objectif atteint', () => {
  let s = advanceSession(createSession(profile, plan, 0), { currentA: 16, now: 0 }, grid);
  s = advanceSession(s, { currentA: 16, now: 180 * MIN }, grid);
  assert.equal(s.status, 'completed');
  assert.equal(s.endReason, 'target');
  assert.equal(s.socNow, 80);
});

test('fin : le véhicule ne charge plus', () => {
  let s = advanceSession(createSession(profile, plan, 0), { currentA: 16, now: 0 }, grid);
  s = advanceSession(s, { currentA: 0, now: MIN }, grid);
  assert.equal(s.status, 'charging');
  s = advanceSession(s, { currentA: 0, now: 3 * MIN }, grid);
  assert.equal(s.status, 'completed');
  assert.equal(s.endReason, 'vehicle');
});

test('véhicule jamais branché : session expirée', () => {
  const s = advanceSession(createSession(profile, plan, 0), { currentA: 0, now: 11 * MIN }, grid);
  assert.equal(s.status, 'expired');
});

test('service : borne occupée, arrêt de la STM32 en fin de recharge', async () => {
  let now = 0;
  let currentA = 0;
  const stops = [];
  const service = new SessionService({
    meter: { readAll: async () => [{ role: 'borne', currentA }] },
    charger: { stopCharge: async () => stops.push(now) },
    grid,
    chargerSettings: { efficiency: 0.9 },
    clock: () => now,
    pollMs: 0, // pas de minuterie : tick() appelé à la main
    logger: { info() {}, warn() {}, error() {} },
  });

  assert.equal(service.isBusy(), false);
  await service.start(profile, plan);
  assert.equal(service.isBusy(), true);
  assert.equal(service.view().status, 'waiting');

  currentA = 16;
  await service.tick();
  assert.equal(service.view().status, 'charging');

  now = 300 * MIN;
  await service.tick();
  assert.equal(service.view().status, 'completed');
  assert.equal(stops.length, 1); // STOP envoyé à la STM32
  assert.equal(service.isBusy(), true); // occupée jusqu'à libération

  await service.release();
  assert.equal(service.view().status, 'idle');
});

test('service : un défaut STM32 termine la session même en attente du véhicule', async () => {
  let alerts = [];
  const stops = [];
  const service = new SessionService({
    meter: { readAll: async () => [{ role: 'borne', currentA: 0 }] },
    charger: { stopCharge: async () => stops.push('stop') },
    grid,
    chargerSettings: { efficiency: 0.9 },
    clock: () => 0,
    pollMs: 0,
    monitor: { alerts: () => alerts },
    logger: { info() {}, warn() {}, error() {} },
  });
  await service.start(profile, plan);

  // Carte muette : la STM32 se protège seule, la session continue
  alerts = [{ severity: 'error', code: 'CHARGER_OFFLINE' }];
  await service.tick();
  assert.equal(service.view().status, 'waiting');

  alerts = [{ severity: 'error', code: 'FAULT_EMERGENCY_STOP' }];
  await service.tick();
  assert.equal(service.view().status, 'completed');
  assert.equal(service.view().endReason, 'fault');
  assert.equal(stops.length, 1); // autorisation retirée (registre 13 bit 0 = 0)
});
