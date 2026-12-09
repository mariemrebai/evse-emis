/**
 * Matériel : décodage des registres STM32 (registreModbus.txt) et MFM384,
 * alertes, commandes envoyées à la STM32 et surveillance du bus.
 * Un faux bus Modbus remplace le port série.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeStm32Registers, floatLowWordFirst } from '../src/services/hardware/stm32Registers.js';
import { decodeMfm384Block } from '../src/services/hardware/mfm384.js';
import { Stm32ModbusCharger } from '../src/services/hardware/stm32ModbusCharger.js';
import { computeStationAlerts } from '../src/domain/stationAlerts.js';
import { MonitoredConsumptionMeter, StationMonitor } from '../src/services/stationMonitor.js';
import { ModbusBus, isDeviceError } from '../src/services/hardware/modbusBus.js';

const silentLogger = { info() {}, warn() {}, error() {} };

/** float32 -> [mot bas, mot haut] (ordre des MFM384 et de la température STM32). */
function floatRegs(value) {
  const b = Buffer.alloc(4);
  b.writeFloatBE(value, 0);
  return [b.readUInt16BE(2), b.readUInt16BE(0)];
}

/** Registres STM32 d'une borne en charge (CP C2, verrouillée, contacteur fermé). */
function chargingRegisters(overrides = {}) {
  const r = new Array(15).fill(0);
  r[0] = 4; // CHARGING
  r[1] = (6 << 8) | 8; // C2, EV_REQ_CHARGING
  r[2] = (1 << 8) | 32; // CONNECTED, 32 A
  r[3] = 6000;
  r[4] = 27;
  r[5] = 15960;
  [r[6], r[7]] = floatRegs(41.5);
  r[8] = 0b11;
  r[9] = 0b100; // PC7 = 1
  r[10] = 1; // LOCKED
  r[13] = 0x0001;
  r[14] = 16000;
  for (const [k, v] of Object.entries(overrides)) r[k] = v;
  return r;
}

test('float32 mot bas d’abord (MFM384 « LSB on lower address »)', () => {
  // 12.5 = 0x41480000 -> registre bas 0x0000, registre haut 0x4148
  assert.equal(floatLowWordFirst(0x0000, 0x4148), 12.5);
  assert.deepEqual(floatRegs(12.5), [0x0000, 0x4148]);
});

test('STM32 : décodage des 15 registres', () => {
  const s = decodeStm32Registers(chargingRegisters());
  assert.equal(s.evseState, 'CHARGING');
  assert.deepEqual(s.cp, { state: 'C2', event: 'EV_REQ_CHARGING', voltageMv: 6000, dutyPercent: 27 });
  assert.deepEqual(s.pp, { state: 'CONNECTED', cableA: 32 });
  assert.equal(s.temperatureC, 41.5);
  assert.deepEqual(s.contactor, { command: true, feedback: true });
  assert.equal(s.lock.state, 'LOCKED');
  assert.equal(s.lock.pc7, true);
  assert.equal(s.lock.motor, 'IDLE');
  assert.equal(s.commands.authorized, true);
  assert.equal(s.offeredCurrentMa, 16000);
  assert.deepEqual(s.faults, []);
});

test('STM32 : -12 V lu en int16, masque de défauts sur 32 bits, moteur du verrou', () => {
  const s = decodeStm32Registers(
    chargingRegisters({ 0: 6, 1: (10 << 8) | 16, 3: 0xd120, 9: 0b011, 11: 1 << 5, 12: 1 << 4 }),
  );
  assert.equal(s.cp.voltageMv, -12000);
  assert.equal(s.cp.state, 'F');
  assert.equal(s.faultMask, ((1 << 20) | (1 << 5)) >>> 0);
  assert.deepEqual(s.faults, [
    { bit: 5, code: 'EMERGENCY_STOP' },
    { bit: 20, code: 'UNDOCUMENTED' },
  ]);
  assert.equal(s.lock.motor, 'BRAKING'); // IN1 = IN2 = 1
  assert.equal(decodeStm32Registers(chargingRegisters({ 9: 0b010 })).lock.motor, 'LOCKING');
  assert.equal(decodeStm32Registers(chargingRegisters({ 9: 0b001 })).lock.motor, 'UNLOCKING');
});

test('MFM384 : décodage du bloc 0x00..0x3B', () => {
  const r = new Array(0x3c).fill(0);
  const put = (address, value) => ([r[address], r[address + 1]] = floatRegs(value));
  put(0x00, 230.4); put(0x02, 229.6); put(0x04, 231);
  put(0x10, 3.5); put(0x12, 16.25); put(0x14, 2);
  put(0x2a, 4.2); put(0x36, 0.95); put(0x38, 50.01); put(0x3a, 1234.5);
  const m = decodeMfm384Block(r);
  assert.deepEqual(m.voltagesV, [230.4, 229.6, 231]);
  assert.deepEqual(m.currentsA, [3.5, 16.25, 2]);
  assert.equal(m.maxCurrentA, 16.25);
  assert.equal(m.powerKw, 4.2);
  assert.equal(m.frequencyHz, 50.01);
  assert.equal(m.energyKwh, 1234.5);
});

test('alertes : carte muette, défauts, verrou, pilote, MFM', () => {
  assert.deepEqual(computeStationAlerts({ stm32Online: false, stm32: null }), [
    { severity: 'error', code: 'CHARGER_OFFLINE' },
  ]);

  const ok = decodeStm32Registers(chargingRegisters());
  assert.deepEqual(computeStationAlerts({ stm32Online: true, stm32: ok }), []);

  const jam = decodeStm32Registers(chargingRegisters({ 0: 6, 10: 4, 11: 1 << 12 }));
  assert.deepEqual(
    computeStationAlerts({ stm32Online: true, stm32: jam }).map((a) => a.code),
    ['FAULT_LATCH_JAM'], // pas de doublon LOCK_TIMEOUT_LOCK
  );

  const pilot = decodeStm32Registers(chargingRegisters({ 1: 9 << 8 }));
  assert.deepEqual(computeStationAlerts({ stm32Online: true, stm32: pilot }).map((a) => a.code), ['CP_ABNORMAL']);

  const warnings = computeStationAlerts({
    stm32Online: true,
    stm32: decodeStm32Registers(chargingRegisters({ 6: floatRegs(70)[0], 7: floatRegs(70)[1] })),
    contactorMismatch: true,
    meters: [{ name: 'MFM borne', online: false }],
  });
  assert.deepEqual(warnings.map((a) => [a.severity, a.code]), [
    ['warning', 'CONTACTOR_MISMATCH'],
    ['warning', 'TEMPERATURE_HIGH'],
    ['warning', 'METER_OFFLINE'],
  ]);
});

/** Faux bus : registres en mémoire, comme le simulateur. */
class FakeBus {
  constructor() {
    this.stm32 = chargingRegisters({ 13: 0x0002 }); // un autre bit de commande déjà à 1
    this.meterBlock = new Array(0x3c).fill(0);
    [this.meterBlock[0x12], this.meterBlock[0x13]] = floatRegs(15.5);
    this.writes = [];
    this.offline = new Set();
  }
  #check(id) {
    if (this.offline.has(id)) throw new Error('Timed out');
  }
  transaction(task) {
    return task({
      readHolding: async (id, a, n) => (this.#check(id), this.stm32.slice(a, a + n)),
      readInput: async (id, a, n) => (this.#check(id), this.meterBlock.slice(a, a + n)),
      writeRegister: async (id, a, v) => {
        this.#check(id);
        this.writes.push([id, a, v]);
        if (id === 14) this.stm32[a] = v;
      },
    });
  }
  readHolding(id, a, n) { return this.transaction((o) => o.readHolding(id, a, n)); }
  readInput(id, a, n) { return this.transaction((o) => o.readInput(id, a, n)); }
  writeRegister(id, a, v) { return this.transaction((o) => o.writeRegister(id, a, v)); }
  close() {}
}

test('STM32 : consigne (registre 14) et autorisation (registre 13 bit 0) sans toucher aux autres bits', async () => {
  const bus = new FakeBus();
  bus.stm32[13] = 0x0002;
  const charger = new Stm32ModbusCharger(bus, { slaveId: 14 }, silentLogger);
  await charger.setChargeCurrent(10.5);
  assert.equal(bus.stm32[14], 10500);
  assert.equal(bus.stm32[13], 0x0003);
  await charger.stopCharge();
  assert.equal(bus.stm32[13], 0x0002);
  // jamais d'écriture dans le registre 12 (moitié haute du FAULT_MASK)
  assert.ok(bus.writes.every(([, address]) => [13, 14].includes(address)));
});

test('STM32 : erreur de communication -> HardwareError CHARGER_ERROR', async () => {
  const bus = new FakeBus();
  bus.offline.add(14);
  const charger = new Stm32ModbusCharger(bus, { slaveId: 14 }, silentLogger);
  await assert.rejects(charger.setChargeCurrent(16), { code: 'CHARGER_ERROR' });
});

test('moniteur : cache, registre 5 et équipements hors ligne', async () => {
  const bus = new FakeBus();
  const charger = new Stm32ModbusCharger(bus, { slaveId: 14 }, silentLogger);
  const meters = [
    { name: 'MFM installation', slaveId: 10, role: 'consommation' },
    { name: 'MFM borne', slaveId: 5, role: 'borne' },
  ];
  const monitor = new StationMonitor({ bus, charger, meters, settings: { offlineAfterFailures: 2 }, logger: silentLogger });
  const meter = new MonitoredConsumptionMeter(monitor);

  await assert.rejects(meter.readAll(), { code: 'METER_ERROR' }); // rien lu encore
  assert.deepEqual(monitor.alerts()[0], { severity: 'error', code: 'CHARGER_OFFLINE' });

  await monitor.pollStm32();
  await monitor.pollMeters();
  assert.equal(monitor.snapshot().stm32.status.evseState, 'CHARGING');
  assert.equal(await meter.readConsumptionA(), 15.5);
  assert.deepEqual(bus.writes.at(-1), [14, 5, 15500]); // courant borne -> registre 5
  assert.equal(monitor.canCharge(), true);

  bus.offline.add(5);
  await monitor.pollMeters();
  assert.equal(monitor.snapshot().meters[1].online, true); // 1 échec : pas encore hors ligne
  await monitor.pollMeters();
  assert.equal(monitor.snapshot().meters[1].online, false);
  assert.deepEqual(monitor.alerts().map((a) => a.code), ['METER_OFFLINE']);

  bus.offline.add(14);
  await monitor.pollStm32();
  await monitor.pollStm32();
  assert.equal(monitor.canCharge(), false);
});

test('moniteur : une MFM borne muette ne bloque pas le calcul de Iconsommation', async () => {
  const bus = new FakeBus();
  const charger = new Stm32ModbusCharger(bus, { slaveId: 14 }, silentLogger);
  const meters = [
    { name: 'MFM installation', slaveId: 10, role: 'consommation' },
    { name: 'MFM borne', slaveId: 5, role: 'borne' },
  ];
  const monitor = new StationMonitor({ bus, charger, meters, settings: { offlineAfterFailures: 1 }, logger: silentLogger });
  const meter = new MonitoredConsumptionMeter(monitor);
  bus.offline.add(5);
  await monitor.pollMeters();
  assert.equal(await meter.readConsumptionA(), 15.5);
  await assert.rejects(meter.readAll(), { code: 'METER_ERROR' });
});

/** Faux client modbus-serial : compte les ouvertures / fermetures du port. */
class FakeModbusClient {
  constructor() {
    this.isOpen = false;
    this.opens = 0;
    this.closes = 0;
    this.nextError = null;
  }
  async connectRTUBuffered() {
    this.isOpen = true;
    this.opens += 1;
  }
  setTimeout() {}
  setID() {}
  close(cb) {
    this.isOpen = false;
    this.closes += 1;
    cb?.();
  }
  async readInputRegisters(_address, count) {
    if (this.nextError) {
      const err = this.nextError;
      this.nextError = null;
      throw err;
    }
    return { data: new Array(count).fill(0) };
  }
}

test('bus RS485 : un équipement muet ne ferme pas le port, un port perdu oui', async () => {
  const client = new FakeModbusClient();
  const bus = new ModbusBus({ path: '/dev/ttyUSB0', timeoutMs: 500, interFrameDelayMs: 0, openDelayMs: 0 }, { client });
  const timeout = Object.assign(new Error('Timed out'), { errno: 'ETIMEDOUT' });

  // MFM installation muette : le port reste ouvert…
  client.nextError = timeout;
  await assert.rejects(bus.readInput(10, 0, 60), /Timed out/);
  assert.equal(client.closes, 0);
  // …et la lecture suivante (MFM borne) passe sans réouverture
  assert.equal((await bus.readInput(5, 0, 60)).length, 60);
  assert.equal(client.opens, 1);

  // Adaptateur USB débranché : le port est fermé puis rouvert ensuite
  client.nextError = new Error('Port Not Open');
  await assert.rejects(bus.readInput(5, 0, 60));
  assert.equal(client.closes, 1);
  await bus.readInput(5, 0, 60);
  assert.equal(client.opens, 2);

  assert.equal(isDeviceError(new Error('CRC error')), true);
  assert.equal(isDeviceError(Object.assign(new Error('Illegal data address'), { modbusCode: 2 })), true);
  assert.equal(isDeviceError(new Error('Error: No such file or directory, cannot open /dev/ttyUSB0')), false);
});

test('bus RS485 : un esclave à la fois, silence entre trames, délai propre à chaque esclave', async () => {
  let clock = 0;
  const log = [];
  const client = new FakeModbusClient();
  client.setID = (id) => log.push(['id', id, clock]);
  client.setTimeout = (ms) => log.push(['timeout', ms]);
  const read = client.readInputRegisters.bind(client);
  client.readInputRegisters = async (address, count) => {
    log.push(['envoi', clock]);
    clock += 30; // la réponse complète arrive 30 ms plus tard
    return read(address, count);
  };
  const bus = new ModbusBus(
    { path: '/dev/ttyUSB0', timeoutMs: 1000, interFrameDelayMs: 50, openDelayMs: 200 },
    {
      client,
      slaveTimeoutsMs: { 14: 3000 },
      now: () => clock,
      sleep: async (ms) => {
        log.push(['pause', ms]);
        clock += ms;
      },
    },
  );

  // Trois lectures demandées en même temps : elles passent l'une après l'autre
  await Promise.all([bus.readInput(10, 0, 2), bus.readInput(5, 0, 2), bus.readInput(14, 0, 2)]);

  assert.deepEqual(log, [
    ['pause', 200], // ouverture du port : stabilisation
    ['id', 10, 200], ['timeout', 1000], ['envoi', 200], // MFM installation, réponse à 230
    ['pause', 50], // silence
    ['id', 5, 280], ['timeout', 1000], ['envoi', 280], // MFM borne
    ['pause', 50],
    ['id', 14, 360], ['timeout', 3000], ['envoi', 360], // STM32 : son propre délai
  ]);
});
