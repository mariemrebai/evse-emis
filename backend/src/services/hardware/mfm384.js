/**
 * Centrale de mesure Selec MFM384-R-C : table Modbus des mesures.
 * Module PUR : décodage, aucune entrée/sortie.
 *
 * Input registers (fonction 04), adresses 3xxxx de la datasheet (30000 = 0x00).
 * Chaque mesure est un float32 sur 2 registres, « LSB on lower address » :
 * mot de poids faible à l'adresse basse (ordre CDAB).
 *
 * Une seule lecture de 60 registres (0x00 à 0x3B) suffit pour tout ce que
 * la borne affiche.
 */
import { floatLowWordFirst } from './stm32Registers.js';

export const MFM384_BLOCK = { address: 0x00, count: 0x3c };

export const MFM384 = {
  V1: 0x00, V2: 0x02, V3: 0x04,
  I1: 0x10, I2: 0x12, I3: 0x14,
  KW_TOTAL: 0x2a,
  PF_AVERAGE: 0x36,
  FREQUENCY: 0x38,
  IMPORT_KWH: 0x3a,
};

const round = (x, digits) => (Number.isFinite(x) ? Math.round(x * 10 ** digits) / 10 ** digits : null);

/**
 * Décode le bloc 0x00..0x3B.
 * @param {number[]} r registres lus à partir de 0x00
 */
export function decodeMfm384Block(r) {
  if (!Array.isArray(r) || r.length < MFM384_BLOCK.count) {
    throw new Error(`MFM384 : ${MFM384_BLOCK.count} registres attendus`);
  }
  const f = (address) => floatLowWordFirst(r[address], r[address + 1]);
  const currents = [MFM384.I1, MFM384.I2, MFM384.I3].map((a) => round(f(a), 2));
  return {
    voltagesV: [MFM384.V1, MFM384.V2, MFM384.V3].map((a) => round(f(a), 1)),
    currentsA: currents,
    maxCurrentA: Math.max(...currents.map((c) => c ?? 0)),
    powerKw: round(f(MFM384.KW_TOTAL), 3),
    powerFactor: round(f(MFM384.PF_AVERAGE), 2),
    frequencyHz: round(f(MFM384.FREQUENCY), 2),
    energyKwh: round(f(MFM384.IMPORT_KWH), 2),
  };
}
