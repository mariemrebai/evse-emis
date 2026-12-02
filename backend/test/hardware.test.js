import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFrame, checksum, parseFrame } from '../src/services/hardware/stm32Protocol.js';
import { decodeFloat32 } from '../src/services/hardware/modbusConsumptionMeter.js';

test('trame STM32 : construction et relecture', () => {
  const frame = buildFrame('SETI', ['16.0']);
  assert.equal(frame, `$SETI,16.0*${checksum('SETI,16.0')}\r\n`);
  assert.deepEqual(parseFrame(frame), { command: 'SETI', args: ['16.0'] });
});

test('trame STM32 : checksum invalide rejeté', () => {
  assert.equal(parseFrame('$ACK,SETI*00'), null);
  assert.equal(parseFrame('n importe quoi'), null);
});

test('décodage float32 Modbus (ordre des mots big / little)', () => {
  // 12.5 en IEEE754 = 0x41480000
  assert.equal(decodeFloat32([0x4148, 0x0000], 'big'), 12.5);
  assert.equal(decodeFloat32([0x0000, 0x4148], 'little'), 12.5);
});
