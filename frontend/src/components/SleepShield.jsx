/**
 * Veille de l'écran (borne publique).
 *
 * Après `timeoutMs` sans toucher, un voile noir couvre l'écran. Au même
 * moment, swayidle éteint le rétroéclairage (voir scripts/labwc-autostart).
 *
 * Toucher l'écran le rallume. Ce premier toucher est « absorbé » par le
 * voile : il réveille la borne sans appuyer par erreur sur le bouton situé
 * dessous. Le voile disparaît au relâcher (click), pas à l'appui, pour que
 * toute la séquence pointerdown → pointerup → click reste sur le voile.
 */
import { useEffect, useState } from 'react';

export function SleepShield({ timeoutMs }) {
  const [asleep, setAsleep] = useState(false);

  useEffect(() => {
    if (asleep) return undefined;
    let timer;
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setAsleep(true), timeoutMs);
    };
    const events = ['pointerdown', 'keydown'];
    events.forEach((e) => window.addEventListener(e, restart));
    restart();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, restart));
    };
  }, [asleep, timeoutMs]);

  if (!asleep) return null;

  const swallow = (e) => {
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      className="sleep-shield"
      aria-hidden="true"
      onPointerDown={swallow}
      onPointerUp={swallow}
      onClick={(e) => {
        swallow(e);
        setAsleep(false);
      }}
    />
  );
}
