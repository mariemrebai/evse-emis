/**
 * Recharge et mesures.
 *
 *   POST /api/charge/prepare  body : {profileId, currentSoc, targetSoc?}
 *        -> calcule le plan (temps estimé...) ; rien n'est envoyé à la STM32
 *   POST /api/charge/start    body : idem
 *        -> confirmation : envoie Irecharge à la STM32 et démarre la session
 *   POST /api/charge/stop     -> arrêt de la recharge en cours
 *   GET  /api/session         -> état de la borne : idle | waiting | charging | completed
 *   POST /api/session/release -> libère la borne après une recharge terminée
 *   GET  /api/station         -> borne libre/occupée + puissance disponible maintenant
 *   GET  /api/measurements    -> courants lus sur les MFM
 *   GET  /api/station/status  -> état complet lu sur le bus RS485 : STM32
 *                                (registres décodés), MFM, alertes (défauts)
 */
import { Router } from 'express';

export function chargeRoutes(charging, sessions, monitor) {
  const router = Router();

  router.post('/charge/prepare', async (req, res) => {
    res.json(await charging.prepareCharge(req.body ?? {}));
  });

  router.post('/charge/start', async (req, res) => {
    res.json(await charging.startCharge(req.body ?? {}));
  });

  router.post('/charge/stop', async (_req, res) => {
    res.json(await charging.stopCharge());
  });

  router.get('/session', (_req, res) => {
    res.json(sessions.view());
  });

  router.post('/session/release', async (_req, res) => {
    res.json(await sessions.release());
  });

  router.get('/station', async (_req, res) => {
    res.json(await charging.readStation());
  });

  router.get('/station/status', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(monitor.snapshot());
  });

  router.get('/measurements', async (_req, res) => {
    res.json(await charging.readMeasurements());
  });

  return router;
}
