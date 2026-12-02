import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editDistance, indexVehicle, normalize, searchVehicles } from '../src/domain/vehicleSearch.js';

const v = (brand, model, years, aliases) => ({ brand, model, years, aliases });
const index = [
  v('Mercedes-Benz', 'A 250 e', '2020-2024', ['Classe A']),
  v('Mercedes-Benz', 'GLC 300 e', '2023-2025'),
  v('Peugeot', '3008 Hybrid', '2020-2023'),
  v('Peugeot', '308 Hybrid', '2021-2024'),
  v('Volkswagen', 'Tiguan eHybrid', '2021-2023'),
  v('Volvo', 'XC60 Recharge T8', '2022-2024'),
  v('Toyota', 'RAV4 Plug-in', '2021-2024'),
  v('Citroën', 'C5 X Hybrid', '2022-2025'),
  v('Mitsubishi', 'Outlander PHEV', '2019-2021'),
  v('Mitsubishi', 'Outlander PHEV', '2022-2025'),
].map(indexVehicle);

const find = (query) => searchVehicles(index, query).map((x) => `${x.brand} ${x.model}`);

test('normalisation : accents, ponctuation, lettres arabes', () => {
  assert.equal(normalize('Citroën C5-X'), 'citroen c5 x');
  assert.equal(normalize('أودي'), 'اودي');
});

test('distance d’édition avec inversion de lettres', () => {
  assert.equal(editDistance('peugot', 'peugeot'), 1);
  assert.equal(editDistance('tiugan', 'tiguan'), 1);
});

test('fautes de frappe', () => {
  assert.equal(find('mercedez')[0], 'Mercedes-Benz A 250 e');
  assert.deepEqual(find('toyta rav'), ['Toyota RAV4 Plug-in']);
  assert.deepEqual(find('tiugan'), ['Volkswagen Tiguan eHybrid']);
});

test('les nombres ne sont pas approximés', () => {
  assert.deepEqual(find('3008'), ['Peugeot 3008 Hybrid']);
});

test('mots collés ou séparés', () => {
  assert.deepEqual(find('a250e'), ['Mercedes-Benz A 250 e']);
  assert.deepEqual(find('xc 60'), ['Volvo XC60 Recharge T8']);
  assert.deepEqual(find('citroen c5x'), ['Citroën C5 X Hybrid']);
});

test('alias et arabe', () => {
  assert.deepEqual(find('vw tiguan'), ['Volkswagen Tiguan eHybrid']);
  assert.equal(find('مرسيدس').length, 2);
  assert.deepEqual(find('بيجو 3008'), ['Peugeot 3008 Hybrid']);
  assert.equal(find('classe a')[0], 'Mercedes-Benz A 250 e');
});

test('début de mot et mots optionnels', () => {
  assert.deepEqual(find('merc glc'), ['Mercedes-Benz GLC 300 e']);
  assert.deepEqual(find('hybride tiguan'), ['Volkswagen Tiguan eHybrid']);
});

test('filtre par année', () => {
  const results = searchVehicles(index, 'outlander 2020');
  assert.equal(results.length, 1);
  assert.equal(results[0].years, '2019-2021');
});

test('aucun résultat pour une recherche sans rapport', () => {
  assert.deepEqual(find('zzzz'), []);
  assert.deepEqual(find('   '), []);
});
