# Interface EVSE : simulation et matériel réel

Ce document compare le code actuel de l'interface (backend Node.js sur le Raspberry Pi 5)
avec la documentation matérielle suivante :

- Guide technique RED-BEET-E 1.1 / Raspberry Pi 5 (QCA7005 en SPI)
- Phoenix Contact EV-T2M3SO12-3P-B : actionneur de verrouillage
- Table d'interconnexion des broches STM32
- Logique de commande du verrou motorisé (STM32)

Vérifications faites sur le Pi : noyau 6.18.60+rpt-rpi-2712, le 2 décembre 2026.

---

## 1. Ce qui existe aujourd'hui dans le code

La borne tourne en **mode simulation** (`"mode": "simulation"` dans `backend/data/config.json`).
Le matériel passe par deux interfaces (`ConsumptionMeter`, `ChargerController`), et le choix
se fait uniquement dans [`backend/src/container.js`](../backend/src/container.js).

| Rôle | En simulation (actif) | En mode matériel (écrit, jamais testé sur le matériel) |
|---|---|---|
| Lire les MFM (Iconsommation, courant de la borne) | `SimulatedConsumptionMeter` : valeurs aléatoires | [`modbusConsumptionMeter.js`](../backend/src/services/hardware/modbusConsumptionMeter.js) : Modbus RTU sur `/dev/ttyUSB0`, registres SDM630 |
| Piloter la STM32 | `SimulatedCharger` : écrit seulement dans le journal | [`stm32Charger.js`](../backend/src/services/hardware/stm32Charger.js) : UART `/dev/ttyAMA0` 115200, trames `$SETI,16.0*CS` et `$STOP*CS` |
| Savoir si le véhicule est branché ou en charge | Déduit du courant mesuré par la MFM « borne » (> 1 A), voir [`chargeSession.js`](../backend/src/domain/chargeSession.js) | Même chose |
| Temps | Accéléré ×20 | Temps réel |

**Point important :** le protocole `$SETI` / `$STOP` / `$ACK` est une proposition. Rien dans la
documentation matérielle ne le définit. Il doit correspondre au firmware de la STM32.

## 2. Ce que disent les documents, et qui le gère

| Document | Qui le gère | Effet sur l'interface |
|---|---|---|
| **QCA7005 / RED-BEET-E ↔ Pi 5 (SPI)** | Le noyau Linux et la pile ISO 15118 (SECC), pas l'interface | Indirect, voir la section 3 |
| **Verrou motorisé** (PB14/PB15, PC6 pour le blocage, PC7 pour le contact) | Le firmware de la STM32 : séquences, freinage, timeout de 1,5 s, pause de 8× la durée de commande | L'interface doit **recevoir** l'état du verrou et ses défauts |
| **Table des broches STM32** : CP/PP, RCMU, arrêt d'urgence, contacteur, isolement, thermique | Le firmware de la STM32 | L'interface doit **afficher** ces états et défauts. Aujourd'hui elle n'en connaît aucun. |

## 3. Vérifications faites sur le Pi

- `modinfo qca7000` **échoue**. Le module s'appelle **`qcaspi`** (« Qualcomm Atheros QCA7000
  SPI Driver »), et il est bien présent. La commande du guide (page 4) est à corriger :
  `modinfo qcaspi`, puis `sudo modprobe qcaspi`.
- Il n'est pas nécessaire d'écrire le Device Tree à la main : l'overlay **`qca7000.dtbo`**
  existe déjà, avec `int_pin=23` par défaut. Mais sa vitesse par défaut est de **12 MHz**,
  alors que le guide demande de démarrer à 8 MHz. Il faudrait donc ajouter dans
  `/boot/firmware/config.txt` :

  ```
  dtparam=spi=on
  dtoverlay=qca7000,int_pin=23,speed=8000000
  ```

  Pour l'instant, `dtparam=spi=on` est **commenté** (ligne 8). C'est un réglage système,
  il n'a pas été modifié.
- Comme le dit le guide, rien ne gère **RESETN/GPIO24** : il faut le pull-up de 10 kΩ, et
  éventuellement relâcher le reset au démarrage par un script.
- Aucun conflit de broches entre le QCA (GPIO 8 à 11, 23, 24) et l'UART STM32
  (GPIO 14/15, `dtparam=uart0=on` est déjà actif).

## 4. Ce qu'il faut remplacer ou ajouter pour que ce soit réel

1. **Protocole Pi ↔ STM32** : l'aligner sur le firmware, et surtout ajouter une **trame
   d'état périodique** envoyée par la STM32 : état CP (A/B/C/E/F), courant du câble lu sur
   PP, verrou, retour du contacteur, et défauts (RCMU AC/DC, arrêt d'urgence, isolement,
   thermique, disjoncteur PD1). Aujourd'hui le Pi envoie des ordres mais ne reçoit qu'un ACK.
2. **Interface `ChargerController`** ([`contracts.js`](../backend/src/services/contracts.js)) :
   ajouter `readStatus()`, et peut-être `lock()` / `unlock()` si c'est le Pi qui commande le
   verrou plutôt que la STM32 en fonction de l'état CP.
3. **Session** : détecter « branché » et « en charge » par l'**état CP (B puis C)** au lieu du
   courant de la MFM. Ajouter un état **`fault`** qui coupe la recharge et l'affiche.
4. **Calcul d'Irecharge** : ajouter la limite du **câble lue sur PP** (13, 20, 32 ou 63 A),
   absente aujourd'hui. C'est une exigence de sécurité.
5. **Écrans** : afficher les messages de défaut (arrêt d'urgence, fuite de courant,
   verrouillage impossible…) et un diagnostic STM32 dans Paramètres.
6. **Configuration** : passer à `"mode": "hardware"`, puis vérifier les ports et les
   registres réels des MFM.

## 5. Questions à trancher avant de coder

- **Comment le Pi est-il relié à la STM32 ?** La table des broches STM32 ne montre aucune
  UART vers le Pi. Elle montre un **MAX485** (PB10/11/12). Le Pi parle-t-il à la STM32 en
  RS-485 ? Et les MFM sont-elles sur ce bus (côté STM32), ou sur un adaptateur USB-RS485
  côté Pi comme le suppose le code ?
- **Qui commande le verrou** : la STM32 seule (selon l'état CP), ou le Pi par une commande ?
- **Quelle pile ISO 15118 / SECC** tournera sur le Pi ? Elle utilisera l'interface réseau
  créée par `qcaspi` et devra échanger avec le backend.
- La ligne **PD1** est coupée sur la photo (page 2 de la table STM32). On suppose qu'il
  s'agit du disjoncteur différentiel.

## 6. Prochaine étape proposée

Quand ces points sont réglés : définir le protocole d'état et adapter `Stm32Charger`, avec un
simulateur qui produit les mêmes trames, pour continuer à tester sans le matériel.
