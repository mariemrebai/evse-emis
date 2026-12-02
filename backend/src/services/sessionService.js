/**
 * Session de recharge en cours : une seule à la fois (la borne n'a qu'un câble).
 *
 *   start()   -> après confirmation de l'utilisateur (Irecharge déjà envoyé à la STM32)
 *   tick()    -> appelé toutes les `pollMs` : lit la MFM « borne », met à jour
 *                le % et le temps restant, détecte début et fin de recharge
 *   stop()    -> arrêt demandé par l'utilisateur
 *   release() -> libère la borne (écran « Recharge terminée » quitté)
 *
 * La session est enregistrée dans data/session.json : après une coupure
 * de courant du Raspberry, la borne sait qu'elle était occupée.
 */
import {
  ACTIVE_STATUSES,
  BUSY_STATUSES,
  DEFAULT_SESSION_RULES,
  advanceSession,
  createSession,
  sessionView,
} from '../domain/chargeSession.js';
import { readJsonFile, writeJsonFileAtomic } from './repositories/jsonFile.js';

const AUTO_RELEASE_MS = 10 * 60 * 1000; // session terminée libérée automatiquement après 10 min
const SAVE_EVERY_TICKS = 15;

export class SessionService {
  /**
   * @param {object} deps
   * @param {import('./contracts.js').ConsumptionMeter} deps.meter
   * @param {import('./contracts.js').ChargerController} deps.charger
   * @param {object} deps.grid            config.grid (tension, phases)
   * @param {object} deps.chargerSettings config.charger (rendement)
   * @param {string} [deps.filePath]      fichier de sauvegarde de la session
   * @param {() => number} [deps.clock]   horloge (accélérée en simulation)
   * @param {number} [deps.pollMs]
   */
  constructor({ meter, charger, grid, chargerSettings, filePath = null, clock = Date.now, pollMs = 2000, logger = console, rules = DEFAULT_SESSION_RULES }) {
    this.meter = meter;
    this.charger = charger;
    this.grid = grid;
    this.chargerSettings = chargerSettings;
    this.filePath = filePath;
    this.clock = clock;
    this.pollMs = pollMs;
    this.logger = logger;
    this.rules = rules;
    this.session = null;
    this.timer = null;
    this.ticks = 0;
  }

  /** Recharge la session sauvegardée et relance la surveillance si besoin. */
  async init() {
    if (this.filePath) this.session = await readJsonFile(this.filePath, null);
    if (this.session) {
      this.session.lastUpdate = this.clock(); // pas d'énergie comptée pendant l'arrêt
      this.#startMonitoring();
    }
  }

  isBusy() {
    return Boolean(this.session && BUSY_STATUSES.includes(this.session.status));
  }

  view() {
    return sessionView(this.session, this.clock());
  }

  async start(profile, plan) {
    this.session = createSession(profile, plan, this.clock());
    await this.#save();
    this.#startMonitoring();
    this.logger.info(`Session démarrée pour "${profile.name}" (${plan.chargeCurrentA} A) : en attente du véhicule`);
    return this.view();
  }

  async tick() {
    if (!this.session) return;
    const now = this.clock();

    if (!ACTIVE_STATUSES.includes(this.session.status)) {
      // Terminée ou expirée : on libère automatiquement au bout d'un moment
      if (now - (this.session.endedAt ?? now) > AUTO_RELEASE_MS || this.session.status === 'expired') {
        await this.release();
      }
      return;
    }

    let currentA;
    try {
      const readings = await this.meter.readAll();
      currentA = readings.filter((r) => r.role === 'borne').reduce((sum, r) => sum + r.currentA, 0);
    } catch (err) {
      this.logger.warn?.(`Session : lecture MFM borne impossible (${err.message})`);
      return;
    }

    const before = this.session.status;
    this.session = advanceSession(
      this.session,
      { currentA, now },
      { voltageV: this.grid.voltageV, phases: this.grid.phases, efficiency: this.chargerSettings.efficiency },
      this.rules,
    );

    if (this.session.status !== before) {
      this.logger.info(`Session "${this.session.name}" : ${before} -> ${this.session.status}`);
      if (this.session.status === 'completed' || this.session.status === 'expired') {
        await this.#stopCharger();
      }
      await this.#save();
    } else if (++this.ticks % SAVE_EVERY_TICKS === 0) {
      await this.#save();
    }
  }

  /** Arrêt demandé par l'utilisateur. */
  async stop() {
    if (!this.session) return this.view();
    await this.#stopCharger();
    if (ACTIVE_STATUSES.includes(this.session.status)) {
      const now = this.clock();
      const wasCharging = this.session.status === 'charging';
      this.session = { ...this.session, status: wasCharging ? 'completed' : 'expired', endedAt: now, endReason: 'stopped', remainingH: 0 };
      if (!wasCharging) return this.release(); // jamais branché : on libère tout de suite
      await this.#save();
    }
    return this.view();
  }

  /** Libère la borne. */
  async release() {
    if (this.session && ACTIVE_STATUSES.includes(this.session.status)) await this.#stopCharger();
    this.session = null;
    this.#stopMonitoring();
    await this.#save();
    return this.view();
  }

  async #stopCharger() {
    try {
      await this.charger.stopCharge();
    } catch (err) {
      this.logger.error?.(`Arrêt STM32 impossible : ${err.message}`);
    }
  }

  async #save() {
    if (this.filePath) await writeJsonFileAtomic(this.filePath, this.session);
  }

  #startMonitoring() {
    if (this.timer || !this.pollMs) return;
    this.timer = setInterval(() => this.tick().catch((err) => this.logger.error?.(err)), this.pollMs);
    this.timer.unref?.(); // n'empêche pas le programme (ou les tests) de se terminer
  }

  #stopMonitoring() {
    clearInterval(this.timer);
    this.timer = null;
  }
}
