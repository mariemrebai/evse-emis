#!/usr/bin/env python3
"""
Maître Modbus de test : joue le rôle du Raspberry Pi sur le bus RS485.

Il vérifie, registre par registre, que la STM32 (table registreModbus.txt)
et les deux MFM384-R-C répondent et se décodent correctement, puis il
déroule une session de charge complète (autorisation, consigne, arrêt).

Le même script marche contre le simulateur (port virtuel) et, plus tard,
contre le vrai bus (adaptateur USB-RS485) : seul --port change.
Il affiche OK / AVERT / ÉCHEC pour chaque contrôle et renvoie le code 1
s'il y a au moins un ÉCHEC.

Les hypothèses (bit d'autorisation, registres modifiables...) sont les
mêmes que celles du simulateur, voir HYPOTHESES dans simulator.py.
"""
import argparse
import os
import struct
import sys
import time

from pymodbus.client import ModbusSerialClient

AUTH_BIT = 0x0001
STM_NB_REGS = 15
MFM_BLOCK = 0x3C            # 0x00 .. 0x3B : tensions -> kWh importés
EVSE = ["INIT", "IDLE", "STANDBY", "STARTING", "CHARGING", "STOPPING", "FAULT"]
CP = ["NO_VALID", "A1", "A2", "B1", "B2", "C1", "C2", "D1", "D2", "E", "F"]
LOCK = ["UNLOCKED", "LOCKED", "ENGAGING", "RETRACTING", "TIMEOUT_LOCK", "TIMEOUT_UNLOCK",
        "TAMPER_UNLOCKED", "TAMPER_LOCKED"]

results = []


def report(level, title, detail=""):
    results.append(level)
    mark = {"OK": "\033[32mOK    \033[0m", "AVERT": "\033[33mAVERT \033[0m", "ÉCHEC": "\033[31mÉCHEC \033[0m",
            "INFO": "      "}[level]
    print(f"  {mark} {title}" + (f" : {detail}" if detail else ""))


def section(title):
    print(f"\n== {title}")


class Bus:
    def __init__(self, port, baud, timeout):
        self.client = ModbusSerialClient(port=port, baudrate=baud, timeout=timeout, retries=0)
        if not self.client.connect():
            sys.exit(f"Impossible d'ouvrir {port} (le simulateur est-il lancé ?)")

    def call(self, fn, *args, **kwargs):
        """Renvoie (réponse, erreur) ; erreur = texte si timeout ou exception Modbus."""
        try:
            res = fn(*args, **kwargs)
        except Exception as exc:  # timeout, CRC... selon la version de pymodbus
            return None, f"pas de réponse valide ({exc.__class__.__name__})"
        if res.isError():
            code = getattr(res, "exception_code", None)
            return None, f"exception Modbus {code}" if code else str(res)
        return res, None

    def read_holding(self, slave, address, count):
        return self.call(self.client.read_holding_registers, address, count=count, device_id=slave)

    def read_input(self, slave, address, count):
        return self.call(self.client.read_input_registers, address, count=count, device_id=slave)

    def write(self, slave, address, value):
        return self.call(self.client.write_register, address, value, device_id=slave)

    def close(self):
        self.client.close()


def f32(regs, offset, word_order="little"):
    return ModbusSerialClient.convert_from_registers(
        regs[offset:offset + 2], ModbusSerialClient.DATATYPE.FLOAT32, word_order=word_order)


def i16(value):
    return value - 0x10000 if value & 0x8000 else value


def decode_stm(r):
    return {
        "evse": EVSE[r[0]] if r[0] < len(EVSE) else f"? {r[0]}",
        "cp": CP[r[1] >> 8] if (r[1] >> 8) < len(CP) else f"? {r[1] >> 8}",
        "event": r[1] & 0xFF,
        "pp": r[2] >> 8,
        "calibre": r[2] & 0xFF,
        "cp_mv_uint16": r[3],
        "cp_mv_int16": i16(r[3]),
        "duty": r[4],
        "measured_ma": r[5],
        "temp": f32(r, 6),
        "k_cmd": bool(r[8] & 1),
        "k_fb": bool(r[8] & 2),
        "in1": bool(r[9] & 1),
        "in2": bool(r[9] & 2),
        "pc7": bool(r[9] & 4),
        "lock": LOCK[r[10]] if r[10] < len(LOCK) else f"? {r[10]}",
        "faults": r[11] | (r[12] << 16),
        "cmd": r[13],
        "offered_ma": r[14],
    }


def read_stm(bus, sid):
    res, err = bus.read_holding(sid, 0, STM_NB_REGS)
    return (decode_stm(res.registers), res.registers) if res else (None, err)


def read_mfm(bus, sid):
    res, err = bus.read_input(sid, 0x00, MFM_BLOCK)
    if not res:
        return None, err
    r = res.registers
    return {
        "v": [f32(r, a) for a in (0x00, 0x02, 0x04)],
        "i": [f32(r, a) for a in (0x10, 0x12, 0x14)],
        "kw": f32(r, 0x2A), "pf": f32(r, 0x36), "hz": f32(r, 0x38), "kwh": f32(r, 0x3A),
        "raw": r,
    }, None


def wait_for(bus, sid, predicate, timeout, borne_id, description, feed=True):
    """Interroge la STM32 jusqu'à ce que predicate(état) soit vrai. Recopie au passage
    le courant mesuré dans le registre 5, comme le fera l'application réelle."""
    deadline = time.monotonic() + timeout
    state = None
    while time.monotonic() < deadline:
        state, _ = read_stm(bus, sid)
        if state and predicate(state):
            return state
        if feed:
            send_measured_current(bus, sid, borne_id)
        time.sleep(0.25)
    report("ÉCHEC", description, f"délai {timeout} s dépassé, dernier état : {short(state)}")
    return None


def send_measured_current(bus, sid, borne_id):
    mfm, _ = read_mfm(bus, borne_id)
    if mfm:
        ma = round(max(mfm["i"]) * 1000)
        if 0 <= ma <= 0xFFFF:
            bus.write(sid, 5, ma)


def short(s):
    if not s:
        return "illisible"
    return (f"{s['evse']} CP={s['cp']} duty={s['duty']} contacteur={int(s['k_cmd'])}/{int(s['k_fb'])} "
            f"verrou={s['lock']} défauts=0x{s['faults']:08X}")


# ---------------------------------------------------------------------------
def test_presence(bus, a):
    section("1. Présence des esclaves")
    for name, fn, sid in (("STM32", bus.read_holding, a.stm_id), ("MFM borne", bus.read_input, a.borne_id),
                          ("MFM installation", bus.read_input, a.installation_id)):
        t0 = time.monotonic()
        res, err = fn(sid, 0, 2)
        dt = (time.monotonic() - t0) * 1000
        report("OK" if res else "ÉCHEC", f"{name} (esclave {sid})", f"{dt:.0f} ms" if res else err)


def test_stm(bus, a):
    section("2. STM32 : lecture des registres 0 à 14 en une seule requête")
    s, raw = read_stm(bus, a.stm_id)
    if not s:
        report("ÉCHEC", "lecture 0..14", raw)
        return
    report("OK", "lecture 0..14", " ".join(f"{v:04X}" for v in raw))
    report("INFO", "état", short(s))
    report("OK" if not s["evse"].startswith("?") else "ÉCHEC", "registre 0 EVSE_STATE", s["evse"])
    report("OK" if not s["cp"].startswith("?") else "ÉCHEC", "registre 1 CP", f"{s['cp']}, événement {s['event']}")
    report("OK" if s["pp"] <= 2 else "ÉCHEC", "registre 2 PP", f"état {s['pp']}, calibre {s['calibre']} A")
    level = "OK" if s["cp_mv_uint16"] == s["cp_mv_int16"] else "AVERT"
    report(level, "registre 3 CP_MAX_VOLTAGE",
           f"{s['cp_mv_int16']} mV en int16 / {s['cp_mv_uint16']} mV en uint16 (doc)")
    report("OK" if s["duty"] <= 100 else "AVERT", "registre 4 duty", f"{s['duty']} (unité supposée : %)")
    report("OK" if -40 < s["temp"] < 120 else "ÉCHEC", "registres 6-7 température (mot bas en 6)",
           f"{s['temp']:.1f} °C ; mots inversés -> {f32(raw, 6, 'big'):.3g}")
    report("INFO", "registre 8 contacteur", f"commande={int(s['k_cmd'])} retour={int(s['k_fb'])}")
    report("INFO", "registre 9 verrou", f"IN1={int(s['in1'])} IN2={int(s['in2'])} PC7={int(s['pc7'])}")
    report("OK" if not s["lock"].startswith("?") else "ÉCHEC", "registre 10 LOCK_STATE", s["lock"])
    report("OK" if s["faults"] == 0 else "AVERT", "registres 11-12 FAULT_MASK 32 bits", f"0x{s['faults']:08X}")
    report("INFO", "registres 13 / 14", f"commandes=0x{s['cmd']:04X}, consigne={s['offered_ma']} mA")

    res, err = bus.read_holding(a.stm_id, 0, STM_NB_REGS + 1)
    report("OK" if not res else "AVERT", "lecture 0..15 (hors table)",
           f"refusée ({err})" if not res else "acceptée : la table a plus de 15 registres ?")


def test_mfm(bus, a):
    for title, sid in (("MFM borne", a.borne_id), ("MFM installation", a.installation_id)):
        section(f"3. {title} (esclave {sid}) : input registers 0x00..0x3B")
        m, err = read_mfm(bus, sid)
        if not m:
            report("ÉCHEC", "lecture", err)
            continue
        v_ok = all(180 < v < 260 for v in m["v"])
        report("OK" if v_ok else "ÉCHEC", "tensions V1/V2/V3 (0x00..0x04)", " / ".join(f"{v:.1f}" for v in m["v"]) + " V")
        i_ok = all(0 <= i < 100 for i in m["i"])
        report("OK" if i_ok else "ÉCHEC", "courants I1/I2/I3 (0x10..0x14)", " / ".join(f"{i:.2f}" for i in m["i"]) + " A")
        report("OK" if 45 < m["hz"] < 55 else "ÉCHEC", "fréquence (0x38)", f"{m['hz']:.2f} Hz")
        report("OK" if 0 <= m["pf"] <= 1.0001 else "ÉCHEC", "PF moyen (0x36)", f"{m['pf']:.2f}")
        report("OK" if m["kwh"] >= 0 else "ÉCHEC", "énergie importée (0x3A)", f"{m['kwh']:.2f} kWh, {m['kw']:.3f} kW")
        wrong = [f32(m["raw"], a_, "big") for a_ in (0x06, 0x08, 0x0A)]
        report("INFO", "lu avec la config actuelle d'evse_ui (0x06/0x08/0x0A, ordre big)",
               " / ".join(f"{w:.3g}" for w in wrong) + "  <- ce ne sont pas des courants")


def test_writes(bus, a):
    section("4. Écritures du Raspberry Pi vers la STM32")
    m, _ = read_mfm(bus, a.borne_id)
    value = round(max(m["i"]) * 1000) if m else 1234
    res, err = bus.write(a.stm_id, 5, value)
    back, _ = bus.read_holding(a.stm_id, 5, 1)
    ok = res and back and back.registers[0] == value
    report("OK" if ok else "ÉCHEC", "registre 5 MEASURED_CURRENT_MA", f"écrit {value} mA" if ok else (err or "relecture différente"))

    res, err = bus.write(a.stm_id, 14, a.setpoint)
    back, _ = bus.read_holding(a.stm_id, 14, 1)
    ok = res and back and back.registers[0] == a.setpoint
    report("OK" if ok else "ÉCHEC", "registre 14 consigne", f"{a.setpoint} mA" if ok else (err or "relecture différente"))

    before, _ = bus.read_holding(a.stm_id, 11, 2)
    res, err = bus.write(a.stm_id, 12, 0x0001)
    if res:
        report("AVERT", "écriture dans le registre 12 (ancien bit d'autorisation)",
               "ACCEPTÉE : elle modifie le FAULT_MASK ; c'est l'erreur de l'ancien script")
        if before:
            bus.write(a.stm_id, 12, before.registers[1])
    else:
        report("OK", "écriture dans le registre 12 (ancien bit d'autorisation) refusée", err)


def set_auth(bus, sid, enabled):
    res, err = bus.read_holding(sid, 13, 1)
    if not res:
        return err
    value = res.registers[0] | AUTH_BIT if enabled else res.registers[0] & ~AUTH_BIT & 0xFFFF
    res, err = bus.write(sid, 13, value)
    return err


def test_session(bus, a):
    section("5. Session de charge complète")
    print("  (si le câble n'est pas branché, tapez 'plug' dans le simulateur, ou lancez-le avec --auto)")
    s = wait_for(bus, a.stm_id, lambda s: s["pp"] == 1, a.plug_timeout, a.borne_id, "câble branché (PP)")
    if not s:
        return
    report("OK", "câble détecté", f"calibre {s['calibre']} A, {short(s)}")

    err = set_auth(bus, a.stm_id, True)
    report("OK" if not err else "ÉCHEC", "autorisation (registre 13 bit 0 = 1)", err or "")

    s = wait_for(bus, a.stm_id, lambda s: s["evse"] == "CHARGING", 15, a.borne_id, "passage en CHARGING")
    if not s:
        set_auth(bus, a.stm_id, False)
        return
    report("OK", "EVSE en CHARGING", short(s))
    report("OK" if s["lock"] == "LOCKED" and s["pc7"] else "ÉCHEC", "verrou LOCKED et PC7 = 1")
    report("OK" if s["k_cmd"] and s["k_fb"] else "ÉCHEC", "contacteur commandé et retour confirmé")
    expected_duty = round(min(a.setpoint, s["calibre"] * 1000) / 1000 / 0.6)
    report("OK" if abs(s["duty"] - expected_duty) <= 1 else "ÉCHEC", "duty = courant / 0,6",
           f"{s['duty']} %, attendu {expected_duty} %")

    for _ in range(12):           # laisser le courant monter
        send_measured_current(bus, a.stm_id, a.borne_id)
        time.sleep(0.25)
    m, _ = read_mfm(bus, a.borne_id)
    target = min(a.setpoint, s["calibre"] * 1000) / 1000
    if m:
        report("OK" if max(m["i"]) <= target * 1.1 + 0.5 and max(m["i"]) > 1 else "ÉCHEC",
               "le MFM borne voit le courant du véhicule", f"{max(m['i']):.2f} A pour une consigne de {target:.1f} A")
    inst, _ = read_mfm(bus, a.installation_id)
    if m and inst:
        report("OK" if all(ii >= ib for ii, ib in zip(inst["i"], m["i"])) else "AVERT",
               "MFM installation >= MFM borne sur chaque phase",
               " / ".join(f"{ii:.1f}" for ii in inst["i"]) + " A")

    lower = max(6000, a.setpoint // 2)
    bus.write(a.stm_id, 14, lower)
    deadline = time.monotonic() + 6
    current = None
    while time.monotonic() < deadline:
        send_measured_current(bus, a.stm_id, a.borne_id)
        m, _ = read_mfm(bus, a.borne_id)
        current = max(m["i"]) if m else None
        if current is not None and current <= lower / 1000 * 1.1 + 0.5:
            break
        time.sleep(0.25)
    report("OK" if current is not None and current <= lower / 1000 * 1.1 + 0.5 else "ÉCHEC",
           "le courant suit une baisse de consigne", f"consigne {lower} mA -> {current if current is None else round(current, 2)} A")
    bus.write(a.stm_id, 14, a.setpoint)

    err = set_auth(bus, a.stm_id, False)
    report("OK" if not err else "ÉCHEC", "retrait de l'autorisation (registre 13 bit 0 = 0)", err or "")
    s = wait_for(bus, a.stm_id, lambda s: s["evse"] == "STANDBY" and s["lock"] == "UNLOCKED", 10, a.borne_id,
                 "retour en STANDBY et déverrouillage")
    if s:
        report("OK" if not s["k_cmd"] and not s["k_fb"] else "ÉCHEC", "contacteur ouvert après l'arrêt", short(s))
        report("OK" if not s["pc7"] else "ÉCHEC", "PC7 = 0 (déverrouillé)")


def test_timing(bus, a):
    section(f"6. Charge du bus à {a.baud} bauds")
    samples = {"stm": [], "mfm": []}
    for _ in range(5):
        t0 = time.monotonic(); bus.read_holding(a.stm_id, 0, STM_NB_REGS); samples["stm"].append(time.monotonic() - t0)
        t0 = time.monotonic(); bus.read_input(a.borne_id, 0, MFM_BLOCK); samples["mfm"].append(time.monotonic() - t0)
    stm_ms = 1000 * sum(samples["stm"]) / 5
    mfm_ms = 1000 * sum(samples["mfm"]) / 5
    report("INFO", "lecture STM32 (15 registres)", f"{stm_ms:.0f} ms mesurés")
    report("INFO", "lecture MFM (60 registres)", f"{mfm_ms:.0f} ms mesurés")
    write_ms = stm_ms * 0.5
    busy = 4 * stm_ms + 2 * mfm_ms + 1 * write_ms     # par seconde
    level = "OK" if busy < 600 else ("AVERT" if busy < 900 else "ÉCHEC")
    report(level, "cycle prévu (STM32 4x/s + 2 MFM 1x/s + 1 écriture/s)", f"bus occupé ~{busy / 10:.0f} %")


def main():
    runtime = os.environ.get("XDG_RUNTIME_DIR") or "/tmp"
    p = argparse.ArgumentParser(description="Maître Modbus de test (rôle du Raspberry Pi)")
    p.add_argument("--port", default=os.path.join(runtime, "evse-rs485"),
                   help="port série : lien du simulateur ou /dev/serial/by-id/... en réel")
    p.add_argument("--baud", type=int, default=9600)
    p.add_argument("--timeout", type=float, default=0.5)
    p.add_argument("--stm-id", type=int, default=14)
    p.add_argument("--borne-id", type=int, default=5)
    p.add_argument("--installation-id", type=int, default=10)
    p.add_argument("--setpoint", type=int, default=16000, help="consigne de courant en mA (registre 14)")
    p.add_argument("--plug-timeout", type=float, default=30)
    p.add_argument("--no-session", action="store_true", help="ne pas dérouler la session de charge")
    p.add_argument("--no-write", action="store_true",
                   help="lecture seule : aucune écriture (premier essai sur le vrai matériel)")
    a = p.parse_args()

    bus = Bus(a.port, a.baud, a.timeout)
    print(f"Maître Modbus sur {a.port}, {a.baud} bauds 8N1")
    try:
        test_presence(bus, a)
        test_stm(bus, a)
        test_mfm(bus, a)
        if not a.no_write:
            test_writes(bus, a)
            if not a.no_session:
                test_session(bus, a)
        test_timing(bus, a)
    finally:
        bus.close()

    print(f"\nRésultat : {results.count('OK')} OK, {results.count('AVERT')} AVERT, {results.count('ÉCHEC')} ÉCHEC")
    return 1 if "ÉCHEC" in results else 0


if __name__ == "__main__":
    sys.exit(main())
