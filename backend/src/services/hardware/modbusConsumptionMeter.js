/**
 * Lecture des centrales de mesure (MFM) en Modbus RTU sur le bus RS485.
 *
 * Pour chaque MFM, on lit les registres de courant de chaque phase
 * (float32 = 2 registres) et on retient la phase la plus chargée :
 * c'est elle qui limite le disjoncteur STEG.
 *
 * Les accès au bus sont sérialisés (une seule trame à la fois), car les
 * deux MFM partagent le même bus RS485.
 */
import ModbusRTU from 'modbus-serial';
import { ConsumptionMeter } from '../contracts.js';
import { HardwareError } from '../../domain/errors.js';

/** Décode un float32 IEEE754 à partir de 2 registres de 16 bits. */
export function decodeFloat32(registers, wordOrder = 'big') {
  const [first, second] = wordOrder === 'big' ? registers : [registers[1], registers[0]];
  const buffer = Buffer.alloc(4);
  buffer.writeUInt16BE(first, 0);
  buffer.writeUInt16BE(second, 2);
  return buffer.readFloatBE(0);
}

export class ModbusConsumptionMeter extends ConsumptionMeter {
  /**
   * @param {object} busSettings config.rs485
   * @param {object[]} meters    config.meters
   */
  constructor(busSettings, meters) {
    super();
    this.bus = busSettings;
    this.meters = meters;
    this.client = new ModbusRTU();
    this.queue = Promise.resolve(); // file d'attente des accès au bus
  }

  /** Ouvre le port série à la première utilisation (et après une erreur). */
  async #ensureConnected() {
    if (this.client.isOpen) return;
    const { path, baudRate, parity, dataBits, stopBits, timeoutMs } = this.bus;
    await this.client.connectRTUBuffered(path, { baudRate, parity, dataBits, stopBits });
    this.client.setTimeout(timeoutMs);
  }

  /** Exécute `task` quand le bus est libre. */
  #exclusive(task) {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {}); // une erreur ne bloque pas la file
    return run;
  }

  /** Lit le courant max des phases d'une MFM. */
  async #readMeter(meter) {
    this.client.setID(meter.slaveId);
    const read =
      meter.functionCode === 3
        ? (addr) => this.client.readHoldingRegisters(addr, 2)
        : (addr) => this.client.readInputRegisters(addr, 2);

    const phaseCurrents = [];
    for (const address of meter.currentRegisters) {
      const { data } = await read(address);
      phaseCurrents.push(decodeFloat32(data, meter.wordOrder));
    }
    return Math.max(...phaseCurrents);
  }

  async readAll() {
    return this.#exclusive(async () => {
      try {
        await this.#ensureConnected();
        const results = [];
        for (const meter of this.meters) {
          results.push({ name: meter.name, role: meter.role, currentA: await this.#readMeter(meter) });
        }
        return results;
      } catch (err) {
        // Fermer pour forcer une reconnexion propre à la prochaine lecture
        if (this.client.isOpen) this.client.close(() => {});
        throw new HardwareError(`Lecture de la centrale de mesure impossible : ${err.message}`, 'METER_ERROR', {
          detail: err.message,
        });
      }
    });
  }

  async readConsumptionA() {
    const readings = await this.readAll();
    return readings
      .filter((r) => r.role === 'consommation')
      .reduce((sum, r) => sum + r.currentA, 0);
  }
}
