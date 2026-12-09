# Simulation du bus RS485 Modbus (avant le branchement réel)

Ce dossier simule le bus RS485 entier sans aucun matériel : un port série virtuel sur lequel trois esclaves Modbus RTU répondent.

| Esclave | Rôle | Table |
|---|---|---|
| 14 | STM32 | registreModbus.txt, registres Holding 0 à 14 (fonction 03, écriture 06/16) |
| 5 | MFM384-R-C de la borne | input registers (fonction 04), float CDAB |
| 10 | MFM384-R-C de l'installation | même table ; courant = maison + borne |

`test_master.py` joue le rôle du Raspberry Pi. Il vérifie chaque registre puis déroule une session de charge complète, et affiche OK / AVERT / ÉCHEC pour chaque contrôle.

## Installation (une seule fois)

```bash
cd tools/modbus-sim
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Utilisation

Terminal 1, le simulateur (`--auto` branche le câble après 2 s) :
```bash
.venv/bin/python simulator.py --auto
```

Terminal 2, le maître de test :
```bash
.venv/bin/python test_master.py
```

Dans le terminal du simulateur, `help` affiche les commandes d'injection : `plug`, `unplug`, `fault 5` (arrêt d'urgence), `cp F`, `jam` (verrou bloqué), `mute 10` (MFM qui ne répond plus), `crc 14`, `temp 85`, `load 10 12 8`, `status`...

Exemple : pendant une charge, taper `fault 4` dans le simulateur. La STM32 passe en FAULT, ouvre le contacteur et déverrouille. Le maître doit le voir dans les registres 0, 8, 10 et 11-12.

## Passer au vrai matériel

Le maître ne change pas, seul le port change. Commencer **en lecture seule** :
```bash
.venv/bin/python test_master.py --port /dev/serial/by-id/usb-Silicon_Labs_CP2103_USB_to_UART_Bridge_Controller_0001-if00-port0 --no-write
```
Ensuite, retirer `--no-write` quand les lectures sont correctes et que les hypothèses ci-dessous sont confirmées.

## Hypothèses à confirmer

Ces points ne sont pas définis dans registreModbus.txt. Ils sont rassemblés dans `HYPOTHESES` en tête de `simulator.py` et affichés au démarrage :

- registre 13 bit 0 = autorisation de charge ;
- registre 14 = consigne écrite par le Pi ;
- seuls les registres 5, 13 et 14 sont modifiables ;
- duty en % ;
- bits des registres 8 et 9 ;
- valeurs des états, événements et défauts (reprises de l'ancien script) ;
- esclave 5 = borne, esclave 10 = installation.

## Ce que la simulation ne teste pas

Le câblage électrique : polarité A/B, terminaisons 120 Ω, polarisation du bus, masse commune, pilotage DE/RE du MAX485. Elle ne teste pas non plus le vrai firmware de la STM32. Elle valide le protocole, les adresses, le décodage et la logique côté Pi.
