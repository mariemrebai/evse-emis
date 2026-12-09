/**
 * Bus RS485 Modbus RTU partagé par la STM32 et les deux MFM.
 *
 * Un seul port série, un seul maître (le Raspberry Pi). Chaque esclave est
 * traité JUSQU'AU BOUT avant de passer au suivant :
 *
 *   1. silence d'au moins `interFrameDelayMs` depuis la fin de l'échange
 *      précédent (l'esclave précédent a fini de parler, le suivant est prêt
 *      à écouter) ;
 *   2. envoi de la question à UN esclave ;
 *   3. attente de sa réponse COMPLÈTE (CRC vérifié), au plus `timeoutMs`
 *      pour cet esclave (réglable esclave par esclave, sinon celui du bus) ;
 *   4. seulement ensuite, l'échange suivant (même esclave ou un autre).
 *
 * `transaction()` garde le bus pendant plusieurs échanges, par exemple pour
 * une lecture-modification-écriture du registre 13 de la STM32.
 *
 * Après l'ouverture du port, on attend `openDelayMs` avant la première trame :
 * l'adaptateur et la ligne se stabilisent (sinon la première trame se perd).
 *
 * Erreur de PORT (adaptateur absent ou débranché...) : le port est fermé puis
 * rouvert au prochain échange, le bus se rétablit tout seul quand l'adaptateur
 * USB-RS485 est rebranché.
 *
 * Erreur d'un ÉQUIPEMENT (pas de réponse, CRC faux, exception Modbus) : le port
 * reste ouvert. Un équipement muet ne doit pas perturber les autres.
 */
import ModbusRTU from 'modbus-serial';

const DEFAULTS = { timeoutMs: 1000, interFrameDelayMs: 50, openDelayMs: 200 };
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * L'erreur vient-elle d'un équipement (le port, lui, fonctionne) ?
 *   - pas de réponse dans le délai (ETIMEDOUT / "Timed out") ;
 *   - réponse abîmée (CRC faux) ;
 *   - réponse d'exception Modbus (adresse de registre refusée...).
 */
export function isDeviceError(err) {
  return (
    err?.errno === 'ETIMEDOUT' ||
    /timed out/i.test(err?.message ?? '') ||
    /crc/i.test(err?.message ?? '') ||
    err?.modbusCode !== undefined
  );
}

export class ModbusBus {
  /**
   * @param {object} settings config.rs485 {path, baudRate, parity, dataBits, stopBits,
   *   timeoutMs, interFrameDelayMs, openDelayMs}
   * @param {object} [options]
   * @param {Record<number, number>} [options.slaveTimeoutsMs] délai d'attente propre à un
   *   esclave (adresse -> ms) ; sinon settings.timeoutMs
   * @param {object} [options.client] client Modbus (remplacé dans les tests)
   * @param {(ms: number) => Promise<void>} [options.sleep]
   * @param {() => number} [options.now]
   */
  constructor(settings, { slaveTimeoutsMs = {}, client = new ModbusRTU(), sleep = defaultSleep, now = Date.now } = {}) {
    this.settings = settings;
    this.slaveTimeoutsMs = slaveTimeoutsMs;
    this.client = client;
    this.sleep = sleep;
    this.now = now;
    this.queue = Promise.resolve();
    this.lastFrameEnd = 0; // fin du dernier échange (réponse reçue ou délai dépassé)
  }

  #setting(name) {
    return this.settings[name] ?? DEFAULTS[name];
  }

  /** Délai d'attente de la réponse de cet esclave (ms). */
  timeoutFor(slaveId) {
    return this.slaveTimeoutsMs[slaveId] ?? this.#setting('timeoutMs');
  }

  async #ensureConnected() {
    if (this.client.isOpen) return;
    const { path, baudRate, parity, dataBits, stopBits } = this.settings;
    await this.client.connectRTUBuffered(path, { baudRate, parity, dataBits, stopBits });
    await this.sleep(this.#setting('openDelayMs'));
  }

  /**
   * Un échange complet avec UN esclave : silence, question, réponse entière.
   * @param {number} slaveId
   * @param {() => Promise<any>} send la requête modbus-serial
   */
  async #exchange(slaveId, send) {
    const wait = this.lastFrameEnd + this.#setting('interFrameDelayMs') - this.now();
    if (wait > 0) await this.sleep(wait);
    this.client.setID(slaveId);
    this.client.setTimeout(this.timeoutFor(slaveId));
    try {
      return await send();
    } finally {
      this.lastFrameEnd = this.now();
    }
  }

  /**
   * Exécute `task(ops)` quand le bus est libre, sans qu'aucune autre trame
   * ne s'intercale. `ops` : readHolding / readInput / writeRegister.
   */
  transaction(task) {
    const run = async () => {
      try {
        await this.#ensureConnected();
        return await task(this.#ops());
      } catch (err) {
        // Seule une erreur de port justifie de fermer : voir en tête de fichier
        if (!isDeviceError(err) && this.client.isOpen) this.client.close(() => {});
        throw err;
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => {}); // une erreur ne bloque pas la file
    return result;
  }

  #ops() {
    const client = this.client;
    return {
      readHolding: (slaveId, address, count) =>
        this.#exchange(slaveId, async () => (await client.readHoldingRegisters(address, count)).data),
      readInput: (slaveId, address, count) =>
        this.#exchange(slaveId, async () => (await client.readInputRegisters(address, count)).data),
      writeRegister: (slaveId, address, value) =>
        this.#exchange(slaveId, async () => {
          await client.writeRegister(address, value);
        }),
    };
  }

  readHolding(slaveId, address, count) {
    return this.transaction((ops) => ops.readHolding(slaveId, address, count));
  }

  readInput(slaveId, address, count) {
    return this.transaction((ops) => ops.readInput(slaveId, address, count));
  }

  writeRegister(slaveId, address, value) {
    return this.transaction((ops) => ops.writeRegister(slaveId, address, value));
  }

  close() {
    if (this.client.isOpen) this.client.close(() => {});
  }
}
