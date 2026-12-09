/**
 * État de la borne lu en direct sur le bus RS485 (GET /api/station/status) :
 * STM32 (états CP/PP, verrou, contacteur, défauts), MFM et alertes.
 *
 * Une seule interrogation pour toute l'application (Provider placé dans
 * App) : le bandeau de défaut, l'écran de recharge et le diagnostic
 * partagent les mêmes données.
 */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { evseApi } from '../api/evseApi.js';

const StationStatusContext = createContext({ status: null, error: null });

export function StationStatusProvider({ pollMs = 1000, children }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let timer;
    const refresh = async () => {
      try {
        const next = await evseApi.getStationStatus();
        if (!cancelled) {
          setStatus(next);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err);
      }
      if (!cancelled) timer = setTimeout(refresh, pollMs);
    };
    refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pollMs]);

  const value = useMemo(() => ({ status, error }), [status, error]);
  return <StationStatusContext.Provider value={value}>{children}</StationStatusContext.Provider>;
}

/** @returns {{status: object|null, error: object|null}} */
export function useStationStatus() {
  return useContext(StationStatusContext);
}

/** Alertes bloquantes (la recharge est impossible). */
export const blockingAlerts = (status) => (status?.alerts ?? []).filter((a) => a.severity === 'error');
