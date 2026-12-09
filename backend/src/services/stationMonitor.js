/**
 * Surveillance continue du bus RS485 (le Raspberry Pi est le seul maître).
 *
 *   - STM32 : registres 0 à 14 toutes les `stm32PollMs` ;
 *   - MFM   : bloc de mesures toutes les `meterPollMs`, puis le courant de
 *             la MFM « borne » (phase la plus chargée, en mA) est recopié
 *             dans le registre 5 de la STM32 ;
 *   - alertes : défauts STM32, verrou, pilote, équipement muet...
 *
 * Le dernier état est gardé en mémoire : l'API, la session et le calcul
 * de recharge lisent ce cache au lieu d'occuper le bus chacun de leur côté
 * (à 9600 bauds, une lecture STM32 prend ~55 ms et une MFM ~150 ms).
 *
 * Un équipement est déclaré hors ligne après `offlineAfterFailures` échecs
 * consécutifs (une trame perdue isolée ne déclenche pas d'alerte).
 */
import { ConsumptionMeter } from './contracts.js';
import { HardwareError } from '../domain/errors.js';
import { computeStationAlerts, hasBlockingAlert } from '../domain/stationAlerts.js';
import { MFM384_BLOCK, decodeMfm384Block } from './hardware/mfm384.js';

const CONTACTOR_MISMATCH_MS = 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref?.());

/** Suivi en ligne / hors ligne d'un équipement du bus. */
class DeviceHealth {
  constructor(name, offlineAfter, logger) {
    this.name = name;
    this.offlineAfter = offlineAfter;
    this.logger = logger;
    this.failures = 0;
    this.lastOkAt = null;
    this.error = null;
    this.wasOnline = null; // dernier état journalisé : "online" | "offline"
  }

  get online() {
    return this.lastOkAt !== null && this.failures < this.offlineAfter;
  }

  ok(now) {
    this.failures = 0;
    this.lastOkAt = now;
    this.error = null;
    this.#logChange();
  }

  fail(err) {
    this.failures += 1;
    this.error = err.message;
    this.#logChange();
  }

  /** Journalise uniquement les passages en ligne <-> hors ligne. */
  #logChange() {
    const state = this.online ? 'online' : this.failures >= this.offlineAfter ? 'offline' : this.wasOnline;
    if (state === this.wasOnline) return;
    if (state === 'online') this.logger.info(`${this.name} : en ligne`);
    else this.logger.warn(`${this.name} : HORS LIGNE (${this.error})`);
    this.wasOnline = state;
  }
}

export class StationMonitor {
  /**
   * @param {object} deps
   * @param {import('./hardware/modbusBus.js').ModbusBus} deps.bus
   * @param {import('./hardware/stm32ModbusCharger.js').Stm32ModbusCharger} deps.charger
   * @param {object[]} deps.meters   config.meters [{name, role, slaveId}]
   * @param {object} [deps.settings] config.monitor
   */
  constructor({ bus, charger, meters, settings = {}, logger = console, now = Date.now }) {
    this.bus = bus;
    this.charger = charger;
    this.meterConfigs = meters;
    this.stm32PollMs = settings.stm32PollMs ?? 500;
    this.meterPollMs = settings.meterPollMs ?? 1000;
    const offlineAfter = settings.offlineAfterFailures ?? 3;
    this.logger = logger;
    this.now = now;

    this.stm32Health = new DeviceHealth(`STM32 (esclave ${charger.slaveId})`, offlineAfter, logger);
    this.stm32Status = null;
    this.mismatchSince = null;
    this.meters = meters.map((m) => ({
      config: m,
      health: new DeviceHealth(`${m.name} (esclave ${m.slaveId})`, offlineAfter, logger),
      reading: null,
    }));
    this.running = false;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.loop = this.#loop();
  }

  async stop() {
    this.running = false;
    await this.loop;
    this.bus.close();
  }

  async #loop() {
    let nextMetersAt = 0;
    while (this.running) {
      const started = this.now();
      await this.pollStm32();
      if (started >= nextMetersAt) {
        await this.pollMeters();
        nextMetersAt = started + this.meterPollMs;
      }
      await sleep(Math.max(20, this.stm32PollMs - (this.now() - started)));
    }
  }

  async pollStm32() {
    try {
      const status = await this.charger.readStatus();
      const now = this.now();
      this.stm32Status = status;
      this.stm32Health.ok(now);
      if (status.contactor.command !== status.contactor.feedback) this.mismatchSince ??= now;
      else this.mismatchSince = null;
    } catch (err) {
      this.stm32Health.fail(err);
    }
  }

  async pollMeters() {
    for (const meter of this.meters) {
      try {
        const registers = await this.bus.readInput(meter.config.slaveId, MFM384_BLOCK.address, MFM384_BLOCK.count);
        meter.reading = decodeMfm384Block(registers);
        meter.health.ok(this.now());
      } catch (err) {
        meter.health.fail(err);
      }
    }
    // Courant mesuré par la MFM de la borne -> registre 5 de la STM32
    const borne = this.meters.find((m) => m.config.role === 'borne');
    if (borne?.health.online && borne.reading && this.stm32Health.online) {
      try {
        await this.charger.writeMeasuredCurrent(borne.reading.maxCurrentA * 1000);
      } catch (err) {
        this.stm32Health.fail(err);
      }
    }
  }

  /**
   * Mesures des MFM pour le calcul de recharge et la session.
   * @param {string} [role] seulement les MFM de ce rôle
   * Lève HardwareError si une des MFM demandées ne répond pas.
   */
  meterReadings(role = null) {
    return this.meters.filter((m) => !role || m.config.role === role).map((m) => {
      if (!m.health.online || !m.reading) {
        throw new HardwareError(`Lecture de la centrale de mesure impossible : ${m.config.name}`, 'METER_ERROR', {
          detail: m.health.error ?? 'pas encore lue',
        });
      }
      return { name: m.config.name, role: m.config.role, currentA: m.reading.maxCurrentA };
    });
  }

  alerts() {
    return computeStationAlerts({
      stm32Online: this.stm32Health.online,
      stm32: this.stm32Status,
      contactorMismatch: this.mismatchSince !== null && this.now() - this.mismatchSince > CONTACTOR_MISMATCH_MS,
      meters: this.meters.map((m) => ({ name: m.config.name, online: m.health.online })),
    });
  }

  canCharge() {
    return !hasBlockingAlert(this.alerts());
  }

  /** État complet pour l'interface (GET /api/station/status). */
  snapshot() {
    const stm32Online = this.stm32Health.online;
    return {
      mode: 'hardware',
      updatedAt: this.now(),
      stm32: {
        slaveId: this.charger.slaveId,
        online: stm32Online,
        lastOkAt: this.stm32Health.lastOkAt,
        error: stm32Online ? null : this.stm32Health.error,
        status: this.stm32Status,
      },
      meters: this.meters.map((m) => ({
        name: m.config.name,
        role: m.config.role,
        slaveId: m.config.slaveId,
        online: m.health.online,
        lastOkAt: m.health.lastOkAt,
        error: m.health.online ? null : m.health.error,
        ...(m.reading ?? {}),
      })),
      alerts: this.alerts(),
    };
  }
}

/** Les MFM vues par le calcul de recharge et la session : lues dans le cache du moniteur. */
export class MonitoredConsumptionMeter extends ConsumptionMeter {
  /** @param {StationMonitor} monitor */
  constructor(monitor) {
    super();
    this.monitor = monitor;
  }

  async readAll() {
    return this.monitor.meterReadings();
  }

  /** Seules les MFM « consommation » sont nécessaires : une MFM borne muette ne bloque pas le calcul. */
  async readConsumptionA() {
    return this.monitor.meterReadings('consommation').reduce((sum, r) => sum + r.currentA, 0);
  }
}

/** Mode simulation (tests, développement) : pas de bus, aucune alerte. */
export class SimulatedStationMonitor {
  constructor(meter) {
    this.meter = meter;
  }

  start() {}
  async stop() {}
  alerts() {
    return [];
  }
  canCharge() {
    return true;
  }

  snapshot() {
    return { mode: 'simulation', updatedAt: Date.now(), stm32: null, meters: [], alerts: [] };
  }
}
