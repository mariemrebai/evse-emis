/**
 * Table Modbus de la STM32 (esclave 14), d'après registreModbus.txt.
 * Module PUR : décodage des registres, aucune entrée/sortie.
 *
 *   0      EVSE_STATE
 *   1      CP_STATUS_EVENT      octet haut = état CP, octet bas = dernier événement
 *   2      PP_STATUS_CALIBRE    octet haut = état PP, octet bas = calibre du câble
 *   3      CP_MAX_VOLTAGE       mV (lu en int16 : -12 V en état F)
 *   4      CP_DUTY_CYCLE
 *   5      MEASURED_CURRENT_MA  écrit par le Raspberry Pi
 *   6-7    TEMPERATURE          float32, registre 6 = mot bas
 *   8      CONTACTOR_DIAGNOSTIC
 *   9      LOCK_PINS
 *   10     LOCK_STATE
 *   11-12  FAULT_MASK           32 bits, registre 11 = bits 0-15
 *   13     RPI_COMMANDS         écrit par le Raspberry Pi
 *   14     OFFERED_CURRENT_MA
 *
 * Confirmé par le document technique de la borne (sections 1.3 à 1.5, 4 et 10) :
 * valeurs des états, bits des registres 8, 9 et 13, duty en %, défauts 0 à 15.
 * Les bits 16 à 31 du FAULT_MASK ne sont pas encore documentés.
 */

export const STM32_REGISTER_COUNT = 15;

export const REG = {
  EVSE_STATE: 0,
  CP_STATUS_EVENT: 1,
  PP_STATUS_CALIBRE: 2,
  CP_MAX_VOLTAGE: 3,
  CP_DUTY_CYCLE: 4,
  MEASURED_CURRENT_MA: 5,
  TEMPERATURE_LOW: 6,
  TEMPERATURE_HIGH: 7,
  CONTACTOR_DIAGNOSTIC: 8,
  LOCK_PINS: 9,
  LOCK_STATE: 10,
  FAULT_MASK_LOW: 11,
  FAULT_MASK_HIGH: 12,
  RPI_COMMANDS: 13,
  OFFERED_CURRENT_MA: 14,
};

/** Registre 13, bit 0 = autorisation de charge (modifié bit à bit par le Pi). */
export const COMMAND_BITS = { AUTHORIZE: 0x0001 };

export const EVSE_STATES = ['INIT', 'IDLE', 'STANDBY', 'STARTING', 'CHARGING', 'STOPPING', 'FAULT'];
export const CP_STATES = ['NO_VALID', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'D1', 'D2', 'E', 'F'];
export const CP_EVENTS = [
  'NONE', 'ILLEGAL_TRANSITION', 'TYPICAL_PLUG_IN', 'SIMPLIFIED_PLUG_IN', 'UNPLUG_NO_LOAD',
  'UNPLUG_UNDER_LOAD', 'ALLOW_CHARGING', 'RESUME_CHARGING', 'EV_REQ_CHARGING', 'EV_STOP_CHARGING',
  'EV_CANCEL_CHARGING', 'EVSE_STOP_REQ', 'EVSE_DISABLE_STANDBY', 'EVSE_DISABLE_IDLE',
  'EV_CONFIRM_STOP', 'PLC_MODEM_WAKEUP', 'PILOT_FAULT', 'PILOT_FAULT_RECOVERY',
];
export const PP_STATES = ['DISCONNECTED', 'CONNECTED', 'FAULT'];
export const LOCK_STATES = [
  'UNLOCKED', 'LOCKED', 'ENGAGING', 'RETRACTING', 'TIMEOUT_LOCK', 'TIMEOUT_UNLOCK',
  'TAMPER_UNLOCKED', 'TAMPER_LOCKED',
];
/** Bits 0 à 15 du FAULT_MASK. Les bits 16 à 31 ne sont pas encore documentés. */
export const FAULT_BITS = [
  'CONTACTOR_FAIL_CLOSE', 'CONTACTOR_TIMEOUT', 'CONTACTOR_WELDED', 'MCB_TRIP', 'RCD_TRIP',
  'EMERGENCY_STOP', 'RAIL_5V', 'RAIL_12V', 'RAIL_N12V', 'OVERTEMPERATURE', 'OVERCURRENT',
  'PP_INVALID', 'LATCH_JAM', 'LATCH_UNEXPECTED', 'PILOT_ERROR', 'CP_WITHOUT_PP',
];

const enumName = (list, value) => list[value] ?? `UNKNOWN_${value}`;
const int16 = (value) => (value & 0x8000 ? value - 0x10000 : value);

/** float32 sur deux registres, mot de poids faible à l'adresse basse. */
export function floatLowWordFirst(low, high) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt16BE(high, 0);
  buffer.writeUInt16BE(low, 2);
  return buffer.readFloatBE(0);
}

/** Moteur du verrou selon IN1 / IN2 (spec « Logique de commande du verrou motorisé »). */
function lockMotor(in1, in2) {
  if (in1 && in2) return 'BRAKING';
  if (in2) return 'LOCKING'; // IN1 = 0, IN2 = 1 : fermeture
  if (in1) return 'UNLOCKING'; // IN1 = 1, IN2 = 0 : ouverture
  return 'IDLE';
}

/**
 * Décode les 15 registres de la STM32.
 * @param {number[]} r registres 0 à 14
 */
export function decodeStm32Registers(r) {
  if (!Array.isArray(r) || r.length < STM32_REGISTER_COUNT) {
    throw new Error(`STM32 : ${STM32_REGISTER_COUNT} registres attendus`);
  }
  const faultMask = (r[REG.FAULT_MASK_LOW] | (r[REG.FAULT_MASK_HIGH] << 16)) >>> 0;
  const faults = [];
  for (let bit = 0; bit < 32; bit += 1) {
    if (faultMask & (1 << bit)) faults.push({ bit, code: FAULT_BITS[bit] ?? 'UNDOCUMENTED' });
  }
  const pins = r[REG.LOCK_PINS];
  const in1 = Boolean(pins & 0x1);
  const in2 = Boolean(pins & 0x2);
  const temperature = floatLowWordFirst(r[REG.TEMPERATURE_LOW], r[REG.TEMPERATURE_HIGH]);
  const ppState = enumName(PP_STATES, r[REG.PP_STATUS_CALIBRE] >> 8);

  return {
    evseState: enumName(EVSE_STATES, r[REG.EVSE_STATE]),
    cp: {
      state: enumName(CP_STATES, r[REG.CP_STATUS_EVENT] >> 8),
      event: enumName(CP_EVENTS, r[REG.CP_STATUS_EVENT] & 0xff),
      voltageMv: int16(r[REG.CP_MAX_VOLTAGE]),
      dutyPercent: r[REG.CP_DUTY_CYCLE], // en % (100 = continu, 27 = 16 A)
    },
    pp: {
      state: ppState,
      cableA: ppState === 'CONNECTED' ? r[REG.PP_STATUS_CALIBRE] & 0xff : 0,
    },
    measuredCurrentMa: r[REG.MEASURED_CURRENT_MA],
    temperatureC: Number.isFinite(temperature) ? Math.round(temperature * 10) / 10 : null,
    // bit 0 = commande (PB9), bit 1 = retour auxiliaire (PB8), 1 = fermé
    contactor: {
      command: Boolean(r[REG.CONTACTOR_DIAGNOSTIC] & 0x1),
      feedback: Boolean(r[REG.CONTACTOR_DIAGNOSTIC] & 0x2),
    },
    // bit 0 = IN1 (PB14), bit 1 = IN2 (PB15), bit 2 = contact PC7 (1 = verrouillé)
    lock: {
      state: enumName(LOCK_STATES, r[REG.LOCK_STATE]),
      in1,
      in2,
      pc7: Boolean(pins & 0x4),
      motor: lockMotor(in1, in2),
    },
    faultMask,
    faults,
    commands: {
      raw: r[REG.RPI_COMMANDS],
      authorized: Boolean(r[REG.RPI_COMMANDS] & COMMAND_BITS.AUTHORIZE),
    },
    offeredCurrentMa: r[REG.OFFERED_CURRENT_MA],
    registers: r.slice(0, STM32_REGISTER_COUNT),
  };
}
