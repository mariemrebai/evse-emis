/**
 * Stockage des profils dans un fichier JSON (data/profiles.json).
 * Pour passer à une base de données (SQLite...), il suffit d'écrire une
 * autre classe respectant le contrat ProfileRepository.
 */
import { ProfileRepository } from '../contracts.js';
import { readJsonFile, writeJsonFileAtomic } from './jsonFile.js';

export class JsonProfileRepository extends ProfileRepository {
  constructor(filePath) {
    super();
    this.filePath = filePath;
  }

  async list() {
    const profiles = await readJsonFile(this.filePath, []);
    return profiles.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  async get(id) {
    const profiles = await this.list();
    return profiles.find((p) => p.id === id) ?? null;
  }

  async save(profile) {
    const profiles = await this.list();
    const index = profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) profiles[index] = profile;
    else profiles.push(profile);
    await writeJsonFileAtomic(this.filePath, profiles);
  }

  async delete(id) {
    const profiles = await this.list();
    const remaining = profiles.filter((p) => p.id !== id);
    if (remaining.length === profiles.length) return false;
    await writeJsonFileAtomic(this.filePath, remaining);
    return true;
  }
}
