/**
 * Suivi d'une session de recharge (module PUR : aucune entrée/sortie).
 *
 * États :
 *   waiting   -> recharge confirmée, la borne attend que le véhicule tire du courant
 *   charging  -> courant détecté sur la MFM « borne » : recharge en cours
 *   completed -> objectif atteint, véhicule qui ne charge plus, ou arrêt demandé
 *   expired   -> véhicule jamais branché dans le délai imparti
 *
 * Pendant la recharge, l'énergie fournie est intégrée à partir du courant
 * mesuré : énergie batterie = énergie réseau × rendement, d'où le % actuel
 * et le temps restant.
 */

export const ACTIVE_STATUSES = ['waiting', 'charging'];
/** La borne reste « occupée » tant que la session n'est pas libérée. */
export const BUSY_STATUSES = ['waiting', 'charging', 'completed'];

export const DEFAULT_SESSION_RULES = {
  plugThresholdA: 1, // au-dessus : le véhicule charge
  waitTimeoutMs: 10 * 60 * 1000, // véhicule non branché après 10 min -> annulation
  idleTimeoutMs: 60 * 1000, // plus de courant pendant 1 min -> recharge terminée
};

const round = (x, digits) => Math.round(x * 10 ** digits) / 10 ** digits;

/**
 * Crée une session à partir d'un plan de recharge autorisé.
 * @param {object} profile  {id, name, vehicle}
 * @param {object} plan     résultat de ChargeCalculator.compute (authorized = true)
 * @param {number} now      horodatage (ms)
 */
export function createSession(profile, plan, now) {
  return {
    status: 'waiting',
    profileId: profile.id,
    name: profile.name,
    vehicle: profile.vehicle,
    startSoc: plan.currentSoc,
    targetSoc: plan.targetSoc,
    socNow: plan.currentSoc,
    chargeCurrentA: plan.chargeCurrentA,
    plannedPowerKw: plan.powerKw,
    energyKwh: 0,
    powerKw: 0,
    currentA: 0,
    remainingH: plan.durationH,
    createdAt: now,
    startedAt: null,
    endedAt: null,
    endReason: null,
    lastUpdate: now,
    lowCurrentSince: null,
  };
}

/** Temps restant (h) pour atteindre l'objectif à la puissance donnée. */
function remainingHours(session, powerKw, efficiency) {
  const remainingBatteryKwh = ((session.targetSoc - session.socNow) / 100) * session.vehicle.batteryKwh;
  const effectivePower = powerKw > 0.2 ? powerKw : session.plannedPowerKw;
  return effectivePower > 0 ? remainingBatteryKwh / efficiency / effectivePower : null;
}

/**
 * Met à jour la session avec une nouvelle mesure du courant de la borne.
 * @param {object} session
 * @param {{currentA: number, now: number}} reading
 * @param {{voltageV: number, phases: number, efficiency: number}} grid
 * @param {object} [rules] voir DEFAULT_SESSION_RULES
 * @returns {object} nouvelle session (l'ancienne n'est pas modifiée)
 */
export function advanceSession(session, { currentA, now }, grid, rules = DEFAULT_SESSION_RULES) {
  if (!ACTIVE_STATUSES.includes(session.status)) return session;

  const next = { ...session, currentA: round(currentA, 1), lastUpdate: now };
  const phases = Math.min(grid.phases, session.vehicle.phases ?? 1);
  const powerKw = (grid.voltageV * currentA * phases) / 1000;
  const charging = currentA >= rules.plugThresholdA;

  if (session.status === 'waiting') {
    if (charging) {
      return { ...next, status: 'charging', startedAt: now, powerKw: round(powerKw, 2) };
    }
    if (now - session.createdAt > rules.waitTimeoutMs) {
      return { ...next, status: 'expired', endedAt: now, endReason: 'not-plugged' };
    }
    return next;
  }

  // --- charging ---
  const hours = Math.max(0, now - session.lastUpdate) / 3_600_000;
  next.energyKwh = session.energyKwh + powerKw * hours;
  next.powerKw = round(powerKw, 2);
  const gainedPercent = ((next.energyKwh * grid.efficiency) / session.vehicle.batteryKwh) * 100;
  next.socNow = Math.min(session.targetSoc, session.startSoc + gainedPercent);
  next.remainingH = remainingHours(next, powerKw, grid.efficiency);

  if (next.socNow >= session.targetSoc) {
    return { ...next, status: 'completed', endedAt: now, endReason: 'target', remainingH: 0 };
  }

  // Le véhicule ne tire plus de courant (batterie pleine selon lui, ou débranché)
  if (!charging) {
    next.lowCurrentSince = session.lowCurrentSince ?? now;
    if (now - next.lowCurrentSince > rules.idleTimeoutMs) {
      return { ...next, status: 'completed', endedAt: now, endReason: 'vehicle', remainingH: 0 };
    }
  } else {
    next.lowCurrentSince = null;
  }
  return next;
}

/** Vue de la session envoyée à l'interface (valeurs arrondies). */
export function sessionView(session, now) {
  if (!session) return { status: 'idle' };
  return {
    status: session.status,
    name: session.name,
    vehicle: { brand: session.vehicle.brand, model: session.vehicle.model, batteryKwh: session.vehicle.batteryKwh },
    startSoc: session.startSoc,
    targetSoc: session.targetSoc,
    socNow: Math.floor(session.socNow),
    chargeCurrentA: session.chargeCurrentA,
    currentA: session.currentA,
    powerKw: session.powerKw,
    energyKwh: round(session.energyKwh, 2),
    remainingH: session.remainingH === null ? null : round(session.remainingH, 3),
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    endReason: session.endReason,
    elapsedH: session.startedAt ? round(((session.endedAt ?? now) - session.startedAt) / 3_600_000, 3) : 0,
  };
}
