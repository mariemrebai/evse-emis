/**
 * Recherche sur auto-data.net : marque -> modèle -> générations -> versions
 * hybrides rechargeables -> fiche technique (batterie, années).
 *
 * Le site ne propose pas de recherche exploitable sans navigateur : on
 * navigue donc dans ses pages comme le ferait un visiteur, avec peu de
 * requêtes (au plus ~10 par recherche) et un cache.
 */
import { editDistance, matchScore, normalize, OPTIONAL_WORDS, queryWords } from '../../domain/vehicleSearch.js';
import {
  autoDataSpecsToVehicle,
  isPlugInHybrid,
  parseAutoDataBrands,
  parseAutoDataModifications,
  parseAutoDataRows,
  parseAutoDataSpecs,
  shortModification,
} from '../../domain/webSpecParser.js';
import { mapLimit } from './httpClient.js';

const BASE_URL = 'https://www.auto-data.net';
const DAY = 24 * 3600 * 1000;
const PARALLEL = 3;

const isYear = (word) => /^(19|20)\d\d$/.test(word);

/** Une marque correspond si son 1er mot est dans la requête (exact ou 1 faute). */
function brandScore(brandName, words) {
  const tokens = normalize(brandName).split(' ');
  const hit = (token) => words.some((w) => w === token || (token.length >= 5 && editDistance(w, token) <= 1));
  if (!hit(tokens[0])) return 0;
  return tokens.filter(hit).length * 10 + tokens[0].length;
}

export class AutoDataSource {
  name = 'auto-data.net';

  /**
   * @param {import('./httpClient.js').HttpClient} http
   * @param {import('./webCache.js').WebCache} cache
   */
  constructor(http, cache) {
    this.http = http;
    this.cache = cache;
  }

  async #page(path) {
    return this.http.getText(`${BASE_URL}${path}`);
  }

  async #brands() {
    const cached = await this.cache.get('autodata:brands', 7 * DAY);
    if (cached) return cached;
    const brands = parseAutoDataBrands(await this.#page('/en/allbrands'));
    if (brands.length > 0) await this.cache.set('autodata:brands', brands);
    return brands;
  }

  /**
   * @returns {Promise<object[]>} versions hybrides rechargeables trouvées :
   *   {brand, baseModel, model, yearFrom, yearTo, batteryKwh, sourceUrl}
   */
  async find(query, { maxResults = 4, brandHint = null } = {}) {
    let words = queryWords(query);

    // 1) Marque
    const brands = await this.#brands();
    const scored = brands
      .map((b) => ({ ...b, score: brandScore(b.name, words) }))
      .filter((b) => b.score > 0)
      .sort((a, b) => b.score - a.score);
    let brand = scored[0];
    // Pas de marque dans la requête (« tiguan ehybrid ») : marque devinée par le catalogue local
    if (!brand && brandHint) {
      brand = brands.find((b) => normalize(b.name) === normalize(brandHint));
      if (brand) words = [...normalize(brand.name).split(' '), ...words];
    }
    if (!brand) return [];

    const brandTokens = normalize(brand.name).split(' ');
    const rest = words.filter((w) => !brandTokens.includes(w) && brandScore(brand.name, [w]) === 0);
    const year = Number(rest.find(isYear)) || null;
    const modelWords = rest.filter((w) => !isYear(w) && !OPTIONAL_WORDS.has(w));
    if (modelWords.length === 0) return [];

    // 2) Modèle(s) : on garde les meilleurs (ex. « tucson »)
    const models = parseAutoDataRows(await this.#page(brand.url), 'model')
      .map((m) => {
        const shortName = m.name.replace(new RegExp(`^${brand.name}\\s*`, 'i'), '');
        return { ...m, shortName, score: matchScore(modelWords, shortName) };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score || (b.to === null) - (a.to === null) || (b.from ?? 0) - (a.from ?? 0))
      .slice(0, 2);
    if (models.length === 0) return [];

    // 3) Générations récentes (ou celles qui couvrent l'année demandée)
    const generations = [];
    for (const model of models) {
      const list = parseAutoDataRows(await this.#page(model.url), 'generation')
        .filter((g) => !year || ((g.from ?? 0) <= year && year <= (g.to ?? new Date().getFullYear())))
        .sort((a, b) => (b.from ?? 0) - (a.from ?? 0))
        .slice(0, 3);
      generations.push(...list.map((g) => ({ ...g, model })));
    }

    // 4) Versions hybrides rechargeables
    const pages = await mapLimit(generations, PARALLEL, (g) => this.#page(g.url).catch(() => ''));
    const candidates = generations.flatMap((generation, i) =>
      parseAutoDataModifications(pages[i])
        .filter((mod) => isPlugInHybrid(mod.name))
        .filter((mod) => !year || ((mod.from ?? 0) <= year && year <= (mod.to ?? new Date().getFullYear())))
        .map((mod) => ({
          ...mod,
          generation,
          score: matchScore(modelWords, `${generation.name} ${mod.name}`),
        })),
    );
    const best = candidates
      .sort((a, b) => b.score - a.score || (b.from ?? 0) - (a.from ?? 0))
      .slice(0, maxResults);

    // 5) Fiches techniques
    const specsPages = await mapLimit(best, PARALLEL, (mod) => this.#page(mod.url).catch(() => ''));
    return best
      .map((mod, i) => {
        const specs = autoDataSpecsToVehicle(parseAutoDataSpecs(specsPages[i]));
        if (!specs.batteryKwh) return null;
        const generationName = specs.generation ?? mod.generation.name.replace(new RegExp(`^${brand.name}\\s*`, 'i'), '');
        return {
          brand: specs.brand ?? brand.name,
          baseModel: specs.model ?? mod.generation.model.shortName,
          model: `${generationName} ${shortModification(specs.modification ?? mod.name)}`.trim(),
          yearFrom: specs.yearFrom ?? mod.from,
          yearTo: specs.yearTo ?? mod.to,
          batteryKwh: specs.batteryKwh,
          sourceUrl: `${BASE_URL}${mod.url}`,
        };
      })
      .filter(Boolean);
  }
}
