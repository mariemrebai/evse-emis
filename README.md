# Interface de la borne de recharge (EVSE)

Interface tactile (écran 10", 1280 × 800) d'une borne de recharge pour véhicules
hybrides rechargeables. Elle tourne sur un Raspberry Pi 5. Le Pi est le maître d'un
bus RS485 Modbus RTU, partagé par la carte STM32 et les 2 centrales de mesure.

```
┌──────────────┐  HTTP  ┌──────────────────────────────┐   RS485 / Modbus RTU (9600 8N1)
│  Chromium    │ ─────► │  Backend Node.js (Express)   │ ──┬──────────────┬───────────────┐
│  (kiosque)   │ ◄───── │  - API REST                  │   │              │               │
│  React       │  JSON  │  - StationMonitor (bus)      │ STM32         MFM384 borne   MFM384 installation
└──────────────┘        │  - calcul Irecharge, session │ esclave 14    esclave 5      esclave 10
                        └──────────────────────────────┘
```

- **STM32** : table `registreModbus.txt` (registres Holding 0 à 14). Le Pi écrit la
  consigne (registre 14), l'autorisation (registre 13 bit 0) et le courant mesuré
  par la MFM de la borne (registre 5). Les points que le document ne définit pas
  encore sont regroupés dans `backend/src/services/hardware/stm32Registers.js`
  (marqués HYPOTHÈSE).
- **MFM384-R-C** : input registers, float avec le mot bas d'abord (CDAB), voir
  `backend/src/services/hardware/mfm384.js`.
- **Défauts** : les défauts de la STM32 (FAULT_MASK), le verrou, le pilote CP et les
  équipements muets s'affichent dans un bandeau rouge sur tous les écrans. Le détail
  est dans **Paramètres → Diagnostic de la borne**.

### Tester sans matériel

Le simulateur `tools/modbus-sim` crée un port série virtuel. Sur ce port, la STM32 et
les deux MFM répondent exactement comme sur le vrai bus (voir son README). Avec
`"rs485": { "path": "/run/user/1000/evse-rs485" }` dans `backend/data/config.json` :

```bash
cd ~/evse_ui/tools/modbus-sim && .venv/bin/python simulator.py --auto   # terminal 1
~/evse_ui/scripts/dev.sh                                                # terminal 2
```

Pour le matériel réel, remplacer ce chemin par celui de l'adaptateur USB-RS485
(`/dev/serial/by-id/usb-Silicon_Labs_CP2103_...`).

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
cd ~/evse_ui/mobile   && npm install && npm run build   # application mobile (PWA)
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

## Livraison au client : mode borne

```bash
~/evse_ui/scripts/mode.sh borne   # puis : sudo reboot
```

À chaque allumage, sans aucune commande : le backend démarre (service
`evse-backend`), puis l'interface s'ouvre en plein écran (Chromium est relancé
s'il se ferme). Le bureau Raspberry n'est plus affiché.

**Veille** : après 5 min sans toucher, l'écran s'éteint. Un toucher le rallume.
Ce premier toucher ne fait que réveiller la borne : il n'appuie sur aucun bouton.
Durée : `SCREEN_SLEEP_MS` (frontend/src/App.jsx) et `SCREEN_OFF_S`
(scripts/labwc-autostart).

Retour au développement : `~/evse_ui/scripts/mode.sh dev`, puis `sudo reboot`.

## Application mobile : suivi de la recharge à distance

Une application web installable (PWA) dans `mobile/` permet au conducteur de
suivre sa recharge depuis son téléphone, n'importe où : % de batterie, temps
restant, heure de fin, puissance, énergie, et une notification à la fin.

```
Téléphone (4G) ──HTTPS──► Cloudflare ──tunnel──► cloudflared (Pi) ──► backend :3000
                                                   seulement /m/ et /api/mobile/
```

**Parcours** : pendant la recharge, l'écran de la borne affiche le bouton
« Suivre sur mon téléphone » → QR code → l'utilisateur le scanne et peut
« Ajouter à l'écran d'accueil ».

**Sécurité**
- chaque recharge reçoit un **jeton secret aléatoire** contenu dans le QR code.
  Sans lui, aucune donnée n'est visible. Il expire dès que la borne est libérée ;
- l'application est en **lecture seule** (`GET /api/mobile/session`) : elle ne
  peut ni démarrer ni arrêter la borne ;
- le tunnel ne laisse passer que `/m/` et `/api/mobile/`. Par sécurité, le backend
  refuse aussi toute autre route aux requêtes venues d'un proxy
  (`publicAccessGuard` dans `backend/src/api/routes/mobileRoutes.js`).
  Le Pi n'ouvre aucun port sur la box.

**Mise en place du tunnel** (une fois, il faut un nom de domaine géré par Cloudflare) :

```bash
# cloudflared : paquet .deb arm64 depuis github.com/cloudflare/cloudflared/releases
cloudflared tunnel login
cloudflared tunnel create evse                       # donne le <TUNNEL_ID>
cloudflared tunnel route dns evse borne.mondomaine.tn
cp scripts/cloudflared-config.example.yml ~/.cloudflared/config.yml   # puis l'adapter
sudo cloudflared service install                     # démarrage automatique
```

Puis dans `backend/data/config.json` : `"mobile": { "publicUrl": "https://borne.mondomaine.tn" }`
et redémarrer le backend. Tant que `publicUrl` est vide, le bouton QR n'apparaît pas.

**Développement** : `scripts/dev.sh` lance aussi l'application sur
`http://localhost:5174/m/`. Pour tester sans tunnel, mettre
`"publicUrl": "http://localhost:3000"` (production) ou `"http://localhost:5174"` (dev).

**Limite de la version web** : la notification de fin s'affiche si la page est
ouverte ou en arrière-plan récent. L'application Android (ci-dessous) n'a pas
cette limite.

### Application Android (APK)

Le même code (`mobile/`) est empaqueté en application Android avec **Capacitor 7**
(`mobile/android/`). En plus de la version web :
- **scanner de QR code intégré** (Google Code Scanner) ou « coller le lien » ;
- **notification programmée à l'heure de fin estimée**, affichée par Android
  même application fermée / téléphone verrouillé, puis notification immédiate
  dès que la fin réelle est constatée.

**Aucune adresse n'est écrite dans l'APK** : le QR code contient l'adresse de la
borne et le jeton. Changer de tunnel (Cloudflare, ngrok...) ne demande donc pas
de recompiler l'application.

**Compilation** : le Pi ne peut pas compiler pour Android. C'est GitHub Actions
qui s'en charge (`.github/workflows/android.yml`) à chaque push sur `main` qui
modifie `mobile/`. L'APK est dans l'onglet **Actions** du dépôt, dernière
exécution, rubrique **Artifacts** (`ma-recharge-apk`).

**Signature** (une seule fois) : la clé a été créée dans `~/evse-signing/`
(**hors du dépôt, à sauvegarder** : sans elle, impossible de publier une mise à
jour installable par-dessus l'ancienne). Sur GitHub : *Settings > Secrets and
variables > Actions > New repository secret* :

| Secret | Valeur |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | contenu de `~/evse-signing/ma-recharge.p12.base64` |
| `ANDROID_KEYSTORE_PASSWORD` | contenu de `~/evse-signing/password.txt` |

Sans ces secrets, le workflow produit un APK de test (« debug »).

**Distribution** : déposer l'APK sur la borne dans `mobile/release/ma-recharge.apk`.
Le backend le sert sur `/m/ma-recharge.apk` ; la version web affiche alors
« Télécharger » aux visiteurs Android. À l'installation, Android demande
d'autoriser les « sources inconnues » (normal hors Play Store).

Après une modification de `mobile/src` : `cd mobile && npm run android:sync`
(met à jour `mobile/android`), puis push : GitHub recompile l'APK.

## Configuration : `backend/data/config.json`

Créé automatiquement au premier démarrage, à partir de
`backend/src/config/defaultConfig.js`.

| Clé | Rôle |
|---|---|
| `mode` | `"simulation"` (aucun matériel requis) ou `"hardware"` |
| `grid.imaxA`, `grid.safetyMarginA` | Imax STEG et marge (modifiables dans l'écran Paramètres) |
| `grid.voltageV`, `grid.phases` | 230 V, monophasé (1) ou triphasé (3) |
| `charger.*` | Courant min/max de la borne, rendement, % visé par défaut |
| `rs485.*` | Port série du bus RS485 (adaptateur USB-RS485 ou lien du simulateur), 9600 bauds 8N1 |
| `meters[]` | Les 2 MFM384 : nom, adresse Modbus (`slaveId`), rôle `consommation` ou `borne` |
| `stm32.slaveId` | Adresse Modbus de la STM32 (14) |
| `monitor.*` | Cadence d'interrogation du bus, nombre d'échecs avant « hors ligne » |
| `settingsPin` | Code d'accès aux paramètres |
| `mobile.publicUrl` | Adresse publique de l'application mobile (tunnel). Vide : pas de QR code |

**MFM** : seules les MFM de rôle `"consommation"` comptent dans Iconsommation, et on
retient la phase la plus chargée. Le courant de la MFM `"borne"` sert au suivi de la
session et il est recopié dans le registre 5 de la STM32.

## Dialogue Raspberry ↔ STM32 (Modbus RTU, esclave 14)

| Action | Registres |
|---|---|
| Lecture de l'état (toutes les 500 ms) | 0 à 14 en une seule requête |
| Courant mesuré par la MFM borne (chaque seconde) | écriture du registre 5 (mA) |
| Démarrer une recharge | registre 14 = consigne (mA), puis registre 13 bit 0 = 1 |
| Arrêter | registre 13 bit 0 = 0 (les autres bits sont conservés) |

Le code est dans `backend/src/services/hardware/stm32ModbusCharger.js` et
`stm32Registers.js`. Si la STM32 ne répond pas ou signale un défaut, la recharge
est refusée (`CHARGER_OFFLINE`, `STATION_FAULT`). Un défaut pendant la charge termine
la session avec le motif « défaut ».

## Organisation du code

```
backend/src/
  domain/            logique métier PURE (sans E/S) : facile à tester
    chargeCalculator.js   formule Irecharge + estimation de durée
    models.js             validation véhicule / profil / demande de recharge
    errors.js             erreurs métier -> codes HTTP
    stationAlerts.js      défauts STM32 / verrou / pilote -> alertes affichées
  services/
    contracts.js          interfaces : ProfileRepository, VehicleCatalog,
                          ConsumptionMeter, ChargerController
    chargingService.js    cas d'usage : lire MFM -> calculer -> envoyer STM32
    settingsService.js    Imax / marge protégés par PIN
    stationMonitor.js     interroge le bus RS485 en continu (STM32 + MFM), alertes
    hardware/             bus Modbus RTU, table STM32, MFM384, simulation interne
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

mobile/              application mobile : version web (PWA, servie sur /m/) + Android
  public/            manifest, service worker (sw.js), icônes
  android/           projet Android (Capacitor) : icônes, manifeste, signature
  src/platform.js    ce qui diffère entre web et Android (scanner)
  src/usePwa.js      notifications (web / Android) et installation
  src/App.jsx        écrans (accueil, suivi, récapitulatif)
  src/i18n.js        textes fr / en / ar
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
décodage Modbus, un parcours complet de l'API en mode simulation, et la
sécurité de l'accès mobile (jeton, filtrage des requêtes venues du tunnel).
