/**
 * Borne publique : si personne ne touche l'écran pendant `timeoutMs`,
 * on revient à l'écran d'accueil (choix du profil).
 *
 * Pendant les `warnMs` dernières millisecondes, le hook renvoie le nombre
 * de secondes restantes : l'application affiche un avertissement
 * (« Retour à l'accueil dans 10 s ») ; toucher l'écran annule le retour.
 *
 * @returns {number|null} secondes avant le retour, ou null hors avertissement
 */
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

export function useIdleReturn(timeoutMs = 2 * 60 * 1000, homePath = '/', keepPaths = [], warnMs = 15000) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [secondsLeft, setSecondsLeft] = useState(null);
  const keep = keepPaths.join('|');

  useEffect(() => {
    setSecondsLeft(null);
    // Écrans qui restent affichés (ex. suivi de la recharge en cours)
    if (pathname === homePath || keep.split('|').includes(pathname)) return undefined;

    let deadline = 0;
    const restart = () => {
      deadline = Date.now() + timeoutMs;
      setSecondsLeft(null);
    };
    const timer = setInterval(() => {
      const left = deadline - Date.now();
      if (left <= 0) navigate(homePath, { replace: true });
      else if (left <= warnMs) setSecondsLeft(Math.ceil(left / 1000));
    }, 250);

    const events = ['pointerdown', 'keydown'];
    events.forEach((e) => window.addEventListener(e, restart));
    restart();

    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, restart));
    };
  }, [pathname, homePath, keep, timeoutMs, warnMs, navigate]);

  return secondsLeft;
}
