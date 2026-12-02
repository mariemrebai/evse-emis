/**
 * Lecture / écriture de la configuration dans un fichier JSON.
 */
import { DEFAULT_CONFIG } from './defaultConfig.js';
import { readJsonFile, writeJsonFileAtomic } from '../services/repositories/jsonFile.js';

/** Fusion récursive : les valeurs de `override` remplacent celles de `base`. */
function deepMerge(base, override) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) {
    return override === undefined ? base : override;
  }
  const result = { ...base };
  for (const [key, value] of Object.entries(override ?? {})) {
    result[key] = key in base ? deepMerge(base[key], value) : value;
  }
  return result;
}

export class ConfigRepository {
  /** @param {string} filePath chemin du fichier config.json */
  constructor(filePath) {
    this.filePath = filePath;
  }

  /** Charge la configuration (crée le fichier avec les défauts s'il n'existe pas). */
  async load() {
    const stored = await readJsonFile(this.filePath, null);
    const config = deepMerge(DEFAULT_CONFIG, stored ?? {});
    if (stored === null) await this.save(config);
    return config;
  }

  async save(config) {
    await writeJsonFileAtomic(this.filePath, config);
  }
}
