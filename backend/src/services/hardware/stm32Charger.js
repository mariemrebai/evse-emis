/**
 * Pilotage de la carte STM32 par liaison série (UART).
 * Envoie une commande puis attend l'acquittement (ACK) de la STM32.
 */
import { SerialPort } from 'serialport';
import { ReadlineParser } from '@serialport/parser-readline';
import { ChargerController } from '../contracts.js';
import { HardwareError } from '../../domain/errors.js';
import { buildFrame, parseFrame } from './stm32Protocol.js';

export class Stm32Charger extends ChargerController {
  /** @param {object} settings config.stm32 {path, baudRate, timeoutMs} */
  constructor(settings) {
    super();
    this.settings = settings;
    this.port = null;
    this.pending = null; // commande en attente d'ACK : {command, resolve, reject, timer}
    this.queue = Promise.resolve();
  }

  /** Ouvre le port à la première utilisation. */
  async #ensureOpen() {
    if (this.port?.isOpen) return;
    const { path, baudRate } = this.settings;
    this.port = new SerialPort({ path, baudRate, autoOpen: false });
    await new Promise((resolve, reject) =>
      this.port.open((err) => (err ? reject(err) : resolve())),
    );
    const parser = this.port.pipe(new ReadlineParser({ delimiter: '\n' }));
    parser.on('data', (line) => this.#onLine(line));
    this.port.on('close', () => (this.port = null));
  }

  /** Traite une ligne reçue de la STM32. */
  #onLine(line) {
    const frame = parseFrame(line);
    if (!frame || !this.pending) return; // trame invalide ou non sollicitée
    const [ackedCommand, reason] = frame.args;
    if (ackedCommand !== this.pending.command) return;

    const { resolve, reject, timer } = this.pending;
    clearTimeout(timer);
    this.pending = null;
    if (frame.command === 'ACK') resolve();
    else reject(new Error(`commande refusée par la STM32 (${reason ?? 'sans raison'})`));
  }

  /** Envoie une commande et attend son ACK (une commande à la fois). */
  #send(command, args = []) {
    const task = async () => {
      try {
        await this.#ensureOpen();
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            this.pending = null;
            reject(new Error('pas de réponse (timeout)'));
          }, this.settings.timeoutMs);
          this.pending = { command, resolve, reject, timer };
          this.port.write(buildFrame(command, args));
        });
      } catch (err) {
        throw new HardwareError(`Communication avec la borne impossible : ${err.message}`, 'CHARGER_ERROR', {
          detail: err.message,
        });
      }
    };
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => {});
    return run;
  }

  async setChargeCurrent(currentA) {
    await this.#send('SETI', [currentA.toFixed(1)]);
  }

  async stopCharge() {
    await this.#send('STOP');
  }
}
