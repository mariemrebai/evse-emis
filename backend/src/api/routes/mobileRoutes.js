/**
 * API de l'application mobile (PWA), seule partie de l'API accessible
 * depuis Internet (voir publicAccessGuard).
 *
 *   GET /api/mobile/session   en-tête  Authorization: Bearer <jeton du QR code>
 *        -> 200 : état de la recharge (même format que GET /api/session)
 *        -> 404 : session terminée et borne libérée, ou jeton invalide
 *
 * Lecture seule : le téléphone ne peut ni démarrer ni arrêter la borne.
 *
 * CORS ouvert : l'application Android (Capacitor) appelle l'API depuis sa
 * propre origine (https://localhost). Sans risque ici : aucun cookie, l'accès
 * repose uniquement sur le jeton envoyé dans l'en-tête Authorization.
 */
import { Router } from 'express';

function cors(req, res, next) {
  res.set({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, ngrok-skip-browser-warning',
    'Access-Control-Max-Age': '600',
  });
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
}

export function mobileRoutes(sessions) {
  const router = Router();
  router.use(cors);

  router.get('/session', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = /^Bearer\s+(.+)$/i.exec(req.get('authorization') ?? '')?.[1]?.trim();
    const view = sessions.viewForToken(token);
    if (!view) {
      return res.status(404).json({ error: 'Session terminée ou lien invalide.', code: 'SESSION_NOT_FOUND' });
    }
    res.json(view);
  });

  return router;
}

/**
 * Défense en profondeur : une requête qui arrive par un tunnel ou un proxy
 * (en-têtes Cf-Connecting-Ip / X-Forwarded-For) n'a accès qu'à l'application
 * mobile. Tout le reste (profils, paramètres, démarrage de la recharge...)
 * reste réservé à l'écran de la borne, même si le tunnel est mal configuré.
 */
const PUBLIC_PATHS = /^\/(m(\/|$)|api\/mobile\/)/;

export function publicAccessGuard() {
  return (req, res, next) => {
    const viaProxy = req.get('cf-connecting-ip') || req.get('x-forwarded-for');
    if (!viaProxy || PUBLIC_PATHS.test(req.path)) return next();
    res.status(404).json({ error: 'Introuvable.', code: 'UNKNOWN_ROUTE' });
  };
}
