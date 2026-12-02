import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChargeCalculator } from '../src/domain/chargeCalculator.js';
import { createChargeRequest } from '../src/domain/models.js';

const vehicle = {
  brand: 'Test',
  model: 'PHEV',
  batteryKwh: 13.8,
  acMaxPowerKw: 7.2,
  maxCurrentA: 32,
  phases: 1,
};

const makeCalculator = (gridOverrides = {}) =>
  new ChargeCalculator(
    { imaxA: 32, safetyMarginA: 1, voltageV: 230, phases: 1, ...gridOverrides },
    { minCurrentA: 6, maxCurrentA: 32, efficiency: 0.9, defaultTargetSoc: 100 },
  );

test('Irecharge = Imax - Iconsommation - marge', () => {
  const plan = makeCalculator().compute(vehicle, createChargeRequest(20, 80, 100), 10);
  assert.equal(plan.authorized, true);
  assert.equal(plan.availableA, 21);
  assert.equal(plan.chargeCurrentA, 21);
});

test('Irecharge est limité par le courant max du véhicule', () => {
  const smallCar = { ...vehicle, maxCurrentA: 16 };
  const plan = makeCalculator().compute(smallCar, createChargeRequest(20, 80, 100), 2);
  assert.equal(plan.chargeCurrentA, 16);
});

test('recharge refusée sous 6 A', () => {
  const plan = makeCalculator().compute(vehicle, createChargeRequest(20, 80, 100), 27);
  assert.equal(plan.authorized, false);
  assert.equal(plan.chargeCurrentA, 0);
  assert.match(plan.message, /insuffisant/);
});

test('énergie et durée estimées', () => {
  // 13.8 kWh × 60 % / 0.9 = 9.2 kWh ; P = 230 V × 21 A = 4.83 kW ; t = 1.9 h
  const plan = makeCalculator().compute(vehicle, createChargeRequest(20, 80, 100), 10);
  assert.equal(plan.energyKwh, 9.2);
  assert.equal(plan.powerKw, 4.83);
  assert.equal(plan.durationH, 1.9);
});

test('puissance limitée par le chargeur embarqué du véhicule', () => {
  const slowCar = { ...vehicle, acMaxPowerKw: 3.7 };
  const plan = makeCalculator().compute(slowCar, createChargeRequest(0, 100, 100), 0);
  assert.equal(plan.powerKw, 3.7);
});

test('un changement de Imax est pris en compte sans recréer le calculateur', () => {
  const grid = { imaxA: 32, safetyMarginA: 0, voltageV: 230, phases: 1 };
  const calc = new ChargeCalculator(grid, {
    minCurrentA: 6, maxCurrentA: 32, efficiency: 1, defaultTargetSoc: 100,
  });
  grid.imaxA = 20;
  assert.equal(calc.compute(vehicle, createChargeRequest(0, 50, 100), 5).chargeCurrentA, 15);
});

test('validation des pourcentages', () => {
  assert.deepEqual(createChargeRequest('35', '', 100), { currentSoc: 35, targetSoc: 100 });
  assert.throws(() => createChargeRequest('', 80, 100), /actuel/);
  assert.throws(() => createChargeRequest(120, undefined, 100), /entre 0 et 100/);
  assert.throws(() => createChargeRequest(80, 50, 100), /supérieur/);
});
