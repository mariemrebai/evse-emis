import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Deux versions du même code :
//   npm run build          -> dist/         version web (PWA), servie par le backend sous /m/
//   npm run build:native   -> dist-native/  version embarquée dans l'application Android (Capacitor)
// En développement : http://localhost:5174/m/ ; les appels /api vont au backend.
export default defineConfig(({ mode }) => ({
  base: mode === 'native' ? './' : '/m/',
  plugins: [react()],
  build: { outDir: mode === 'native' ? 'dist-native' : 'dist' },
  server: {
    port: 5174,
    host: true, // accessible depuis un téléphone sur le même Wi-Fi pendant le développement
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
}));
