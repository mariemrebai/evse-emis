/**
 * Extraction des caractéristiques véhicule depuis des pages web
 * (module PUR : reçoit du HTML/texte, ne fait aucune requête).
 *
 * Sources prises en charge :
 *   - auto-data.net : listes marques / modèles / générations / versions,
 *                     puis fiche technique (batterie, années de production)
 *   - texte libre (ex. Wikipédia) : puissance du chargeur embarqué en kW
 *
 * Si la structure d'un site change, seul ce fichier est à adapter.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Décode les entités HTML courantes (&amp; &#39; &#x2013;...). */
export function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

/** HTML -> texte brut sur une ligne. */
export function htmlToText(html) {
  return decodeEntities(
    String(html)
      .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const clean = (html) => htmlToText(html);

/** « 2009 - 2013 » -> {from: 2009, to: 2013} ; « 2024 - » -> {from: 2024, to: null} */
export function parseYearRange(text) {
  const years = String(text ?? '').match(/(19|20)\d\d/g)?.map(Number) ?? [];
  if (years.length === 0) return { from: null, to: null };
  const openEnded = /-\s*$/.test(String(text).trim()) || years.length === 1;
  return { from: years[0], to: openEnded ? null : years[years.length - 1] };
}

// ---------------------------------------------------------------------------
// auto-data.net : listes
// ---------------------------------------------------------------------------

/** Page /en/allbrands -> [{name, url}] */
export function parseAutoDataBrands(html) {
  const re = /<a\s[^>]*?class="marki_blok"\s+href="(\/en\/[^"]+-brand-\d+)"[\s\S]*?<strong>([\s\S]*?)<\/strong>/g;
  return [...html.matchAll(re)].map(([, url, name]) => ({ name: clean(name), url }));
}

/**
 * Page marque (modèles) ou page modèle (générations) -> [{name, url, from, to}]
 * @param {'model'|'generation'} kind
 */
export function parseAutoDataRows(html, kind) {
  // Format 1 : frise chronologique (modèles ayant plusieurs générations)
  const gantt = new RegExp(
    `<a\\s[^>]*?class="gantt-row"\\s+href="(/en/[^"]+-${kind}-\\d+)"\\s+title="([^"]*)"[\\s\\S]*?<small>([\\s\\S]*?)</small>`,
    'g',
  );
  // Format 2 : vignettes (ex. modèle n'ayant qu'une génération)
  const block = new RegExp(
    `<a\\s[^>]*?class="${kind}[^"]*"\\s+href="(/en/[^"]+-${kind}-\\d+)"\\s+title="([^"]*?)(?: - Technical[^"]*)?"[\\s\\S]*?<span\\s+class="${kind}-years[^"]*">([\\s\\S]*?)</span>`,
    'g',
  );
  const rows = new Map();
  for (const [, url, title, years] of [...html.matchAll(gantt), ...html.matchAll(block)]) {
    if (rows.has(url)) continue;
    // « 1985 - 2012, 2014 - » : plusieurs périodes -> on garde la première et la dernière année
    const periods = clean(years).split(',');
    const first = parseYearRange(periods[0]);
    const last = parseYearRange(periods[periods.length - 1]);
    rows.set(url, { name: decodeEntities(title).trim(), url, from: first.from, to: last.to });
  }
  return [...rows.values()];
}

/** Page génération -> versions [{name, url, from, to}] */
export function parseAutoDataModifications(html) {
  const re =
    /<a\s[^>]*?class="modification[^"]*"\s+href="(\/en\/[^"]+-\d+)"[^>]*>[\s\S]*?<span\s+class="tit">([\s\S]*?)<\/span>\s*<span\s+class="modification-years[^"]*">([\s\S]*?)<\/span>/g;
  return [...html.matchAll(re)].map(([, url, name, years]) => {
    const { from, to } = parseYearRange(clean(years));
    return { name: clean(name), url, from, to };
  });
}

/** Version hybride rechargeable ? (« Plug-in Hybrid », « PHEV », « eHybrid », « DM-i »...) */
export function isPlugInHybrid(name) {
  return /plug-?in|phev|e-?hybrid|\bdm-?i\b|\b4xe\b|e-tense|recharge|tfsi ?e\b/i.test(name);
}

// ---------------------------------------------------------------------------
// auto-data.net : fiche technique
// ---------------------------------------------------------------------------

/** Fiche technique -> { 'Gross battery capacity': '13.8 kWh', ... } */
export function parseAutoDataSpecs(html) {
  const re = /<div\s+class="par">([\s\S]*?)<\/div>\s*<div\s+class="val">([\s\S]*?)<\/div>/g;
  const specs = {};
  for (const [, key, value] of html.matchAll(re)) {
    const k = clean(key);
    if (k && !(k in specs)) specs[k] = clean(value);
  }
  return specs;
}

/** « 13.8 kWh » -> 13.8 */
const firstNumber = (text) => {
  const match = String(text ?? '').match(/\d+(?:[.,]\d+)?/);
  return match ? Number(match[0].replace(',', '.')) : null;
};

/**
 * Fiche technique -> caractéristiques utiles à la borne.
 * La capacité NETTE (utilisable) est préférée à la capacité brute.
 */
export function autoDataSpecsToVehicle(specs) {
  const battery = firstNumber(specs['Net (usable) battery capacity']) ?? firstNumber(specs['Gross battery capacity']);
  const start = parseYearRange(specs['Start of production']).from;
  const end = parseYearRange(specs['End of production']).from;
  return {
    brand: specs.Brand ?? null,
    model: specs.Model ?? null,
    generation: specs.Generation ?? null,
    modification: specs['Modification (Engine)'] ?? null,
    batteryKwh: battery,
    yearFrom: start,
    yearTo: end,
    isPlugIn: /PHEV|plug-?in/i.test(`${specs['Powertrain Architecture'] ?? ''} ${specs['Modification (Engine)'] ?? ''}`),
  };
}

/** Nom de version raccourci pour l'affichage : « 1.6T (268 Hp) PHEV HTRAC AWD ». */
export function shortModification(name) {
  return String(name ?? '')
    .replace(/plug-?in hybrid/gi, 'PHEV')
    .replace(/\b(automatic|e-cvt|cvt|dct|dsg|steptronic|tiptronic|g?-?tronic|\d+g-tronic)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Chargeur embarqué (texte libre : Wikipédia, fiches constructeur...)
// ---------------------------------------------------------------------------

const KW = String.raw`(\d{1,2}(?:[.,]\d{1,2})?)\s?-?kW`;
const CHARGER_PATTERNS = [
  new RegExp(String.raw`${KW}\s*(?:on-?board|onboard|built-in|AC)\s*charg`, 'gi'),
  new RegExp(String.raw`(?:on-?board|onboard)\s*charg\w*[^.]{0,60}?${KW}`, 'gi'),
  new RegExp(String.raw`AC\s*charg\w*[^.]{0,50}?${KW}`, 'gi'),
  new RegExp(String.raw`chargeur\s*(?:embarqu\w*|AC)[^.]{0,50}?${KW}`, 'gi'),
  new RegExp(String.raw`${KW}\s*chargeur`, 'gi'),
];

/**
 * Cherche la puissance du chargeur embarqué dans un texte.
 * Retourne la valeur la plus citée (entre 2 et 22 kW), ou null.
 */
export function extractChargerKw(text) {
  const votes = new Map();
  for (const pattern of CHARGER_PATTERNS) {
    for (const match of String(text).matchAll(pattern)) {
      const kw = Number(match[1].replace(',', '.'));
      if (kw >= 2 && kw <= 22) votes.set(kw, (votes.get(kw) ?? 0) + 1);
    }
  }
  if (votes.size === 0) return null;
  return [...votes].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

/** Calibres usuels des chargeurs embarqués (A). */
const COMMON_CURRENTS = [10, 13, 16, 20, 25, 32];

/**
 * Puissance AC du chargeur -> courant max et nombre de phases.
 * Au-delà de 7,4 kW (32 A monophasé), le chargeur est forcément triphasé.
 */
export function chargerToCurrent(acKw, voltageV = 230) {
  const phases = acKw > 7.4 ? 3 : 1;
  const exact = (acKw * 1000) / (voltageV * phases);
  // Calibre usuel immédiatement supérieur : 3,3 kW (14,3 A) -> 16 A ; 7,2 kW (31,3 A) -> 32 A
  const maxCurrentA = COMMON_CURRENTS.find((c) => c >= exact - 0.5) ?? Math.round(exact);
  return { phases, maxCurrentA: Math.min(80, Math.max(6, maxCurrentA)) };
}
