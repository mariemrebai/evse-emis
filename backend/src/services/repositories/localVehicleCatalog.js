/**
 * Catalogue de véhicules local :
 *   - data/vehicles.json      : base fournie avec la borne (modifiable à la main)
 *   - data/vehicles-web.json  : véhicules trouvés sur Internet et mémorisés
 *                               automatiquement (recherche hors ligne ensuite)
 *
 * La recherche elle-même (fautes de frappe, alias, arabe, classement...)
 * est dans domain/vehicleSearch.js.
 *
 * Les valeurs sont indicatives : l'utilisateur les vérifie et les
 * corrige avant de valider son profil.
 */
import { VehicleCatalog } from '../contracts.js';
import { indexVehicle, normalize, searchVehicles } from '../../domain/vehicleSearch.js';
import { readJsonFile, writeJsonFileAtomic } from './jsonFile.js';

/** Champs renvoyés à l'interface (les alias de recherche restent internes). */
const toSpec = ({ brand, model, years, batteryKwh, acMaxPowerKw, maxCurrentA, phases, estimated, sources }) => ({
  brand,
  model,
  years,
  batteryKwh,
  acMaxPowerKw,
  maxCurrentA,
  phases,
  ...(estimated?.length ? { estimated } : {}),
  ...(sources?.length ? { sources } : {}),
});

const vehicleKey = (v) => normalize(`${v.brand} ${v.model} ${v.years}`);

export class LocalVehicleCatalog extends VehicleCatalog {
  /**
   * @param {string} filePath        base fournie (vehicles.json)
   * @param {string} [learnedPath]   véhicules mémorisés depuis Internet
   */
  constructor(filePath, learnedPath = null) {
    super();
    this.filePath = filePath;
    this.learnedPath = learnedPath;
    this.index = null; // construit à la première recherche
    this.baseIndex = null;
  }

  async #load() {
    if (!this.index) {
      const base = await readJsonFile(this.filePath, []);
      const learned = this.learnedPath ? await readJsonFile(this.learnedPath, []) : [];
      const baseKeys = new Set(base.map(vehicleKey));
      this.baseIndex = base.map(indexVehicle);
      this.index = [...this.baseIndex, ...learned.filter((v) => !baseKeys.has(vehicleKey(v))).map(indexVehicle)];
    }
    return this.index;
  }

  /**
   * Véhicules correspondant à la recherche, les plus pertinents d'abord.
   * @param {object} [options]
   * @param {boolean} [options.includeLearned] inclure les véhicules mémorisés depuis Internet
   */
  async search(query = '', limit = 20, { includeLearned = true } = {}) {
    await this.#load();
    return searchVehicles(includeLearned ? this.index : this.baseIndex, query, limit).map(toSpec);
  }

  /** Marques disponibles avec leur nombre de modèles (boutons de choix rapide). */
  async brands() {
    const counts = new Map();
    for (const { vehicle } of await this.#load()) {
      counts.set(vehicle.brand, (counts.get(vehicle.brand) ?? 0) + 1);
    }
    return [...counts]
      .map(([brand, count]) => ({ brand, count }))
      .sort((a, b) => a.brand.localeCompare(b.brand));
  }

  /** Mémorise des véhicules trouvés sur Internet (sans doublon). */
  async learn(vehicles) {
    if (!this.learnedPath || vehicles.length === 0) return;
    const learned = await readJsonFile(this.learnedPath, []);
    const known = new Set(learned.map(vehicleKey));
    const added = vehicles.filter((v) => !known.has(vehicleKey(v)));
    if (added.length === 0) return;
    await writeJsonFileAtomic(this.learnedPath, [...learned, ...added]);
    this.index = null; // reconstruit à la prochaine recherche
  }
}
