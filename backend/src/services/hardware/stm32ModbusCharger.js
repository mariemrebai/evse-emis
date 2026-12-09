/**
 * Pilotage de la carte STM32 en Modbus RTU sur le bus RS485 (esclave 14).
 *
 *   setChargeCurrent(A) -> registre 14 = consigne en mA, puis registre 13 bit 0 = 1
 *   stopCharge()        -> registre 13 bit 0 = 0
 *   readStatus()        -> lecture des registres 0 à 14 en UNE requête
 *                          (les paires 32 bits 6-7 et 11-12 restent cohérentes)
 *   writeMeasuredCurrent(mA) -> registre 5 (courant mesuré par la MFM de la borne)
 *
 * Le registre 13 est modifié par lecture-modification-écriture dans une même
 * transaction : les autres bits de commande sont conservés.
 */
import { ChargerController } from '../contracts.js';
import { HardwareError } from '../../domain/errors.js';
import { COMMAND_BITS, REG, STM32_REGISTER_COUNT, decodeStm32Registers } from './stm32Registers.js';

const UINT16_MAX = 0xffff;

export class Stm32ModbusCharger extends ChargerController {
  /**
   * @param {import('./modbusBus.js').ModbusBus} bus
   * @param {object} settings config.stm32 {slaveId}
   * @param {Console} [logger]
   */
  constructor(bus, settings, logger = console) {
    super();
    this.bus = bus;
    this.slaveId = settings.slaveId;
    this.logger = logger;
  }

  #fail(action, err) {
    return new HardwareError(`Communication avec la borne impossible (${action}) : ${err.message}`, 'CHARGER_ERROR', {
      detail: err.message,
    });
  }

  async #setCommandBit(bit, enabled) {
    await this.bus.transaction(async (ops) => {
      const [current] = await ops.readHolding(this.slaveId, REG.RPI_COMMANDS, 1);
      const next = enabled ? current | bit : current & ~bit & UINT16_MAX;
      if (next !== current) await ops.writeRegister(this.slaveId, REG.RPI_COMMANDS, next);
    });
  }

  async setChargeCurrent(currentA) {
    const milliamps = Math.round(currentA * 1000);
    if (!Number.isFinite(milliamps) || milliamps < 0 || milliamps > UINT16_MAX) {
      throw new HardwareError(`Consigne hors plage : ${currentA} A`, 'CHARGER_ERROR');
    }
    try {
      await this.bus.writeRegister(this.slaveId, REG.OFFERED_CURRENT_MA, milliamps);
      await this.#setCommandBit(COMMAND_BITS.AUTHORIZE, true);
      this.logger.info(`STM32 <- consigne ${milliamps} mA + autorisation`);
    } catch (err) {
      throw this.#fail('consigne', err);
    }
  }

  async stopCharge() {
    try {
      await this.#setCommandBit(COMMAND_BITS.AUTHORIZE, false);
      this.logger.info('STM32 <- autorisation retirée');
    } catch (err) {
      throw this.#fail('arrêt', err);
    }
  }

  /** @returns {Promise<object>} état décodé (voir decodeStm32Registers) */
  async readStatus() {
    const registers = await this.bus.readHolding(this.slaveId, 0, STM32_REGISTER_COUNT);
    return decodeStm32Registers(registers);
  }

  async writeMeasuredCurrent(milliamps) {
    const value = Math.max(0, Math.min(UINT16_MAX, Math.round(milliamps)));
    await this.bus.writeRegister(this.slaveId, REG.MEASURED_CURRENT_MA, value);
  }
}
