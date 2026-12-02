import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  autoDataSpecsToVehicle,
  chargerToCurrent,
  extractChargerKw,
  isPlugInHybrid,
  parseAutoDataModifications,
  parseAutoDataRows,
  parseAutoDataSpecs,
  shortModification,
} from '../src/domain/webSpecParser.js';
import { WebVehicleFinder } from '../src/services/web/webVehicleFinder.js';
import { WebCache } from '../src/services/web/webCache.js';
import { LocalVehicleCatalog } from '../src/services/repositories/localVehicleCatalog.js';

// Extraits simplifiés de pages auto-data.net (structure réelle)
const MODEL_PAGE = `
<a class="gantt-row" href="/en/hyundai-tucson-iv-generation-7995" title="Hyundai Tucson IV"><span><b>IV</b> <small>2020 - 2024</small></span></a>
<a id="1"
   class="generation lgreen"
   href="/en/byd-seal-u-generation-9649"
   title="BYD Seal U - Technical Specs"> <strong class="tit">BYD Seal U</strong>
   <span class="generation-years cur">2024 - </span></a>`;

const GENERATION_PAGE = `
<a class="modification lgreen" href="/en/tucson-1.6t-268hp-plug-in-hybrid-51909" title="x"> <span>
  <span class="tit">1.6T (268 Hp) Plug-in Hybrid HTRAC AWD Automatic</span>
  <span class="modification-years cur">2024 - </span></span></a>
<a class="modification lgreen" href="/en/tucson-2.5l-187hp-51906" title="y"> <span>
  <span class="tit">2.5L (187 Hp) Automatic</span> <span class="modification-years cur">2024 - </span></span></a>`;

const SPECS_PAGE = `
<div class="row"><div class="par">Brand </div><div class="val">Hyundai </div></div>
<div class="row"><div class="par">Model </div><div class="val">Tucson </div></div>
<div class="row"><div class="par">Generation </div><div class="val">Tucson IV (facelift 2024) </div></div>
<div class="row"><div class="par">Modification (Engine) </div><div class="val">1.6T (268 Hp) Plug-in Hybrid HTRAC AWD Automatic </div></div>
<div class="row"><div class="par">Start of production </div><div class="val">March, 2024 </div></div>
<div class="row"><div class="par">Powertrain Architecture </div><div class="val">PHEV (Plug-in Hybrid Electric Vehicle) </div></div>
<div class="row"><div class="par">Gross battery capacity </div><div class="val">13.8 kWh </div></div>`;

test('auto-data : générations (2 formats) et versions', () => {
  const rows = parseAutoDataRows(MODEL_PAGE, 'generation');
  assert.deepEqual(
    rows.map((r) => [r.name, r.from, r.to]),
    [
      ['Hyundai Tucson IV', 2020, 2024],
      ['BYD Seal U', 2024, null],
    ],
  );
  const mods = parseAutoDataModifications(GENERATION_PAGE);
  assert.equal(mods.length, 2);
  assert.deepEqual(mods.filter((m) => isPlugInHybrid(m.name)).map((m) => m.name), [
    '1.6T (268 Hp) Plug-in Hybrid HTRAC AWD Automatic',
  ]);
});

test('auto-data : fiche technique', () => {
  const v = autoDataSpecsToVehicle(parseAutoDataSpecs(SPECS_PAGE));
  assert.equal(v.brand, 'Hyundai');
  assert.equal(v.batteryKwh, 13.8);
  assert.equal(v.yearFrom, 2024);
  assert.equal(v.isPlugIn, true);
  assert.equal(shortModification(v.modification), '1.6T (268 Hp) PHEV HTRAC AWD');
});

test('chargeur embarqué dans un texte libre', () => {
  assert.equal(extractChargerKw('It has a 7.2 kW on-board charger.'), 7.2);
  assert.equal(extractChargerKw('Le chargeur embarqué de 3,7 kW permet...'), 3.7);
  assert.equal(extractChargerKw('The engine produces 132 kW.'), null);
});

test('puissance AC -> courant et phases', () => {
  assert.deepEqual(chargerToCurrent(3.3), { phases: 1, maxCurrentA: 16 });
  assert.deepEqual(chargerToCurrent(7.4), { phases: 1, maxCurrentA: 32 });
  assert.deepEqual(chargerToCurrent(11), { phases: 3, maxCurrentA: 16 });
});

test('recherche Internet : sources, estimation, cache et mémorisation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'evse-web-'));
  await writeFile(join(dir, 'vehicles.json'), '[]');
  const catalog = new LocalVehicleCatalog(join(dir, 'vehicles.json'), join(dir, 'vehicles-web.json'));
  let calls = 0;
  const specsSource = {
    name: 'auto-data.net',
    async find() {
      calls++;
      return [
        {
          brand: 'Hyundai',
          baseModel: 'Tucson',
          model: 'Tucson IV 1.6T PHEV',
          yearFrom: 2021,
          yearTo: 2024,
          batteryKwh: 13.8,
          sourceUrl: 'https://www.auto-data.net/en/x',
        },
      ];
    },
  };
  const chargerSource = { name: 'wikipedia.org', chargerKw: async () => null }; // rien trouvé
  const finder = new WebVehicleFinder({ specsSource, chargerSource, catalog, cache: new WebCache(join(dir, 'c.json')) });

  const [vehicle] = await finder.find('tucson phev');
  assert.equal(vehicle.batteryKwh, 13.8);
  assert.equal(vehicle.years, '2021-2024');
  assert.equal(vehicle.acMaxPowerKw, 3.7); // valeur prudente par défaut
  assert.deepEqual(vehicle.estimated, ['acMaxPowerKw', 'maxCurrentA', 'phases']);
  assert.equal(vehicle.sources[0].name, 'auto-data.net');

  await finder.find('Tucson  PHEV'); // même recherche -> cache
  assert.equal(calls, 1);

  // Mémorisé : retrouvé ensuite dans le catalogue local, sans Internet
  const [local] = await catalog.search('tucson');
  assert.equal(local.model, 'Tucson IV 1.6T PHEV');
  assert.deepEqual(local.estimated, ['acMaxPowerKw', 'maxCurrentA', 'phases']);
});
