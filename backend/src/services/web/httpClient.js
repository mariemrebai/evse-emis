/**
 * Client HTTP pour la recherche sur Internet : délai maximal, taille
 * maximale de page et identification du robot (User-Agent).
 */
import { ExternalServiceError } from '../../domain/errors.js';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 EVSE-Kiosk/1.0';

export class HttpClient {
  /**
   * @param {object} [options]
   * @param {number} [options.timeoutMs] délai max par requête
   * @param {number} [options.maxBytes]  taille max d'une page
   * @param {typeof fetch} [options.fetchImpl] remplaçable dans les tests
   */
  constructor({ timeoutMs = 10000, maxBytes = 3_000_000, userAgent = DEFAULT_USER_AGENT, fetchImpl = fetch } = {}) {
    this.timeoutMs = timeoutMs;
    this.maxBytes = maxBytes;
    this.userAgent = userAgent;
    this.fetch = fetchImpl;
  }

  async getText(url, { retries = 2 } = {}) {
    let response;
    for (let attempt = 0; ; attempt++) {
      try {
        response = await this.fetch(url, {
          headers: { 'User-Agent': this.userAgent, 'Accept-Language': 'en-US,en;q=0.9,fr;q=0.8' },
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        throw new ExternalServiceError(`Site injoignable (${new URL(url).hostname}) : ${err.message}`);
      }
      // Trop de requêtes : on patiente (Retry-After si fourni) puis on réessaie
      if (response.status !== 429 || attempt >= retries) break;
      const waitS = Math.min(Number(response.headers.get('retry-after')) || attempt + 1, 5);
      await new Promise((resolve) => setTimeout(resolve, waitS * 1000));
    }
    if (!response.ok) {
      throw new ExternalServiceError(`Réponse ${response.status} de ${new URL(url).hostname}`);
    }
    const text = await response.text();
    return text.length > this.maxBytes ? text.slice(0, this.maxBytes) : text;
  }

  async getJson(url, options) {
    return JSON.parse(await this.getText(url, options));
  }
}

/** Exécute fn sur chaque élément avec au plus `limit` requêtes en parallèle. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
