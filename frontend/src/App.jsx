/**
 * Routes de l'application (une route = un écran).
 *
 *   /                      choix du profil (accueil)
 *   /profile/new           création de profil
 *   /profile/:id/edit      modification de profil
 *   /charge/:profileId     bienvenue + saisie du % batterie
 *   /result                autorisation + estimation
 *   /session               suivi de la recharge (borne occupée)
 *   /settings              paramètres (Imax STEG)
 *   /diagnostic            diagnostic de la borne (technicien, via Paramètres)
 *
 * Le bandeau StationAlertBanner s'affiche sur tous les écrans quand la
 * borne est en défaut (données lues en direct sur le bus RS485).
 */
import { Route, Routes, Navigate } from 'react-router-dom';
import { useIdleReturn } from './hooks/useIdleReturn.js';
import { ProfileSelectScreen } from './screens/ProfileSelectScreen.jsx';
import { ProfileEditScreen } from './screens/ProfileEditScreen.jsx';
import { ChargeInputScreen } from './screens/ChargeInputScreen.jsx';
import { ChargeResultScreen } from './screens/ChargeResultScreen.jsx';
import { SettingsScreen } from './screens/SettingsScreen.jsx';
import { SessionScreen } from './screens/SessionScreen.jsx';
import { DiagnosticScreen } from './screens/DiagnosticScreen.jsx';
import { StationStatusProvider } from './hooks/useStationStatus.jsx';
import { StationAlertBanner } from './components/StationAlertBanner.jsx';
import { IdleWarning } from './components/IdleWarning.jsx';
import { SleepShield } from './components/SleepShield.jsx';
import { EmisMark } from './components/EmisMark.jsx';

const IDLE_TIMEOUT_MS = 2 * 60 * 1000; // retour à l'accueil après 2 min sans activité
// Veille de l'écran : garder la même durée que SCREEN_OFF_S dans scripts/labwc-autostart
const SCREEN_SLEEP_MS = 5 * 60 * 1000;

export default function App() {
  const secondsLeft = useIdleReturn(IDLE_TIMEOUT_MS, '/', ['/session', '/diagnostic']);

  return (
    <StationStatusProvider>
      <div className="app">
        <StationAlertBanner />
        <Routes>
          <Route path="/" element={<ProfileSelectScreen />} />
          <Route path="/profile/new" element={<ProfileEditScreen />} />
          <Route path="/profile/:id/edit" element={<ProfileEditScreen />} />
          <Route path="/charge/:profileId" element={<ChargeInputScreen />} />
          <Route path="/result" element={<ChargeResultScreen />} />
          <Route path="/session" element={<SessionScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/diagnostic" element={<DiagnosticScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        {secondsLeft !== null && <IdleWarning seconds={secondsLeft} />}
        {/* Signature EMIS en bas de toutes les pages */}
        <EmisMark />
        <SleepShield timeoutMs={SCREEN_SLEEP_MS} />
      </div>
    </StationStatusProvider>
  );
}
