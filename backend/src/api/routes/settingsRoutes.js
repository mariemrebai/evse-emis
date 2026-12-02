/**
 * Réglages de la borne (protégés par code PIN).
 *
 *   POST /api/settings/unlock   body : {pin}          -> vérifie le code
 *   GET  /api/settings                                 -> Imax, marge...
 *   PUT  /api/settings          body : {pin, imaxA, safetyMarginA}
 */
import { Router } from 'express';

export function settingsRoutes(settings) {
  const router = Router();

  router.post('/unlock', (req, res) => {
    settings.checkPin(req.body?.pin);
    res.json({ ok: true });
  });

  router.get('/', (_req, res) => {
    res.json(settings.getGridSettings());
  });

  router.put('/', async (req, res) => {
    const { pin, ...values } = req.body ?? {};
    res.json(await settings.updateGridSettings(pin, values));
  });

  return router;
}
