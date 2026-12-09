#!/usr/bin/env python3
"""
Simulateur du bus RS485 Modbus RTU de la borne, sans aucun matériel.

Sur un seul port série virtuel (pty), trois esclaves répondent comme sur le
vrai bus :
  - STM32   (esclave 14) : table registreModbus.txt, registres Holding 0 à 14
  - MFM384-R-C "borne"        (esclave 5)  : input registers, float CDAB
  - MFM384-R-C "installation" (esclave 10) : input registers, float CDAB

Le maître (script de test, dashboard ou evse_ui) ouvre le lien affiché au
démarrage, exactement comme il ouvrirait l'adaptateur USB-RS485.

Le simulateur a un comportement réaliste : séquence CP A -> B -> C, verrou
motorisé (timings de la spec), contacteur avec retour, courant du véhicule
qui suit la consigne, compteur de l'installation = maison + borne.
Les commandes tapées au clavier (plug, fault 5, mute 10...) injectent des
événements et des défauts : tapez "help".

Tout ce que registreModbus.txt ne définit pas encore est rassemblé dans
HYPOTHESES ci-dessous, à corriger quand le document sera complété.
"""
import argparse
import math
import os
import random
import select
import struct
import sys
import threading
import time
import tty

# ===========================================================================
# HYPOTHÈSES (non définies dans registreModbus.txt, à confirmer)
# ===========================================================================
HYPOTHESES = {
    "Registre 13 bit 0": "autorisation de charge (1 = autorisée), niveau maintenu par le Pi",
    "Registre 14": "consigne de courant écrite par le Pi (mA) ; la STM32 la borne au calibre du câble",
    "Registres accessibles en écriture": "5, 13 et 14 seulement (les autres sont refusés)",
    "Registre 4 (duty)": "en %, 100 = signal continu (DC), 0 = signal à 0 V ou -12 V",
    "Registre 8": "bit 0 = commande du contacteur (PB9), bit 1 = retour auxiliaire, 1 = fermé (PB8)",
    "Registre 9": "bit 0 = IN1 (PB14), bit 1 = IN2 (PB15), bit 2 = contact du verrou PC7",
    "Valeurs des états / événements / défauts": "celles de l'ancien script Python",
    "Verrouillage": "au moment de l'autorisation ; déverrouillage à la fin de la session",
    "Esclave 5": "MFM de la borne ; esclave 10 = MFM de l'installation",
}

AUTH_BIT = 0x0001
REG_MEASURED, REG_CMD, REG_OFFERED = 5, 13, 14
STM_WRITABLE = {REG_MEASURED, REG_CMD, REG_OFFERED}
STM_NB_REGS = 15

EVSE = {"INIT": 0, "IDLE": 1, "STANDBY": 2, "STARTING": 3, "CHARGING": 4, "STOPPING": 5, "FAULT": 6}
CP = {"NO_VALID": 0, "A1": 1, "A2": 2, "B1": 3, "B2": 4, "C1": 5, "C2": 6, "D1": 7, "D2": 8, "E": 9, "F": 10}
CP_MV = {"A1": 12000, "A2": 12000, "B1": 9000, "B2": 9000, "C1": 6000, "C2": 6000,
         "D1": 3000, "D2": 3000, "E": 0, "F": -12000, "NO_VALID": 0}
CP_EVT = {"NONE": 0, "ILLEGAL_TRANSITION": 1, "TYPICAL_PLUG_IN": 2, "SIMPLIFIED_PLUG_IN": 3,
          "UNPLUG_NO_LOAD": 4, "UNPLUG_UNDER_LOAD": 5, "ALLOW_CHARGING": 6, "RESUME_CHARGING": 7,
          "EV_REQ_CHARGING": 8, "EV_STOP_CHARGING": 9, "EV_CANCEL_CHARGING": 10, "EVSE_STOP_REQ": 11,
          "EVSE_DISABLE_STANDBY": 12, "EVSE_DISABLE_IDLE": 13, "EV_CONFIRM_STOP": 14,
          "PLC_MODEM_WAKEUP": 15, "PILOT_FAULT": 16, "PILOT_FAULT_RECOVERY": 17}
LOCK = {"UNLOCKED": 0, "LOCKED": 1, "ENGAGING": 2, "RETRACTING": 3, "TIMEOUT_LOCK": 4,
        "TIMEOUT_UNLOCK": 5, "TAMPER_UNLOCKED": 6, "TAMPER_LOCKED": 7}
FAULT_BITS = {
    0: "CONTACTOR_FAIL_CLOSE", 1: "CONTACTOR_TIMEOUT", 2: "CONTACTOR_WELDED", 3: "MCB_TRIP",
    4: "RCD_TRIP", 5: "EMERGENCY_STOP", 6: "RAIL_5V", 7: "RAIL_12V", 8: "RAIL_N12V",
    9: "OVERTEMPERATURE", 10: "OVERCURRENT", 11: "PP_INVALID", 12: "LATCH_JAM",
    13: "LATCH_UNEXPECTED", 14: "PILOT_ERROR", 15: "CP_WITHOUT_PP",
}
FAULT_OVERTEMP, FAULT_OVERCURRENT, FAULT_LATCH_JAM, FAULT_PILOT = 9, 10, 12, 14

# Verrou (spec STM32 + datasheet Phoenix)
LOCK_TRAVEL_S = 0.45      # durée de course jusqu'à la butée (blocage)
LOCK_IGNORE_S = 0.10      # pic d'appel ignoré
LOCK_STALL_S = 0.02       # PC6 = 0 pendant 20 ms
LOCK_BRAKE_S = 0.02       # freinage IN1 = IN2 = 1
LOCK_TIMEOUT_S = 1.5      # sécurité
LOCK_PC7_UNLOCK_S = 0.10  # point de commutation 1 (PC7 passe à 0 tôt)

MIN_CURRENT_MA = 6000


def name_of(table, value):
    return next((k for k, v in table.items() if v == value), str(value))


def crc16(data: bytes) -> int:
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def with_crc(frame: bytes) -> bytes:
    return frame + struct.pack("<H", crc16(frame))


def float_to_regs_low_first(value: float):
    """float32 -> (registre adresse basse, registre adresse haute), mot bas d'abord."""
    high, low = struct.unpack(">HH", struct.pack(">f", value))
    return low, high


class ModbusException(Exception):
    def __init__(self, code: int, reason: str = ""):
        super().__init__(reason)
        self.code = code
        self.reason = reason


# ===========================================================================
# Esclave Modbus générique
# ===========================================================================
class Slave:
    def __init__(self, slave_id: int, name: str, log):
        self.slave_id = slave_id
        self.name = name
        self.log = log
        self.muted = False
        self.corrupt_next = False
        self.lock = threading.RLock()

    def read(self, fc: int, address: int, count: int) -> list:
        raise ModbusException(1)

    def write(self, address: int, values: list) -> None:
        raise ModbusException(1)

    def handle(self, fc: int, data: bytes) -> bytes:
        if fc in (3, 4):
            address, count = struct.unpack(">HH", data[:4])
            if not 1 <= count <= 125:
                raise ModbusException(3, "nombre de registres invalide")
            with self.lock:
                regs = self.read(fc, address, count)
            return bytes([fc, 2 * count]) + struct.pack(f">{count}H", *regs)
        if fc == 6:
            address, value = struct.unpack(">HH", data[:4])
            with self.lock:
                self.write(address, [value])
            return bytes([fc]) + data[:4]
        if fc == 16:
            address, count, byte_count = struct.unpack(">HHB", data[:5])
            if byte_count != 2 * count:
                raise ModbusException(3, "nombre d'octets incohérent")
            values = list(struct.unpack(f">{count}H", data[5:5 + byte_count]))
            with self.lock:
                self.write(address, values)
            return bytes([fc]) + data[:4]
        raise ModbusException(1, f"fonction {fc} non supportée")


# ===========================================================================
# STM32 (registreModbus.txt)
# ===========================================================================
class Stm32Sim(Slave):
    def __init__(self, slave_id, log, permissive=False, cable_a=32, ev_max_a=32.0):
        super().__init__(slave_id, "STM32", log)
        self.permissive = permissive
        self.r = [0] * STM_NB_REGS
        self.r[REG_OFFERED] = 16000
        self.started_at = time.monotonic()
        self.ready = False

        self.plugged = False
        self.cable_a = cable_a
        self.ev_max_a = ev_max_a
        self.ev_wants = True
        self.ev_current = 0.0
        self.ev_request_at = None
        self.stop_started_at = None

        self.evse = EVSE["INIT"]
        self.cp = "A1"
        self.event = "NONE"
        self.duty = 100
        self.cp_forced = None
        self.ambient = 30.0
        self.temp = 30.0

        self.k_cmd = False
        self.k_fb = False
        self.k_changed_at = 0.0

        self.lock_state = LOCK["UNLOCKED"]
        self.in1 = self.in2 = False
        self.pc7 = False
        self.lock_op = None            # (type, début, bloqué)
        self.lock_ready_at = 0.0
        self.jam_next = False

        self.faults = 0
        self.overcurrent_since = None
        self.last_measured_write = None
        self.low_setpoint_logged = False
        self.refresh_registers()

    # -- Modbus ------------------------------------------------------------
    def read(self, fc, address, count):
        if fc != 3:
            raise ModbusException(1, "la STM32 n'expose que des registres Holding (fonction 03)")
        if address + count > STM_NB_REGS:
            raise ModbusException(2, f"lecture {address}..{address + count - 1} hors table (0..14)")
        return self.r[address:address + count]

    def write(self, address, values):
        targets = list(range(address, address + len(values)))
        if any(a >= STM_NB_REGS for a in targets):
            raise ModbusException(2, "écriture hors table (0..14)")
        forbidden = [a for a in targets if a not in STM_WRITABLE]
        if forbidden:
            self.log(f"!! ÉCRITURE SUR REGISTRE EN LECTURE SEULE {forbidden} (valeurs {values})"
                     + (" : acceptée (--permissive)" if self.permissive else " : refusée"))
            if not self.permissive:
                raise ModbusException(2, "registre en lecture seule")
        for a, v in zip(targets, values):
            if a == REG_CMD and (v ^ self.r[REG_CMD]) & AUTH_BIT:
                self.log(f"Pi -> registre 13 : autorisation {'ON' if v & AUTH_BIT else 'OFF'}")
            if a == REG_OFFERED and v != self.r[REG_OFFERED]:
                self.log(f"Pi -> registre 14 : consigne {v} mA")
            if a == REG_MEASURED:
                self.last_measured_write = time.monotonic()
            self.r[a] = v

    # -- outils --------------------------------------------------------------
    def set_state(self, name):
        if self.evse != EVSE[name]:
            self.log(f"EVSE_STATE {name_of(EVSE, self.evse)} -> {name}")
            self.evse = EVSE[name]

    def set_event(self, name):
        if self.event != name:
            self.event = name
            self.log(f"événement CP : {name}")

    def set_cp(self, state):
        if self.cp != state:
            self.log(f"CP {self.cp} -> {state}")
            self.cp = state

    def contactor(self, now, closed):
        if self.k_cmd != closed:
            self.k_cmd = closed
            self.k_changed_at = now
            self.log(f"contacteur : commande {'FERMER' if closed else 'OUVRIR'}")

    def start_lock(self, now, kind):
        if self.lock_op or now < self.lock_ready_at:
            return
        jam = self.jam_next
        self.jam_next = False
        self.lock_op = (kind, now, jam)
        self.lock_state = LOCK["ENGAGING" if kind == "lock" else "RETRACTING"]
        self.log(f"verrou : début {'verrouillage' if kind == 'lock' else 'déverrouillage'}"
                 + (" (blocage simulé)" if jam else ""))

    def tick_lock(self, now):
        if not self.lock_op:
            self.in1 = self.in2 = False
            return
        kind, t0, jam = self.lock_op
        elapsed = now - t0
        stall_end = LOCK_TRAVEL_S + LOCK_STALL_S
        if kind == "lock":
            drive = (False, True)       # IN1 = 0, IN2 = 1
            self.pc7 = True             # pendant la fermeture PC7 reste à 1
        else:
            drive = (True, False)       # IN1 = 1, IN2 = 0
            if elapsed > LOCK_PC7_UNLOCK_S and not jam:
                self.pc7 = False

        if jam:
            if elapsed < LOCK_TIMEOUT_S:
                self.in1, self.in2 = drive
                return
            self.in1 = self.in2 = False
            self.lock_state = LOCK["TIMEOUT_LOCK" if kind == "lock" else "TIMEOUT_UNLOCK"]
            self.faults |= 1 << FAULT_LATCH_JAM
            self.lock_op = None
            self.lock_ready_at = now + 8 * LOCK_TIMEOUT_S
            self.log(f"verrou : PC6 jamais à 0 en {LOCK_TIMEOUT_S} s -> {name_of(LOCK, self.lock_state)}")
            return

        if elapsed < stall_end:
            self.in1, self.in2 = drive
        elif elapsed < stall_end + LOCK_BRAKE_S:
            self.in1 = self.in2 = True  # freinage
        else:
            self.in1 = self.in2 = False
            self.pc7 = kind == "lock"
            self.lock_state = LOCK["LOCKED" if kind == "lock" else "UNLOCKED"]
            self.lock_op = None
            self.lock_ready_at = now + 8 * stall_end
            self.log(f"verrou : {name_of(LOCK, self.lock_state)} (PC7 = {int(self.pc7)})")

    # -- comportement ----------------------------------------------------------
    def tick(self, now, dt):
        with self.lock:
            if not self.ready:
                if now - self.started_at > 1.0:
                    self.ready = True
                    self.set_state("IDLE")
                self.refresh_registers()
                return

            self.tick_lock(now)
            self.k_fb = self.k_cmd if now - self.k_changed_at > 0.05 else not self.k_cmd

            if self.temp > 80:
                self.faults |= 1 << FAULT_OVERTEMP
            if self.cp_forced:
                self.faults |= 1 << FAULT_PILOT

            auth = bool(self.r[REG_CMD] & AUTH_BIT)
            offered_ma = min(self.r[REG_OFFERED], self.cable_a * 1000) if self.plugged else 0

            if self.faults:
                self.set_state("FAULT")
                self.contactor(now, False)
                self.duty = 0 if self.cp_forced else 100
                self.set_cp(self.cp_forced or ("B1" if self.plugged else "A1"))
                if self.cp_forced:
                    self.set_event("PILOT_FAULT")
                if self.lock_state == LOCK["LOCKED"] and not self.k_fb:
                    self.start_lock(now, "unlock")
                self.ev_request_at = None
            elif not self.plugged:
                self.set_state("IDLE")
                self.set_cp("A1")
                self.duty = 100
                self.contactor(now, False)
                self.ev_request_at = self.stop_started_at = None
            elif not auth:
                if self.k_cmd or self.evse in (EVSE["STARTING"], EVSE["CHARGING"], EVSE["STOPPING"]):
                    self.stop_session(now)
                else:
                    self.set_state("STANDBY")
                    self.set_cp("B1")
                    self.duty = 100
                    if self.lock_state == LOCK["LOCKED"]:
                        self.start_lock(now, "unlock")
            else:
                self.run_session(now, offered_ma)

            self.update_ev_current(dt, offered_ma)
            self.check_overcurrent(now, offered_ma)
            target = self.ambient + 0.4 * self.ev_current
            self.temp += (target - self.temp) * min(1.0, dt / 30.0)
            self.refresh_registers()

    def stop_session(self, now):
        if self.stop_started_at is None:
            self.stop_started_at = now
            self.set_state("STOPPING")
            self.duty = 100
            self.set_event("EVSE_STOP_REQ")
            self.set_cp("C1" if self.cp == "C2" else "B1")
        elif now - self.stop_started_at > 0.5:
            self.set_cp("B1")
            self.set_event("EV_CONFIRM_STOP")
            self.contactor(now, False)
            self.set_state("STANDBY")
            self.stop_started_at = self.ev_request_at = None

    def run_session(self, now, offered_ma):
        self.stop_started_at = None
        if self.lock_state != LOCK["LOCKED"]:
            self.set_state("STARTING")
            self.set_cp("B1")
            self.duty = 100
            if self.lock_state == LOCK["UNLOCKED"]:
                self.start_lock(now, "lock")
            return
        if offered_ma < MIN_CURRENT_MA:
            if not self.low_setpoint_logged:
                self.log(f"consigne {offered_ma} mA < 6 A : pas de charge possible (IEC 61851)")
                self.low_setpoint_logged = True
            self.set_state("STANDBY")
            self.set_cp("B1")
            self.duty = 100
            self.contactor(now, False)
            self.ev_request_at = None
            return
        self.low_setpoint_logged = False
        self.duty = round(offered_ma / 1000 / 0.6)
        if not self.ev_wants:
            if self.cp == "C2":
                self.set_event("EV_STOP_CHARGING")
            self.set_cp("B2")
            self.contactor(now, False)
            self.set_state("STARTING")
            self.ev_request_at = None
        elif self.ev_request_at is None:
            self.set_cp("B2")
            self.set_event("ALLOW_CHARGING")
            self.set_state("STARTING")
            self.ev_request_at = now + 1.0
        elif now >= self.ev_request_at:
            if self.cp != "C2":
                self.set_event("EV_REQ_CHARGING")
                self.set_cp("C2")
            self.contactor(now, True)
            if self.k_fb:
                self.set_state("CHARGING")

    def update_ev_current(self, dt, offered_ma):
        target = min(offered_ma / 1000, self.ev_max_a) if (self.k_fb and self.cp == "C2") else 0.0
        step = target - self.ev_current
        self.ev_current += max(-10 * dt, min(5 * dt, step))

    def check_overcurrent(self, now, offered_ma):
        measured = self.r[REG_MEASURED]
        if self.k_fb and measured > offered_ma * 1.1 + 500:
            if self.overcurrent_since is None:
                self.overcurrent_since = now
            elif now - self.overcurrent_since > 3:
                self.faults |= 1 << FAULT_OVERCURRENT
                self.log(f"surintensité : registre 5 = {measured} mA > consigne {offered_ma} mA")
                self.overcurrent_since = None
        else:
            self.overcurrent_since = None

    def refresh_registers(self):
        r = self.r
        r[0] = self.evse
        r[1] = (CP[self.cp] << 8) | CP_EVT[self.event]
        pp = 1 if self.plugged else 0
        r[2] = (pp << 8) | (self.cable_a if pp else 0)
        r[3] = CP_MV[self.cp] & 0xFFFF   # -12 V -> 0xD120 (int16), cf. point B1
        r[4] = self.duty if self.cp not in ("E", "F") else 0
        r[6], r[7] = float_to_regs_low_first(self.temp)
        r[8] = int(self.k_cmd) | (int(self.k_fb) << 1)
        r[9] = int(self.in1) | (int(self.in2) << 1) | (int(self.pc7) << 2)
        r[10] = self.lock_state
        r[11] = self.faults & 0xFFFF
        r[12] = (self.faults >> 16) & 0xFFFF

    # -- commandes clavier -------------------------------------------------------
    def plug(self, cable_a=None):
        with self.lock:
            if cable_a:
                self.cable_a = cable_a
            if not self.plugged:
                self.plugged = True
                self.set_event("TYPICAL_PLUG_IN")
                self.log(f"câble branché (calibre {self.cable_a} A)")

    def unplug(self):
        with self.lock:
            if self.lock_state in (LOCK["LOCKED"], LOCK["ENGAGING"], LOCK["RETRACTING"]):
                self.log("impossible : le câble est verrouillé (le Pi doit d'abord retirer l'autorisation)")
                return
            if self.plugged:
                self.plugged = False
                self.set_event("UNPLUG_UNDER_LOAD" if self.k_cmd else "UNPLUG_NO_LOAD")
                self.log("câble débranché")

    def status(self):
        with self.lock:
            faults = [FAULT_BITS.get(b, f"BIT{b}") for b in range(32) if self.faults & (1 << b)]
            age = ("jamais" if self.last_measured_write is None
                   else f"il y a {time.monotonic() - self.last_measured_write:.1f} s")
            return (f"EVSE={name_of(EVSE, self.evse)} CP={self.cp} ({CP_MV[self.cp]} mV, duty {self.r[4]}) "
                    f"evt={self.event} câble={'oui' if self.plugged else 'non'} "
                    f"auth={'ON' if self.r[REG_CMD] & AUTH_BIT else 'OFF'} consigne={self.r[REG_OFFERED]} mA "
                    f"contacteur cmd={int(self.k_cmd)} retour={int(self.k_fb)} "
                    f"verrou={name_of(LOCK, self.lock_state)} PC7={int(self.pc7)} "
                    f"VE={self.ev_current:.1f} A T={self.temp:.1f} °C "
                    f"reg5={self.r[REG_MEASURED]} mA (écrit {age}) défauts={faults or 'aucun'}")


# ===========================================================================
# MFM384-R-C
# ===========================================================================
MFM_INPUT_SIZE = 0xA2          # jusqu'à THD I3 (0xA0) inclus
MFM_HOLDING = {0x00: 0, 0x01: 0, 0x02: 5}   # mot de passe, réseau 3P-4W, secondaire TC 5 A


class Mfm384Sim(Slave):
    def __init__(self, slave_id, name, base_load, pf, log):
        super().__init__(slave_id, name, log)
        self.base_load = list(base_load)
        self.pf = pf
        self.input = [0] * MFM_INPUT_SIZE
        self.holding = dict(MFM_HOLDING)
        self.kwh = 1234.5 if base_load[0] else 87.2
        self.kvah = self.kwh * 1.05
        self.currents = [0.0, 0.0, 0.0]

    def read(self, fc, address, count):
        if fc == 4:
            if address + count > MFM_INPUT_SIZE:
                raise ModbusException(2, "adresse input hors table")
            return self.input[address:address + count]
        if fc == 3:
            if address not in self.holding or address + count - 1 not in self.holding:
                raise ModbusException(2, "adresse holding inconnue (page de la datasheet coupée)")
            return [self.holding[a] for a in range(address, address + count)]
        raise ModbusException(1)

    def write(self, address, values):
        targets = range(address, address + len(values))
        if any(a not in self.holding for a in targets):
            raise ModbusException(2)
        self.log(f"!! ÉCRITURE DE CONFIGURATION sur {self.name} : {dict(zip(targets, values))}")
        for a, v in zip(targets, values):
            self.holding[a] = v

    def set_float(self, address, value):
        self.input[address], self.input[address + 1] = float_to_regs_low_first(value)

    def update(self, now, dt, extra_currents):
        with self.lock:
            volts = [230 + 2 * math.sin(now / 7 + k) + random.uniform(-0.3, 0.3) for k in range(3)]
            loads = [b + (0.8 * math.sin(now / 13 + k) if b else 0.0) for k, b in enumerate(self.base_load)]
            amps = [max(0.0, l + e + (random.uniform(-0.05, 0.05) if l + e > 0.2 else 0)) for l, e in
                    zip(loads, extra_currents)]
            self.currents = amps
            pf = [self.pf if a > 0.2 else 1.0 for a in amps]
            kw = [v * a * p / 1000 for v, a, p in zip(volts, amps, pf)]
            kva = [v * a / 1000 for v, a in zip(volts, amps)]
            kvar = [math.sqrt(max(0.0, s * s - p * p)) for s, p in zip(kva, kw)]
            v_ll = [math.sqrt(3) * (volts[i] + volts[(i + 1) % 3]) / 2 for i in range(3)]
            self.kwh += sum(kw) * dt / 3600
            self.kvah += sum(kva) * dt / 3600

            values = {
                0x00: volts[0], 0x02: volts[1], 0x04: volts[2], 0x06: sum(volts) / 3,
                0x08: v_ll[0], 0x0A: v_ll[1], 0x0C: v_ll[2], 0x0E: sum(v_ll) / 3,
                0x10: amps[0], 0x12: amps[1], 0x14: amps[2], 0x16: sum(amps) / 3,
                0x18: kw[0], 0x1A: kw[1], 0x1C: kw[2],
                0x1E: kva[0], 0x20: kva[1], 0x22: kva[2],
                0x24: kvar[0], 0x26: kvar[1], 0x28: kvar[2],
                0x2A: sum(kw), 0x2C: sum(kva), 0x2E: sum(kvar),
                0x30: pf[0], 0x32: pf[1], 0x34: pf[2], 0x36: sum(pf) / 3,
                0x38: 50 + 0.02 * math.sin(now / 5), 0x3A: self.kwh, 0x3C: self.kvah,
            }
            for address, value in values.items():
                self.set_float(address, value)

    def status(self):
        with self.lock:
            return (f"{self.name} (esclave {self.slave_id}) I = "
                    + " / ".join(f"{a:.2f}" for a in self.currents) + f" A, {self.kwh:.2f} kWh"
                    + (" [MUET]" if self.muted else ""))


# ===========================================================================
# Bus RTU sur pty
# ===========================================================================
def expected_length(buf: bytes):
    if len(buf) < 2:
        return None
    fc = buf[1]
    if fc in (1, 2, 3, 4, 5, 6):
        return 8
    if fc in (15, 16):
        return 9 + buf[6] if len(buf) >= 7 else None
    return None


class RtuBus(threading.Thread):
    def __init__(self, fd, slaves, baud, simulate_timing, log, trace):
        super().__init__(daemon=True)
        self.fd = fd
        self.slaves = {s.slave_id: s for s in slaves}
        self.baud = baud
        self.simulate_timing = simulate_timing
        self.log = log
        self.trace = trace
        self.stats = {"trames": 0, "crc": 0, "exceptions": 0, "sans_reponse": 0}

    def frame_time(self, nbytes):
        return nbytes * 10 / self.baud    # 8N1 = 10 bits par octet

    def run(self):
        buf = bytearray()
        last_rx = time.monotonic()
        while True:
            ready, _, _ = select.select([self.fd], [], [], 0.005)
            now = time.monotonic()
            if ready:
                try:
                    buf += os.read(self.fd, 512)
                except OSError:
                    time.sleep(0.05)
                    continue
                last_rx = now
            while True:
                n = expected_length(buf)
                if n is None or len(buf) < n:
                    break
                frame = bytes(buf[:n])
                del buf[:n]
                self.process(frame)
            if buf and now - last_rx > 0.02:
                frame = bytes(buf)
                buf.clear()
                if len(frame) >= 4 and crc16(frame[:-2]) == struct.unpack("<H", frame[-2:])[0]:
                    self.process(frame)
                else:
                    self.log(f"octets ignorés (trame incomplète) : {frame.hex(' ')}")

    def process(self, frame: bytes):
        self.stats["trames"] += 1
        if crc16(frame[:-2]) != struct.unpack("<H", frame[-2:])[0]:
            self.stats["crc"] += 1
            self.log(f"CRC invalide, trame ignorée : {frame.hex(' ')}")
            return
        if self.trace:
            self.log(f"<- {frame.hex(' ')}")
        slave_id, fc, data = frame[0], frame[1], frame[2:-2]
        if self.simulate_timing:
            time.sleep(self.frame_time(len(frame)) + 3.5 * self.frame_time(1))
        targets = list(self.slaves.values()) if slave_id == 0 else [self.slaves.get(slave_id)]
        if targets == [None]:
            self.stats["sans_reponse"] += 1
            self.log(f"aucun esclave {slave_id} sur le bus : le maître va attendre son timeout")
            return
        for slave in targets:
            if slave.muted:
                self.stats["sans_reponse"] += 1
                continue
            try:
                pdu = slave.handle(fc, data)
            except ModbusException as exc:
                self.stats["exceptions"] += 1
                self.log(f"{slave.name} : exception {exc.code}" + (f" ({exc.reason})" if exc.reason else ""))
                pdu = bytes([fc | 0x80, exc.code])
            if slave_id == 0:
                continue          # diffusion : pas de réponse
            response = bytearray(with_crc(bytes([slave_id]) + pdu))
            if slave.corrupt_next:
                slave.corrupt_next = False
                response[-1] ^= 0xFF
                self.log(f"{slave.name} : réponse envoyée avec un CRC faux (injection)")
            if self.simulate_timing:
                time.sleep(self.frame_time(len(response)))
            if self.trace:
                self.log(f"-> {bytes(response).hex(' ')}")
            os.write(self.fd, bytes(response))


# ===========================================================================
# Programme principal
# ===========================================================================
HELP = """Commandes :
  plug [A]            brancher le câble (calibre en A, 32 par défaut)
  unplug              débrancher le câble
  ev <A>              courant maximal demandé par le véhicule
  evstop / evstart    le véhicule suspend / reprend la charge
  fault <bit>         activer un défaut (0..31), ex. fault 5 = arrêt d'urgence
  clear               effacer tous les défauts
  cp E | cp F | cp ok forcer le pilote en état E (0 V) ou F (-12 V), ou revenir à la normale
  jam                 la prochaine manœuvre du verrou se bloque (timeout)
  temp <°C>           fixer la température ambiante
  load <I1> <I2> <I3> charge de la maison (MFM installation) en A
  mute <id> / unmute <id>   un esclave ne répond plus / répond à nouveau
  crc <id>            la prochaine réponse de cet esclave aura un CRC faux
  status              état complet
  stats               statistiques du bus
  help / quit"""


def main():
    runtime = os.environ.get("XDG_RUNTIME_DIR") or "/tmp"
    p = argparse.ArgumentParser(description="Simulateur Modbus RTU : STM32 + 2 MFM384 sur un pty")
    p.add_argument("--link", default=os.path.join(runtime, "evse-rs485"),
                   help="lien vers le port virtuel à ouvrir côté maître")
    p.add_argument("--baud", type=int, default=9600)
    p.add_argument("--no-timing", action="store_true", help="répondre instantanément (sans délai 9600 bauds)")
    p.add_argument("--stm-id", type=int, default=14)
    p.add_argument("--borne-id", type=int, default=5)
    p.add_argument("--installation-id", type=int, default=10)
    p.add_argument("--ev-phases", type=int, choices=(1, 3), default=3)
    p.add_argument("--ev-phase", type=int, choices=(1, 2, 3), default=2, help="phase utilisée si --ev-phases 1")
    p.add_argument("--ev-max", type=float, default=32.0)
    p.add_argument("--cable", type=int, default=32)
    p.add_argument("--auto", action="store_true", help="brancher le câble automatiquement après 2 s")
    p.add_argument("--permissive", action="store_true",
                   help="accepter les écritures sur les registres en lecture seule (en les signalant)")
    p.add_argument("--trace", action="store_true", help="afficher chaque trame")
    args = p.parse_args()

    print_lock = threading.Lock()

    def log(message):
        with print_lock:
            print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)

    stm = Stm32Sim(args.stm_id, log, args.permissive, args.cable, args.ev_max)
    borne = Mfm384Sim(args.borne_id, "MFM borne", (0, 0, 0), 0.99, log)
    installation = Mfm384Sim(args.installation_id, "MFM installation", (3.0, 4.5, 2.0), 0.92, log)
    slaves = [stm, borne, installation]

    master_fd, slave_fd = os.openpty()
    tty.setraw(slave_fd)
    if os.path.islink(args.link):
        os.unlink(args.link)
    os.symlink(os.ttyname(slave_fd), args.link)

    bus = RtuBus(master_fd, slaves, args.baud, not args.no_timing, log, args.trace)
    bus.start()

    def model_loop():
        last = time.monotonic()
        while True:
            time.sleep(0.02)
            now = time.monotonic()
            dt, last = now - last, now
            stm.tick(now, dt)
            with stm.lock:
                ev = stm.ev_current
            per_phase = [ev] * 3 if args.ev_phases == 3 else [ev if k == args.ev_phase - 1 else 0.0 for k in range(3)]
            borne.update(now, dt, per_phase)
            installation.update(now, dt, per_phase)

    threading.Thread(target=model_loop, daemon=True).start()

    if args.auto:
        threading.Timer(2.0, stm.plug).start()

    print(f"Port virtuel : {args.link}  ({os.ttyname(slave_fd)}), {args.baud} bauds 8N1"
          + (", sans délai" if args.no_timing else ""))
    print(f"Esclaves : STM32={args.stm_id}, MFM borne={args.borne_id}, MFM installation={args.installation_id}")
    print("Hypothèses en attendant la version complète de registreModbus.txt :")
    for key, value in HYPOTHESES.items():
        print(f"  - {key} : {value}")
    print("Tapez 'help' pour la liste des commandes.\n")

    by_id = {s.slave_id: s for s in slaves}
    try:
        while True:
            try:
                line = input()
            except EOFError:          # stdin fermé (lancé en arrière-plan) : continuer à tourner
                while True:
                    time.sleep(3600)
            parts = line.split()
            if not parts:
                continue
            cmd, rest = parts[0].lower(), parts[1:]
            try:
                if cmd == "help":
                    print(HELP)
                elif cmd == "plug":
                    stm.plug(int(rest[0]) if rest else None)
                elif cmd == "unplug":
                    stm.unplug()
                elif cmd == "ev":
                    with stm.lock:
                        stm.ev_max_a = float(rest[0])
                elif cmd in ("evstop", "evstart"):
                    with stm.lock:
                        stm.ev_wants = cmd == "evstart"
                elif cmd == "fault":
                    bit = int(rest[0])
                    with stm.lock:
                        stm.faults |= 1 << bit
                    log(f"défaut injecté : bit {bit} {FAULT_BITS.get(bit, '')}")
                elif cmd == "clear":
                    with stm.lock:
                        stm.faults = 0
                        stm.cp_forced = None
                        if stm.temp > 80:
                            stm.ambient = stm.temp = 30.0
                        if stm.lock_state in (LOCK["TIMEOUT_LOCK"], LOCK["TIMEOUT_UNLOCK"]):
                            stm.lock_state = LOCK["LOCKED" if stm.pc7 else "UNLOCKED"]
                    log("défauts effacés")
                elif cmd == "cp":
                    with stm.lock:
                        stm.cp_forced = None if rest[0].lower() == "ok" else rest[0].upper()
                elif cmd == "jam":
                    with stm.lock:
                        stm.jam_next = True
                elif cmd == "temp":
                    with stm.lock:
                        stm.ambient = stm.temp = float(rest[0])
                elif cmd == "load":
                    with installation.lock:
                        installation.base_load = [float(x) for x in rest[:3]]
                elif cmd in ("mute", "unmute"):
                    by_id[int(rest[0])].muted = cmd == "mute"
                    log(f"esclave {rest[0]} {'muet' if cmd == 'mute' else 'répond à nouveau'}")
                elif cmd == "crc":
                    by_id[int(rest[0])].corrupt_next = True
                elif cmd == "status":
                    print(stm.status())
                    print(borne.status())
                    print(installation.status())
                elif cmd == "stats":
                    print(bus.stats)
                elif cmd in ("quit", "exit"):
                    break
                else:
                    print("commande inconnue, tapez 'help'")
            except (IndexError, ValueError, KeyError):
                print("argument manquant ou invalide, tapez 'help'")
    except KeyboardInterrupt:
        pass
    finally:
        if os.path.islink(args.link):
            os.unlink(args.link)


if __name__ == "__main__":
    sys.exit(main())
