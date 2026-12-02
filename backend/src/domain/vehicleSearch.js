/**
 * Moteur de recherche de véhicules (module PUR : aucune entrée/sortie).
 *
 * Ce qu'il sait faire :
 *   - ignorer accents, majuscules, tirets et ponctuation       « citroen c5-x » = « Citroën C5 X »
 *   - mots incomplets (début de mot)                           « merc gl »      -> Mercedes GLA / GLC / GLE
 *   - fautes de frappe (1 à 2 lettres)                         « mercedez », « peugot », « toyta »
 *   - mots collés ou séparés                                   « a250e », « xc 60 », « x5 »
 *   - alias et noms en arabe                                   « vw », « benz », « مرسيدس », « تويوتا »
 *   - année                                                    « tucson 2022 » (dans la plage d'années)
 *   - mots inutiles ignorés s'ils ne correspondent à rien      « hybride », « phev », « voiture », « classe »
 *   - classement par pertinence (correspondance exacte d'abord)
 */

// ---------------------------------------------------------------------------
// Normalisation
// ---------------------------------------------------------------------------

/** Minuscules, sans accents ; lettres arabes unifiées ; ponctuation -> espace. */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // accents latins
    .replace(/[ً-ٰٟـ]/g, '') // voyelles arabes et tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^a-z0-9ء-ي]+/g, ' ')
    .trim();
}

const compact = (text) => text.replace(/\s+/g, '');

// ---------------------------------------------------------------------------
// Alias (remplacés dans la requête avant la recherche)
// ---------------------------------------------------------------------------

const RAW_ALIASES = {
  volkswagen: ['vw', 'volks', 'فولكس فاجن', 'فولكسفاجن', 'فولكس واجن', 'فولكس'],
  mercedes: ['merco', 'benz', 'mb', 'مرسيدس', 'مرسيدس بنز', 'مارسيدس'],
  bmw: ['بي ام دبليو', 'بي ام', 'بيام', 'ب م و'],
  toyota: ['تويوتا'],
  peugeot: ['بيجو', 'بيجوت'],
  renault: ['رينو'],
  kia: ['كيا'],
  hyundai: ['هيونداي', 'هونداي', 'هيونداى'],
  volvo: ['فولفو'],
  audi: ['اودي'],
  jeep: ['جيب'],
  ford: ['فورد'],
  mitsubishi: ['ميتسوبيشي', 'متسوبيشي'],
  citroen: ['سيتروين', 'ستروين'],
  opel: ['اوبل'],
  porsche: ['بورش', 'بورشه'],
  skoda: ['سكودا'],
  seat: ['سيات'],
  cupra: ['كوبرا'],
  lexus: ['لكزس'],
  mazda: ['مازدا'],
  honda: ['هوندا'],
  byd: ['بي واي دي', 'بيد'],
  chery: ['شيري', 'cherry'],
  mg: ['ام جي'],
  mini: ['ميني'],
  'land rover': ['لاند روفر', 'landrover', 'lr'],
  'land rover range rover': ['range rover', 'رنج روفر', 'رينج روفر', 'rangerover'],
  suzuki: ['سوزوكي'],
  'lynk co': ['لينك', 'lynk and co', 'lynkco'],
  jaecoo: ['جايكو'],
  ds: ['دي اس'],
};

/** [alias normalisé, remplacement], les plus longs d'abord (« مرسيدس بنز » avant « مرسيدس »). */
const ALIASES = Object.entries(RAW_ALIASES)
  .flatMap(([target, aliases]) => aliases.map((alias) => [normalize(alias), target]))
  .sort((a, b) => b[0].length - a[0].length);

export function applyAliases(normalizedQuery) {
  let text = ` ${normalizedQuery} `;
  for (const [alias, target] of ALIASES) {
    text = text.replaceAll(` ${alias} `, ` ${target} `);
  }
  return text.trim();
}

/** Mots qui ne doivent pas éliminer un véhicule s'ils ne correspondent à rien. */
export const OPTIONAL_WORDS = new Set(
  [
    'hybride', 'hybrid', 'hybrides', 'rechargeable', 'plug', 'in', 'plugin', 'phev', 'voiture',
    'car', 'auto', 'classe', 'class', 'serie', 'series', 'de', 'la', 'le', 'the', 'e',
    'هجين', 'هايبرد', 'هايبريد', 'سياره', 'كهربائي',
  ].map(normalize),
);

// ---------------------------------------------------------------------------
// Distance d'édition (fautes de frappe), avec inversion de 2 lettres
// ---------------------------------------------------------------------------

export function editDistance(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const d = Array.from({ length: rows }, (_, i) => [i, ...Array(cols - 1).fill(0)]);
  for (let j = 0; j < cols; j++) d[0][j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/**
 * Nombre de fautes tolérées selon la longueur du mot tapé.
 * Aucune pour les mots avec chiffres : « 3008 » ne doit pas trouver « 300 » ni « 308 ».
 */
const allowedTypos = (word) => {
  if (/\d/.test(word)) return 0;
  return word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0;
};

// ---------------------------------------------------------------------------
// Index et score
// ---------------------------------------------------------------------------

/** Prépare un véhicule pour la recherche (fait une seule fois). */
export function indexVehicle(vehicle) {
  const text = normalize([vehicle.brand, vehicle.model, ...(vehicle.aliases ?? [])].join(' '));
  const brand = normalize(vehicle.brand);
  const [from, to] = String(vehicle.years ?? '')
    .split('-')
    .map((y) => Number.parseInt(y, 10));
  return {
    vehicle,
    tokens: text.split(' '),
    brandTokens: brand.split(' '),
    compact: compact(text),
    yearFrom: Number.isFinite(from) ? from : null,
    yearTo: Number.isFinite(to) ? to : Number.isFinite(from) ? from : null,
  };
}

/**
 * Score d'un mot de la requête pour un véhicule (0 = aucune correspondance).
 * Plus c'est exact, plus le score est élevé.
 */
function scoreWord(word, entry) {
  // Année : « 2022 » correspond si elle est dans la plage de production
  if (/^(19|20)\d\d$/.test(word) && entry.yearFrom) {
    const year = Number(word);
    if (year >= entry.yearFrom && year <= (entry.yearTo ?? year)) return 6;
  }

  let best = 0;
  const typos = allowedTypos(word);
  for (const token of entry.tokens) {
    if (token === word) return 10;
    if (token.startsWith(word)) best = Math.max(best, 7);
    else if (typos > 0) {
      // faute de frappe sur le mot entier ou sur le début du mot (mot incomplet)
      const distance = Math.min(
        editDistance(word, token),
        editDistance(word, token.slice(0, word.length)),
        editDistance(word, token.slice(0, word.length + 1)),
      );
      if (distance <= typos) best = Math.max(best, 4 - distance);
    }
  }
  // Mot collé / partie d'un modèle : « a250e », « xc60 », « tfsi »
  const minLength = /^\d+$/.test(word) ? 1 : 2;
  if (best < 5 && word.length >= minLength && entry.compact.includes(word)) best = 5;
  return best;
}

/** Score total d'un véhicule pour la requête, ou 0 s'il ne correspond pas. */
function scoreVehicle(words, joined, entry) {
  let total = 0;
  for (const word of words) {
    const score = scoreWord(word, entry);
    if (score === 0 && !OPTIONAL_WORDS.has(word)) {
      // Dernier recours : la requête entière collée (« x 5 » -> « x5 »)
      return joined.length >= 2 && entry.compact.includes(joined) ? 8 : 0;
    }
    total += score;
  }
  // Bonus si la marque est citée : les véhicules de cette marque passent devant
  if (words.some((w) => entry.brandTokens.includes(w))) total += 3;
  return total;
}

/**
 * Recherche dans une liste de véhicules indexés.
 * @param {ReturnType<typeof indexVehicle>[]} index
 * @param {string} query
 * @param {number} limit
 */
export function searchVehicles(index, query, limit = 20) {
  const words = applyAliases(normalize(query)).split(' ').filter(Boolean);
  if (words.length === 0) return [];
  // Requête faite uniquement de mots optionnels (« hybride ») : on les garde obligatoires
  const meaningful = words.some((w) => !OPTIONAL_WORDS.has(w));
  const joined = compact(words.join(''));

  return index
    .map((entry) => ({
      entry,
      score: meaningful ? scoreVehicle(words, joined, entry) : words.every((w) => scoreWord(w, entry)) ? 1 : 0,
    }))
    .filter((r) => r.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.entry.vehicle.brand.localeCompare(b.entry.vehicle.brand) ||
        a.entry.vehicle.model.localeCompare(b.entry.vehicle.model, undefined, { numeric: true }),
    )
    .slice(0, limit)
    .map((r) => r.entry.vehicle);
}

// ---------------------------------------------------------------------------
// Outils réutilisés par la recherche sur Internet (services/web)
// ---------------------------------------------------------------------------

/** Mots d'une requête, normalisés et avec alias appliqués. */
export function queryWords(query) {
  return applyAliases(normalize(query)).split(' ').filter(Boolean);
}

/**
 * Score de correspondance de quelques mots avec un nom quelconque
 * (« tucson » / « Tucson IV (facelift 2024) »). 0 = aucun mot ne correspond.
 */
export function matchScore(words, name) {
  const text = normalize(name);
  const entry = { tokens: text.split(' '), compact: compact(text), yearFrom: null };
  return words.reduce((total, word) => total + scoreWord(word, entry), 0);
}
