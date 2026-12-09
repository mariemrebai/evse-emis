#!/usr/bin/env python3
"""
Scanner d'adresses Modbus RTU : quels équipements répondent sur le bus RS485 ?

Sert à trouver l'adresse réelle d'une MFM (une MFM384 neuve a l'adresse 1)
ou à vérifier les réglages de communication (vitesse, parité).

    .venv/bin/python scan.py                      # 9600 8N1, adresses 1 à 247
    .venv/bin/python scan.py --parity even        # essayer une autre parité
    .venv/bin/python scan.py --all                # toutes les vitesses / parités
    .venv/bin/python scan.py --port /dev/ttyUSB0

IMPORTANT : arrêter la borne avant (Ctrl + C sur lancer.sh / dev.sh) : un seul
programme à la fois peut utiliser le port série.

Lecture seule : envoie uniquement des lectures (fonction 04, puis 03),
aucune écriture.
"""
import argparse
import struct
import sys
import time

import serial

DEFAULT_PORT = "/dev/serial/by-id/usb-Silicon_Labs_CP2103_USB_to_UART_Bridge_Controller_0001-if00-port0"
PARITIES = {"none": serial.PARITY_NONE, "even": serial.PARITY_EVEN, "odd": serial.PARITY_ODD}


def crc16(data: bytes) -> int:
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = (crc >> 1) ^ 0xA001 if crc & 1 else crc >> 1
    return crc


def request(slave: int, function: int, address: int, count: int) -> bytes:
    frame = struct.pack(">BBHH", slave, function, address, count)
    return frame + struct.pack("<H", crc16(frame))


def ask(port: serial.Serial, slave: int, function: int, address: int, count: int):
    """Renvoie les registres lus, 'exception' si l'esclave répond par une erreur, None si muet."""
    port.reset_input_buffer()
    port.write(request(slave, function, address, count))
    expected = 5 + 2 * count
    data = port.read(expected)
    if len(data) >= 5 and data[0] == slave and data[1] == function | 0x80:
        return "exception"  # l'esclave existe mais refuse cette lecture
    if len(data) != expected or data[0] != slave or data[1] != function:
        return None
    if crc16(data[:-2]) != struct.unpack("<H", data[-2:])[0]:
        return None
    return list(struct.unpack(f">{count}H", data[3:-2]))


def float_cdab(low: int, high: int) -> float:
    return struct.unpack(">f", struct.pack(">HH", high, low))[0]


def scan(port_path, baud, parity, first, last, timeout):
    found = []
    with serial.Serial(port_path, baud, bytesize=8, parity=PARITIES[parity], stopbits=1, timeout=timeout) as port:
        for slave in range(first, last + 1):
            print(f"\r  {baud} bauds, parité {parity} : adresse {slave:3d}", end="", flush=True)
            regs = ask(port, slave, 4, 0x00, 2)  # MFM384 : tension V1 (input register)
            if regs is None:
                regs = ask(port, slave, 3, 0, 1)  # STM32 : EVSE_STATE (holding register)
                kind = "répond (registres holding : STM32 ?)" if regs not in (None, "exception") else None
            elif regs == "exception":
                kind = "répond, mais refuse la lecture 0x00 (fonction 04)"
            else:
                kind = f"MFM probable : V1 = {float_cdab(*regs):.1f} V"
            if regs == "exception" and kind is None:
                kind = "répond par une erreur Modbus"
            if kind:
                found.append((slave, kind))
                print(f"\r  -> adresse {slave:3d} : {kind}{' ' * 20}")
            time.sleep(0.01)
    print("\r" + " " * 60 + "\r", end="")
    return found


def main():
    p = argparse.ArgumentParser(description="Scanner d'adresses Modbus RTU (lecture seule)")
    p.add_argument("--port", default=DEFAULT_PORT)
    p.add_argument("--baud", type=int, default=9600)
    p.add_argument("--parity", choices=PARITIES, default="none")
    p.add_argument("--all", action="store_true", help="essayer 9600/19200 et toutes les parités")
    p.add_argument("--first", type=int, default=1)
    p.add_argument("--last", type=int, default=247)
    p.add_argument("--timeout", type=float, default=0.5, help="attente d'une réponse, en s")
    a = p.parse_args()

    combos = ([(b, par) for b in (9600, 19200) for par in PARITIES] if a.all else [(a.baud, a.parity)])
    total = []
    try:
        for baud, parity in combos:
            print(f"Scan {a.port} : {baud} bauds, 8 bits, parité {parity}, 1 stop")
            found = scan(a.port, baud, parity, a.first, a.last, a.timeout)
            total += [(baud, parity, s, k) for s, k in found]
            if not found:
                print("  aucun équipement")
    except serial.SerialException as err:
        print(f"\nPort inaccessible : {err}\n(la borne est-elle arrêtée ? l'adaptateur est-il branché ?)")
        return 1
    except KeyboardInterrupt:
        print("\nInterrompu.")

    print("\nRésumé :")
    for baud, parity, slave, kind in total:
        print(f"  {baud} bauds, parité {parity}, adresse {slave} : {kind}")
    if not total:
        print("  personne n'a répondu : vérifier alimentation, fils A/B (+/-), masse, terminaisons.")
    print("\nAttendu par la borne : STM32 = 14, MFM borne = 5, MFM installation = 10 (9600, parité none).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
