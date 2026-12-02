/**
 * Calcul du courant de recharge et de l'estimation de durée.
 *
 * Formule du cahier des charges :
 *
 *     Irecharge = Imax(STEG) - Iconsommation(centrale de mesure)
 *
 * Raffinements :
 *   - une marge de sécurité configurable est retirée ;
 *   - Irecharge est limité par le max de la borne ET du véhicule ;
 *   - si Irecharge < 6 A (minimum IEC 61851) la recharge est refusée.
 *
 * Estimation :
 *   Énergie batterie = capacité × (cible% − actuel%) / 100      [kWh]
 *   Énergie réseau   = Énergie batterie / rendement              [kWh]
 *   Puissance        = V × Irecharge × phases (≤ P max véhicule) [kW]
 *   Durée            = Énergie réseau / Puissance                 [h]
 *
 * Module PUR : aucune entrée/sortie, donc testable facilement.
 */

const round1 = (x) => Math.round(x * 10) / 10;
const round2 = (x) => Math.round(x * 100) / 100;
/** 1.7 -> "1,7" (format français pour les messages affichés) */
const frNumber = (x) => x.toFixed(1).replace('.', ',');

export class ChargeCalculator {
  /**
   * Les objets de réglage sont gardés par référence : une modification
   * faite depuis l'écran Paramètres est prise en compte immédiatement.
   * @param {object} grid    config.grid
   * @param {object} charger config.charger
   */
  constructor(grid, charger) {
    this.grid = grid;
    this.charger = charger;
  }

  /**
   * @param {object} vehicle       VehicleSpec
   * @param {object} request       ChargeRequest {currentSoc, targetSoc}
   * @param {number} consumptionA  Iconsommation mesurée (A)
   * @returns {object} ChargePlan
   */
  compute(vehicle, request, consumptionA) {
    const { grid, charger } = this;

    // 1) Courant disponible sur l'abonnement STEG
    const availableA = grid.imaxA - consumptionA - grid.safetyMarginA;

    // 2) Limitation par la borne et par le véhicule
    const chargeCurrentA = Math.max(
      0,
      round1(Math.min(availableA, charger.maxCurrentA, vehicle.maxCurrentA)),
    );

    // 3) Énergie à fournir depuis le réseau
    const batteryEnergyKwh = (vehicle.batteryKwh * (request.targetSoc - request.currentSoc)) / 100;
    const energyKwh = batteryEnergyKwh / charger.efficiency;

    const plan = {
      imaxA: grid.imaxA,
      consumptionA: round1(consumptionA),
      safetyMarginA: grid.safetyMarginA,
      availableA: round1(availableA),
      currentSoc: request.currentSoc,
      targetSoc: request.targetSoc,
      energyKwh: round2(energyKwh),
    };

    // 4) Refus si le courant est sous le minimum normatif
    if (chargeCurrentA < charger.minCurrentA) {
      return {
        ...plan,
        authorized: false,
        reason: 'INSUFFICIENT_CURRENT',
        minCurrentA: charger.minCurrentA,
        message:
          `Courant disponible insuffisant (${frNumber(Math.max(availableA, 0))} A). ` +
          `Minimum requis : ${charger.minCurrentA} A. Veuillez réessayer plus tard.`,
        chargeCurrentA: 0,
        powerKw: 0,
        durationH: 0,
      };
    }

    // 5) Puissance réelle, limitée par le chargeur embarqué du véhicule
    const phases = Math.min(grid.phases, vehicle.phases);
    const powerKw = Math.min((grid.voltageV * chargeCurrentA * phases) / 1000, vehicle.acMaxPowerKw);

    return {
      ...plan,
      authorized: true,
      message: 'Vous pouvez brancher votre véhicule.',
      chargeCurrentA,
      powerKw: round2(powerKw),
      durationH: round2(energyKwh / powerKw),
    };
  }
}
