# Interface de la borne de recharge (EVSE)

Interface tactile (écran 10", 1280 × 800) d'une borne de recharge pour véhicules
hybrides rechargeables. Elle tourne sur un Raspberry Pi 5, lit les 2 centrales de
mesure (MFM) en RS485 / Modbus RTU et envoie le courant de recharge à la carte STM32.

```
┌──────────────┐  HTTP  ┌──────────────────────────────┐  RS485 / Modbus RTU  ┌───────┐
│  Chromium    │ ─────► │  Backend Node.js (Express)   │ ───────────────────► │ MFM 1 │
│  (kiosque)   │ ◄───── │  - API REST                  │                      │ MFM 2 │
│  React       │  JSON  │  - calcul Irecharge          │  UART  $SETI,16.0*XX └───────┘
└──────────────┘        │  - profils, véhicules        │ ───────────────────► STM32
                        └──────────────────────────────┘
```

## Parcours utilisateur

1. **Choix du profil** : chaque profil contient le véhicule (marque, modèle,
   capacité batterie, puissance AC, courant max, phases). À la création, ces
   valeurs viennent du moteur de recherche ; l'utilisateur les vérifie et les valide.
2. **Bienvenue + saisie** : % actuel de la batterie (obligatoire), % souhaité
   (facultatif, 100 % par défaut).
3. **Calcul** côté backend :
   `Irecharge = Imax(STEG) − Iconsommation(MFM) − marge`,
   limité par la borne et le véhicule, refusé sous 6 A (IEC 61851).
   Si la recharge est autorisée, Irecharge est envoyé à la STM32.
4. **Autorisation** : message « Vous pouvez brancher votre véhicule » et
   estimation (énergie en kWh, puissance, temps de recharge).

Le bouton ⚙ de l'accueil ouvre les **Paramètres** (code PIN, `1234` par défaut) :
réglage de Imax STEG et de la marge, avec les mesures des MFM en direct.

## Installation sur le Raspberry Pi

```bash
sudo apt install -y nodejs npm         # Node 20 (Debian 13)

cd ~/evse_ui/backend  && npm install
cd ~/evse_ui/frontend && npm install && npm run build
```

## Lancement

```bash
# Production : le backend sert aussi l'interface compilée (frontend/dist)
cd ~/evse_ui/backend && npm start       # http://localhost:3000
~/evse_ui/scripts/start-kiosk.sh        # Chromium plein écran

# Développement : chaque modification est appliquée automatiquement
~/evse_ui/scripts/dev.sh                # backend :3000 + interface http://localhost:5173
~/evse_ui/scripts/screen.sh             # ouvre l'interface sur l'écran du Pi (VNC),
                                        # même depuis le terminal de VS Code
```

Démarrage automatique : voir `scripts/evse-backend.service` pour le backend.
Pour Chromium avec labwc (Raspberry Pi OS Trixie), ajouter
`/home/evse/evse_ui/scripts/start-kiosk.sh &` dans `~/.config/labwc/autostart`.

## Configuration : `backend/data/config.json`

Créé automatiquement au premier démarrage, à partir de
`backend/src/config/defaultConfig.js`.

| Clé | Rôle |
|---|---|
| `mode` | `"simulation"` (aucun matériel requis) ou `"hardware"` |
| `grid.imaxA`, `grid.safetyMarginA` | Imax STEG et marge (modifiables dans l'écran Paramètres) |
| `grid.voltageV`, `grid.phases` | 230 V, monophasé (1) ou triphasé (3) |
| `charger.*` | Courant min/max de la borne, rendement, % visé par défaut |
| `rs485.*` | Port série du bus RS485 (ex. `/dev/ttyUSB0`, 9600 bauds, 8N1) |
| `meters[]` | Les 2 MFM : adresse Modbus, registres de courant, rôle |
| `stm32.*` | Port UART vers la STM32 |
| `settingsPin` | Code d'accès aux paramètres |

**MFM** : les registres par défaut sont ceux d'une Eastron SDM630 (input
registers `0x06/0x08/0x0A`, float32). Il faut les adapter à la documentation de
vos centrales. Seules les MFM de rôle `"consommation"` comptent dans Iconsommation.
On retient la phase la plus chargée. La MFM de rôle `"borne"` est seulement affichée.

**RS485** : le plus simple est un adaptateur USB-RS485 à direction automatique.

## Protocole Raspberry → STM32 (UART)

Trames ASCII de type NMEA, terminées par `\r\n`. `XX` est le XOR des octets
situés entre `$` et `*`, écrit en hexadécimal :

| Sens | Trame | Signification |
|---|---|---|
| Pi → STM32 | `$SETI,16.0*XX` | courant de recharge autorisé : 16,0 A |
| Pi → STM32 | `$STOP*XX` | arrêt de la recharge |
| STM32 → Pi | `$ACK,SETI*XX` | commande acceptée |
| STM32 → Pi | `$NACK,SETI,<raison>*XX` | commande refusée |

Sans ACK dans le délai `stm32.timeoutMs`, l'utilisateur voit une erreur et la
recharge n'est pas autorisée. Le protocole est isolé dans
`backend/src/services/hardware/stm32Protocol.js`.

## Organisation du code

```
backend/src/
  domain/            logique métier PURE (sans E/S) : facile à tester
    chargeCalculator.js   formule Irecharge + estimation de durée
    models.js             validation véhicule / profil / demande de recharge
    errors.js             erreurs métier -> codes HTTP
  services/
    contracts.js          interfaces : ProfileRepository, VehicleCatalog,
                          ConsumptionMeter, ChargerController
    chargingService.js    cas d'usage : lire MFM -> calculer -> envoyer STM32
    settingsService.js    Imax / marge protégés par PIN
    hardware/             Modbus RTU (MFM), UART (STM32), simulateurs
    repositories/         stockage JSON des profils, catalogue véhicules
  api/routes/        une route Express par domaine (profils, véhicules, recharge, paramètres)
  container.js       SEUL endroit qui choisit les implémentations (simulation/matériel)
  app.js, server.js
backend/data/vehicles.json      base du moteur de recherche véhicule (fournie, modifiable)
backend/data/vehicles-web.json  véhicules trouvés sur Internet, mémorisés automatiquement
backend/data/web-cache.json     cache des recherches Internet (peut être supprimé)

frontend/src/
  api/               accès à l'API (les écrans n'appellent jamais fetch directement)
  hooks/             useTouchFields (saisie tactile), useIdleReturn (retour accueil)
  components/        Button, Header, TouchField, NumericKeypad, VirtualKeyboard...
  screens/           un fichier par écran
  i18n/              traductions fr / en / ar + préférences (langue, thème clair/sombre)
  styles/global.css  thèmes sombre et clair (variables CSS)
```

### Principes SOLID appliqués

- **S (responsabilité unique)** : chaque classe ou module a un seul rôle : calcul,
  protocole STM32, lecture Modbus, stockage, routes HTTP.
- **O (ouvert / fermé)** : pour ajouter une source de véhicules (API web), un autre
  compteur ou une base SQLite, on écrit une nouvelle classe qui respecte le
  contrat. Le code existant ne change pas.
- **L (substitution)** : les simulateurs et le matériel réel sont interchangeables.
- **I (interfaces)** : des contrats courts et ciblés (`ConsumptionMeter` n'a que 2 méthodes).
- **D (inversion des dépendances)** : `ChargingService` reçoit ses dépendances
  dans son constructeur. Seul `container.js` connaît les classes concrètes.

### Modifications courantes

| Je veux... | Fichier |
|---|---|
| changer la formule de calcul | `backend/src/domain/chargeCalculator.js` |
| ajouter des véhicules | `backend/data/vehicles.json` (champ `aliases` facultatif : autres noms du modèle) |
| ajuster la recherche (alias, noms arabes, tolérance aux fautes) | `backend/src/domain/vehicleSearch.js` |
| recherche Internet : sites consultés / extraction des fiches | `backend/src/services/web/` et `backend/src/domain/webSpecParser.js` |
| adapter les registres des MFM | `backend/data/config.json` (`meters`) |
| changer le protocole STM32 | `backend/src/services/hardware/stm32Protocol.js` |
| changer les couleurs | `frontend/src/styles/global.css` (`:root` = sombre, `[data-theme='light']` = clair) |
| modifier un texte (fr / en / ar) | `frontend/src/i18n/translations.js` |
| ajouter une langue | `frontend/src/i18n/translations.js` (`LANGUAGES` + un bloc de textes) |

## Recherche du véhicule

1. **Catalogue local** (instantané, hors ligne) : `vehicles.json` + véhicules déjà
   trouvés sur Internet. Tolère les fautes, les alias (« vw ») et l'arabe.
2. **Bouton « Rechercher sur Internet »** (quelques secondes, connexion requise) :
   - **auto-data.net** : versions hybrides rechargeables, capacité batterie, années ;
   - **Wikipédia** : puissance du chargeur embarqué si l'article la mentionne ;
   - sinon le chargeur vient du même modèle dans `vehicles.json`, ou d'une valeur
     prudente (3,7 kW, 16 A, monophasé). Ces champs estimés s'affichent **en orange**.

Les moteurs généralistes (Google, Bing, DuckDuckGo…) bloquent les requêtes
automatiques (captcha) : on interroge donc directement des sites de fiches
techniques. Si la structure d'un site change, adapter `webSpecParser.js`.

## Tests

```bash
cd backend && npm test
```

Les tests couvrent la formule de calcul, la validation, le protocole STM32, le
décodage Modbus et un parcours complet de l'API en mode simulation.
