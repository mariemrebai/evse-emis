/**
 * Wikipédia (API officielle, faite pour être interrogée par des programmes) :
 * cherche la puissance du chargeur embarqué dans l'article du modèle.
 *
 * Wikipédia exige un User-Agent qui identifie clairement le programme
 * (sinon réponse 429) : voir WIKIPEDIA_USER_AGENT dans container.js.
 */
import { extractChargerKw } from '../../domain/webSpecParser.js';

const API = 'https://en.wikipedia.org/w/api.php';
const DAY = 24 * 3600 * 1000;
const PAUSE_AFTER_REFUSAL_MS = 2 * 60 * 1000;

export class WikipediaSource {
  name = 'wikipedia.org';

  constructor(http, cache) {
    this.http = http;
    this.cache = cache;
    this.pausedUntil = 0; // après un refus (429), on laisse Wikipédia tranquille un moment
  }

  /** Requête sans nouvelle tentative : la borne ne doit pas attendre. */
  async #get(params) {
    if (Date.now() < this.pausedUntil) throw new Error('pause après un refus de Wikipédia');
    try {
      return await this.http.getJson(`${API}?${new URLSearchParams({ ...params, format: 'json' })}`, { retries: 0 });
    } catch (err) {
      this.pausedUntil = Date.now() + PAUSE_AFTER_REFUSAL_MS;
      throw err;
    }
  }

  /** @returns {Promise<{kw:number, url:string}|null>} */
  async chargerKw(brand, model) {
    const key = `wiki:charger:${brand} ${model}`.toLowerCase();
    const cached = await this.cache.get(key, 30 * DAY);
    if (cached !== undefined) return cached;

    const search = await this.#get({
      action: 'query',
      list: 'search',
      srsearch: `${brand} ${model} plug-in hybrid charger`,
      srlimit: '3',
    });
    let result = null;
    for (const { title } of search.query?.search ?? []) {
      const data = await this.#get({ action: 'query', prop: 'extracts', explaintext: '1', titles: title });
      const text = Object.values(data.query?.pages ?? {})[0]?.extract ?? '';
      const kw = extractChargerKw(text);
      if (kw) {
        result = { kw, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` };
        break;
      }
    }
    await this.cache.set(key, result);
    return result;
  }
}
