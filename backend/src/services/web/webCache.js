/**
 * Cache disque des recherches sur Internet (data/web-cache.json).
 * Évite de réinterroger les sites pour une même recherche et rend
 * les réponses instantanées la deuxième fois.
 */
import { readJsonFile, writeJsonFileAtomic } from '../repositories/jsonFile.js';

const MAX_ENTRIES = 500;

export class WebCache {
  constructor(filePath) {
    this.filePath = filePath;
    this.entries = null;
    this.saving = Promise.resolve();
  }

  async #load() {
    this.entries ??= await readJsonFile(this.filePath, {});
    return this.entries;
  }

  /** Valeur en cache si elle a moins de maxAgeMs, sinon undefined. */
  async get(key, maxAgeMs) {
    const entry = (await this.#load())[key];
    if (!entry || Date.now() - entry.at > maxAgeMs) return undefined;
    return entry.value;
  }

  async set(key, value) {
    const entries = await this.#load();
    entries[key] = { at: Date.now(), value };
    // On garde les entrées les plus récentes
    const keys = Object.keys(entries);
    if (keys.length > MAX_ENTRIES) {
      keys
        .sort((a, b) => entries[a].at - entries[b].at)
        .slice(0, keys.length - MAX_ENTRIES)
        .forEach((k) => delete entries[k]);
    }
    this.saving = this.saving.then(() => writeJsonFileAtomic(this.filePath, entries)).catch(() => {});
    return this.saving;
  }
}
