/**
 * Accès à l'API mobile de la borne (lecture seule).
 * @param {{server: string, token: string}} link  server = '' pour la version web
 * @returns {Promise<object|null>} état de la session, ou null si elle est
 *          terminée / libérée (le jeton n'est plus valable)
 * @throws {Error} si la borne est injoignable
 */
export async function fetchSession({ server, token }) {
  const res = await fetch(`${server}/api/mobile/session`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'ngrok-skip-browser-warning': '1', // évite la page d'avertissement si le tunnel est ngrok
    },
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
