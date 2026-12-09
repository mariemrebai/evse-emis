/**
 * Alertes de la borne à partir de l'état lu sur le bus (module PUR).
 *
 *   severity "error"   : la recharge est impossible (défaut STM32, carte muette...)
 *   severity "warning" : à signaler au technicien, la recharge reste possible
 *
 * Chaque alerte porte un `code` (+ `params`) que l'interface traduit
 * (fr / en / ar), comme les erreurs de l'API.
 */

export const TEMPERATURE_WARNING_C = 65;

/**
 * @param {object} input
 * @param {boolean} input.stm32Online   la STM32 répond sur le bus
 * @param {object|null} input.stm32     état décodé (decodeStm32Registers)
 * @param {boolean} [input.contactorMismatch] commande ≠ retour depuis plus d'1 s
 * @param {{name:string, online:boolean}[]} [input.meters]
 * @returns {{severity:'error'|'warning', code:string, params?:object}[]}
 */
export function computeStationAlerts({ stm32Online, stm32, contactorMismatch = false, meters = [] }) {
  const alerts = [];
  const error = (code, params) => alerts.push({ severity: 'error', code, ...(params && { params }) });
  const warning = (code, params) => alerts.push({ severity: 'warning', code, ...(params && { params }) });

  if (!stm32Online || !stm32) {
    error('CHARGER_OFFLINE');
  } else {
    const faultCodes = new Set(stm32.faults.map((f) => f.code));
    for (const fault of stm32.faults) {
      if (fault.code === 'UNDOCUMENTED') error('FAULT_UNDOCUMENTED', { bit: fault.bit });
      else error(`FAULT_${fault.code}`, { bit: fault.bit });
    }
    if (stm32.evseState === 'FAULT' && stm32.faults.length === 0) error('EVSE_FAULT');

    const lock = stm32.lock.state;
    if (lock.startsWith('TIMEOUT_') && !faultCodes.has('LATCH_JAM')) error(`LOCK_${lock}`);
    if (lock.startsWith('TAMPER_') && !faultCodes.has('LATCH_UNEXPECTED')) error(`LOCK_${lock}`);
    if (lock.startsWith('UNKNOWN_')) warning('LOCK_UNKNOWN', { value: lock });

    if (['E', 'F', 'NO_VALID'].includes(stm32.cp.state) && !faultCodes.has('PILOT_ERROR')) {
      error('CP_ABNORMAL', { state: stm32.cp.state });
    }
    if (stm32.pp.state === 'FAULT' && !faultCodes.has('PP_INVALID')) warning('PP_FAULT');
    if (contactorMismatch) warning('CONTACTOR_MISMATCH');
    if (stm32.temperatureC !== null && stm32.temperatureC >= TEMPERATURE_WARNING_C && !faultCodes.has('OVERTEMPERATURE')) {
      warning('TEMPERATURE_HIGH', { value: stm32.temperatureC });
    }
  }

  for (const meter of meters) {
    if (!meter.online) warning('METER_OFFLINE', { name: meter.name });
  }
  return alerts;
}

/** La recharge est-elle bloquée par une alerte ? */
export const hasBlockingAlert = (alerts) => alerts.some((a) => a.severity === 'error');
