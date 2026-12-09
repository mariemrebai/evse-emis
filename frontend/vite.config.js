import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// En développement (`npm run dev`), les appels /api sont redirigés vers
// le backend Node.js. En production, le backend sert directement dist/.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:3000' },
    // Attendre qu'un fichier soit entièrement écrit avant de l'envoyer à la page :
    // sinon un fichier CSS lu à moitié fait perdre les couleurs de l'écran ouvert.
    watch: {
      awaitWriteFinish: { stabilityThreshold: 300, pollInterval: 100 },
    },
  },
});
