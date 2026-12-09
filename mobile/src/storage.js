/**
 * Petit stockage local (borne suivie, dernier état connu, langue).
 * localStorage peut être indisponible (navigation privée) : on ignore l'erreur.
 */
import { parseLink } from './link.js';

export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(`evse.mobile.${key}`);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(`evse.mobile.${key}`);
      else localStorage.setItem(`evse.mobile.${key}`, JSON.stringify(value));
    } catch {
      /* stockage indisponible */
    }
  },
};

/**
 * Version web : le lien du QR code ouvre directement cette page.
 * Le jeton est lu dans l'URL puis retiré de la barre d'adresse.
 * La borne est alors celle qui sert la page (server = '' : adresses relatives).
 */
export function takeLinkFromUrl() {
  const link = parseLink(window.location.href);
  if (!link) return null;
  history.replaceState(null, '', window.location.pathname);
  return { server: '', token: link.token };
}
