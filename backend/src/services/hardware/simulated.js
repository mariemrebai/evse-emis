/**
 * Implémentations simulées du matériel, pour développer et tester
 * l'interface sans MFM ni STM32 (config.mode = "simulation").
 */
import { ChargerController, ConsumptionMeter } from '../contracts.js';

/**
 * Consommation aléatoire autour d'une valeur de base.
 * La MFM « borne » simule un véhicule branché : quelques secondes après
 * l'envoi de Irecharge, elle mesure ce courant (jusqu'à l'arrêt).
 */
export class SimulatedConsumptionMeter extends ConsumptionMeter {
  /**
   * @param {object[]} meters config.meters
   * @param {SimulatedCharger} [charger] borne simulée (courant autorisé)
   * @param {number} [plugDelayMs] délai simulé avant que le véhicule ne charge
   */
  constructor(meters, charger = null, plugDelayMs = 5000, baseConsumptionA = 8, variationA = 3) {
    super();
    this.meters = meters;
    this.charger = charger;
    this.plugDelayMs = plugDelayMs;
    this.base = baseConsumptionA;
    this.variation = variationA;
  }

  #vehicleCurrentA() {
    const c = this.charger;
    if (!c || c.currentA <= 0 || Date.now() - c.setAt < this.plugDelayMs) return 0;
    return c.currentA * (0.97 + Math.random() * 0.03); // le véhicule tire presque tout
  }

  async readAll() {
    return this.meters.map((m) => ({
      name: m.name,
      role: m.role,
      currentA:
        m.role === 'consommation'
          ? this.base + (Math.random() * 2 - 1) * this.variation
          : this.#vehicleCurrentA(),
    }));
  }

  async readConsumptionA() {
    const readings = await this.readAll();
    return readings.filter((r) => r.role === 'consommation').reduce((s, r) => s + r.currentA, 0);
  }
}

/** Borne simulée : journalise les commandes au lieu de les envoyer. */
export class SimulatedCharger extends ChargerController {
  constructor(logger = console) {
    super();
    this.logger = logger;
    this.currentA = 0;
  }

  async setChargeCurrent(currentA) {
    this.currentA = currentA;
    this.setAt = Date.now();
    this.logger.info(`[SIMULATION] STM32 <- SETI ${currentA.toFixed(1)} A`);
  }

  async stopCharge() {
    this.currentA = 0;
    this.logger.info('[SIMULATION] STM32 <- STOP');
  }
}
