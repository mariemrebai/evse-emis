/**
 * Recherche d'un véhicule sur Internet (cas d'usage).
 *
 *   1. auto-data.net   -> versions hybrides rechargeables, batterie, années
 *   2. chargeur AC     -> Wikipédia, sinon même modèle dans le fichier local,
 *                         sinon valeur prudente estimée (3,7 kW, 16 A, mono)
 *   3. mémorisation    -> les véhicules trouvés sont ajoutés au catalogue
 *                         local (data/vehicles-web.json) : la prochaine
 *                         recherche les trouvera même sans Internet.
 *
 * Chaque véhicule indique ses sources et les valeurs estimées, pour que
 * l'interface demande à l'utilisateur de les vérifier.
 */
import { normalize } from '../../domain/vehicleSearch.js';
import { VehicleWebFinder } from '../contracts.js';
import { chargerToCurrent } from '../../domain/webSpecParser.js';

const DAY = 24 * 3600 * 1000;
const DEFAULT_CHARGER_KW = 3.7; // valeur la plus répandue sur les hybrides rechargeables

export class WebVehicleFinder extends VehicleWebFinder {
  /**
   * @param {object} deps
   * @param {import('./autoDataSource.js').AutoDataSource} deps.specsSource
   * @param {import('./wikipediaSource.js').WikipediaSource} deps.chargerSource
   * @param {import('../repositories/localVehicleCatalog.js').LocalVehicleCatalog} deps.catalog
   * @param {import('./webCache.js').WebCache} deps.cache
   */
  constructor({ specsSource, chargerSource, catalog, cache, logger = console }) {
    super();
    this.specsSource = specsSource;
    this.chargerSource = chargerSource;
    this.catalog = catalog;
    this.cache = cache;
    this.logger = logger;
  }

  /** Chargeur embarqué d'un modèle : Wikipédia, catalogue local, ou estimation. */
  async #charger(brand, baseModel) {
    try {
      const wiki = await this.chargerSource.chargerKw(brand, baseModel);
      if (wiki) {
        return { acMaxPowerKw: wiki.kw, ...chargerToCurrent(wiki.kw), from: this.chargerSource.name, url: wiki.url };
      }
    } catch (err) {
      this.logger.warn?.(`Wikipédia indisponible : ${err.message}`);
    }

    const [local] = await this.catalog.search(`${brand} ${baseModel}`, 1, { includeLearned: false });
    if (local && normalize(local.brand) === normalize(brand)) {
      const { acMaxPowerKw, maxCurrentA, phases } = local;
      return { acMaxPowerKw, maxCurrentA, phases, from: 'catalogue local', estimated: true };
    }
    return { acMaxPowerKw: DEFAULT_CHARGER_KW, ...chargerToCurrent(DEFAULT_CHARGER_KW), from: null, estimated: true };
  }

  /** @returns {Promise<object[]>} véhicules trouvés (VehicleSpec + sources) */
  async find(query) {
    const key = `find:${normalize(query)}`;
    const cached = await this.cache.get(key, 30 * DAY);
    if (cached) return cached;

    // Marque probable d'après le catalogue local, si l'utilisateur ne l'a pas tapée
    const [hint] = await this.catalog.search(query, 1);
    const found = await this.specsSource.find(query, { brandHint: hint?.brand });
    const chargers = new Map();
    const vehicles = [];
    for (const v of found) {
      const modelKey = `${v.brand}|${v.baseModel}`;
      if (!chargers.has(modelKey)) chargers.set(modelKey, await this.#charger(v.brand, v.baseModel));
      const charger = chargers.get(modelKey);
      vehicles.push({
        brand: v.brand,
        model: v.model,
        years: `${v.yearFrom ?? ''}-${v.yearTo ?? new Date().getFullYear()}`,
        batteryKwh: v.batteryKwh,
        acMaxPowerKw: charger.acMaxPowerKw,
        maxCurrentA: charger.maxCurrentA,
        phases: charger.phases,
        estimated: charger.estimated ? ['acMaxPowerKw', 'maxCurrentA', 'phases'] : [],
        sources: [
          { name: this.specsSource.name, url: v.sourceUrl },
          ...(charger.url ? [{ name: charger.from, url: charger.url }] : []),
        ],
      });
    }

    await this.cache.set(key, vehicles);
    if (vehicles.length > 0) await this.catalog.learn(vehicles);
    return vehicles;
  }
}
