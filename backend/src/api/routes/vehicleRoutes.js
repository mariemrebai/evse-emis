/**
 * Moteur de recherche véhicule.
 *
 *   GET /api/vehicles?q=peugeot 3008       -> catalogue local (instantané, hors ligne)
 *   GET /api/vehicles/web?q=tucson phev    -> recherche sur Internet (quelques secondes)
 *   GET /api/vehicles/brands               -> marques disponibles [{brand, count}]
 */
import { Router } from 'express';

const MAX_RESULTS = 30;

export function vehicleRoutes(vehicles, webFinder) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await vehicles.search(String(req.query.q ?? ''), MAX_RESULTS));
  });

  router.get('/brands', async (_req, res) => {
    res.json(await vehicles.brands());
  });

  router.get('/web', async (req, res) => {
    const query = String(req.query.q ?? '').trim();
    if (query.length < 2 || !webFinder) return res.json([]);
    res.json(await webFinder.find(query));
  });

  return router;
}
