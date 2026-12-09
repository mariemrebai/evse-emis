/**
 * Lien de suivi contenu dans le QR code de la borne :
 *   https://<adresse de la borne>/m/#t=<jeton>
 *
 * Il donne à la fois l'ADRESSE de la borne et le JETON de la session.
 * L'application Android n'a donc aucune adresse écrite en dur : elle
 * fonctionne quel que soit le tunnel choisi (Cloudflare, ngrok...).
 *
 * @returns {{server: string, token: string}|null}
 */
export function parseLink(text) {
  try {
    const url = new URL(String(text).trim());
    const token = /[#&]t=([\w-]+)/.exec(url.hash)?.[1];
    if (!token || !/^https?:$/.test(url.protocol)) return null;
    return { server: url.origin, token };
  } catch {
    return null;
  }
}
