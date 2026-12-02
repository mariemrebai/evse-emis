/**
 * Construction de l'application Express (séparée de server.js pour
 * pouvoir la tester sans ouvrir de port réseau).
 *
 * Express 5 transmet automatiquement les erreurs des routes `async`
 * au gestionnaire d'erreurs : pas besoin de try/catch dans les routes.
 */
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { profileRoutes } from './api/routes/profileRoutes.js';
import { vehicleRoutes } from './api/routes/vehicleRoutes.js';
import { settingsRoutes } from './api/routes/settingsRoutes.js';
import { chargeRoutes } from './api/routes/chargeRoutes.js';
import { errorHandler } from './api/errorHandler.js';

/**
 * @param {object} container services créés par createContainer()
 * @param {object} options
 * @param {string} [options.staticDir] build du frontend React à servir
 */
export function createApp(container, { staticDir, logger = console } = {}) {
  const app = express();
  app.use(express.json());

  app.use('/api/profiles', profileRoutes(container.profiles));
  app.use('/api/vehicles', vehicleRoutes(container.vehicles, container.webFinder));
  app.use('/api/settings', settingsRoutes(container.settings));
  app.use('/api', chargeRoutes(container.charging, container.sessions));
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route inconnue.', code: 'UNKNOWN_ROUTE' }));

  // En production, le backend sert aussi l'interface React compilée :
  // Chromium (mode kiosque) n'a qu'à ouvrir http://localhost:3000
  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    // Toute autre URL renvoie index.html (navigation gérée par React)
    app.use((_req, res) => res.sendFile(join(staticDir, 'index.html')));
  }

  app.use(errorHandler(logger));
  return app;
}
