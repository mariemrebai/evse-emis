/**
 * Utilitaires de lecture/écriture de fichiers JSON.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Lit un fichier JSON ; retourne `fallback` si le fichier n'existe pas. */
export async function readJsonFile(filePath, fallback) {
  try {
    return JSON.parse(await readFile(filePath, 'utf-8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

/**
 * Écrit un fichier JSON de façon atomique (fichier temporaire puis
 * renommage) : en cas de coupure de courant, l'ancien fichier reste intact.
 */
export async function writeJsonFileAtomic(filePath, data) {
  await mkdir(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  await writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await rename(tmpPath, filePath);
}
