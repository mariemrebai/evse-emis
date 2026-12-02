/**
 * Point d'entrée du backend : `npm start`
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContainer } from './container.js';
import { createApp } from './app.js';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.EVSE_DATA_DIR ?? join(rootDir, 'data');
const staticDir = join(rootDir, '..', 'frontend', 'dist');

const container = await createContainer(dataDir);
const app = createApp(container, { staticDir });

const port = Number(process.env.PORT ?? container.config.server.port);
// Écoute uniquement en local : l'API n'est pas exposée sur le réseau.
app.listen(port, '127.0.0.1', () => {
  console.info(`Borne EVSE prête sur http://localhost:${port} (mode ${container.config.mode})`);
});
