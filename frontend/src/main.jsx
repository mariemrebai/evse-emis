import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
// Polices intégrées au build : affichage identique même sans Internet
import '@fontsource-variable/inter';
import '@fontsource-variable/noto-sans-arabic';
import App from './App.jsx';
import { PreferencesProvider } from './i18n/PreferencesContext.jsx';
import './styles/global.css';

// Borne tactile : on bloque le menu contextuel (appui long)
window.addEventListener('contextmenu', (e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <PreferencesProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </PreferencesProvider>
  </React.StrictMode>,
);
