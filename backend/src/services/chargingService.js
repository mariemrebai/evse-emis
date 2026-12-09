/**
 * Orchestration d'une recharge (cas d'utilisation principal) :
 *
 *   1. retrouver le profil et son véhicule ;
 *   2. valider les % saisis ;
 *   3. lire Iconsommation sur la centrale de mesure ;
 *   4. calculer Irecharge et l'estimation ;
 *   5. après CONFIRMATION de l'utilisateur : envoyer Irecharge à la STM32
 *      et démarrer le suivi de la session (borne occupée).
 *
 * Ce service ne connaît que des contrats (ConsumptionMeter,
 * ChargerController...) : il ignore s'il parle à du matériel réel ou simulé.
 */
import { createChargeRequest } from '../domain/models.js';
import { ConflictError, HardwareError, NotFoundError } from '../domain/errors.js';

export class ChargingService {
  /**
   * @param {object} deps
   * @param {import('./contracts.js').ProfileRepository} deps.profiles
   * @param {import('./contracts.js').ConsumptionMeter} deps.meter
   * @param {import('./contracts.js').ChargerController} deps.charger
   * @param {import('../domain/chargeCalculator.js').ChargeCalculator} deps.calculator
   * @param {object} deps.chargerSettings config.charger
   * @param {object} [deps.monitor] StationMonitor : alertes de la borne (défauts STM32...)
   * @param {Console} [deps.logger]
   */
  constructor({ profiles, meter, charger, calculator, chargerSettings, sessions, monitor = null, logger = console }) {
    this.monitor = monitor;
    this.sessions = sessions;
    this.profiles = profiles;
    this.meter = meter;
    this.charger = charger;
    this.calculator = calculator;
    this.chargerSettings = chargerSettings;
    this.logger = logger;
  }

  #ensureFree() {
    if (this.sessions?.isBusy()) {
      throw new ConflictError('La borne est occupée par une autre recharge.', 'STATION_BUSY');
    }
  }

  /** Refuse la recharge si la STM32 est muette ou signale un défaut. */
  #ensureStationReady() {
    const blocking = (this.monitor?.alerts() ?? []).filter((a) => a.severity === 'error');
    if (blocking.length === 0) return;
    const [first] = blocking;
    if (first.code === 'CHARGER_OFFLINE') {
      throw new HardwareError('La borne ne répond pas.', 'CHARGER_OFFLINE');
    }
    throw new ConflictError('La borne est en défaut : recharge impossible.', 'STATION_FAULT', {
      alerts: blocking.map((a) => a.code),
    });
  }

  async #computePlan({ profileId, currentSoc, targetSoc }) {
    const profile = await this.profiles.get(profileId);
    if (!profile) throw new NotFoundError('Profil introuvable.', 'PROFILE_NOT_FOUND');
    const request = createChargeRequest(currentSoc, targetSoc, this.chargerSettings.defaultTargetSoc);
    const consumptionA = await this.meter.readConsumptionA();
    return { profile, plan: this.calculator.compute(profile.vehicle, request, consumptionA) };
  }

  /** Calcule le plan de recharge (rien n'est envoyé à la STM32). */
  async prepareCharge(request) {
    this.#ensureFree();
    this.#ensureStationReady();
    const { profile, plan } = await this.#computePlan(request);
    this.logger.info(
      `Recharge ${plan.authorized ? 'autorisée' : 'refusée'} pour "${profile.name}" : ` +
        `Iconso=${plan.consumptionA} A, Irecharge=${plan.chargeCurrentA} A`,
    );
    return plan;
  }

  /**
   * L'utilisateur confirme : le plan est recalculé avec la consommation
   * actuelle, Irecharge est envoyé à la STM32 et la session démarre.
   * @returns {{plan: object, session: object|null}} session null si refusée entre-temps
   */
  async startCharge(request) {
    this.#ensureFree();
    this.#ensureStationReady();
    const { profile, plan } = await this.#computePlan(request);
    if (!plan.authorized) return { plan, session: null };
    await this.charger.setChargeCurrent(plan.chargeCurrentA);
    const session = await this.sessions.start(profile, plan);
    return { plan, session };
  }

  async stopCharge() {
    return this.sessions.stop();
  }

  /**
   * État de la borne pour l'écran d'accueil : occupée ou non, et puissance
   * qu'elle pourrait fournir maintenant (Imax − Iconsommation − marge,
   * limité par le courant max de la borne).
   */
  async readStation() {
    const { grid, charger } = this.calculator;
    const kw = (a) => Math.round((grid.voltageV * a * grid.phases) / 10) / 100;
    let availableA = null;
    try {
      const consumptionA = await this.meter.readConsumptionA();
      availableA = Math.max(0, Math.min(grid.imaxA - consumptionA - grid.safetyMarginA, charger.maxCurrentA));
    } catch (err) {
      this.logger.warn?.(`Station : lecture MFM impossible (${err.message})`);
    }
    const alerts = this.monitor?.alerts() ?? [];
    const faulted = alerts.some((a) => a.severity === 'error');
    return {
      busy: this.sessions?.isBusy() ?? false,
      availableA: availableA === null ? null : Math.round(availableA * 10) / 10,
      availableKw: availableA === null ? null : kw(availableA),
      maxKw: kw(charger.maxCurrentA),
      canCharge: !faulted && availableA !== null && availableA >= charger.minCurrentA,
      alerts,
      phases: grid.phases,
      voltageV: grid.voltageV,
    };
  }

  /** Mesures instantanées (écran Paramètres / diagnostic). */
  async readMeasurements() {
    const meters = await this.meter.readAll();
    const consumptionA = meters
      .filter((m) => m.role === 'consommation')
      .reduce((sum, m) => sum + m.currentA, 0);
    return { consumptionA, meters };
  }
}
