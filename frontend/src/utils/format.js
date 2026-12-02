/**
 * Petites fonctions d'affichage indépendantes de la langue.
 * Les nombres, durées et heures sont formatés par usePreferences()
 * (formatNumber, formatDuration, formatTime) selon la langue choisie.
 */

/** Résumé d'un véhicule pour l'affichage. */
export function vehicleLabel(vehicle) {
  return `${vehicle.brand} ${vehicle.model}`;
}

/** Initiale d'un nom (avatar). */
export function initial(name = '') {
  return name.trim().charAt(0).toUpperCase() || '?';
}

/** Couleur d'avatar stable pour un nom donné (teinte HSL). */
export function avatarHue(name = '') {
  const HUES = [158, 199, 262, 330, 24, 45, 186, 290];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return HUES[hash % HUES.length];
}
