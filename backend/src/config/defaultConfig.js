/**
 * Configuration par défaut de la borne.
 *
 * Au premier démarrage, ce contenu est copié dans data/config.json.
 * C'est ce fichier JSON qu'il faut modifier ensuite (port série, adresses
 * Modbus, mode simulation/matériel...). Les clés absentes du fichier
 * reprennent automatiquement ces valeurs par défaut.
 */
export const DEFAULT_CONFIG = {
  // "simulation" : aucun matériel requis (développement sur PC)
  // "hardware"   : lecture réelle des MFM et envoi du courant à la STM32
  mode: 'simulation',

  server: {
    port: 3000,
  },

  // Mode simulation uniquement : accélère le temps de la recharge simulée
  // (20 = une recharge de 2 h dure 6 min) pour tester l'écran de suivi.
  simulation: {
    timeFactor: 20,
  },

  // Application mobile (PWA) de suivi de la recharge, accessible depuis Internet
  // via un tunnel (Cloudflare Tunnel). publicUrl = adresse publique du tunnel,
  // ex. "https://borne.mondomaine.tn". Vide : pas de QR code sur la borne.
  mobile: {
    publicUrl: '',
  },

  // Code demandé pour accéder à l'écran Paramètres
  settingsPin: '1234',

  // Réseau STEG (Imax et marge modifiables depuis l'écran Paramètres)
  grid: {
    imaxA: 32, // Courant max souscrit / calibre du disjoncteur STEG (A)
    safetyMarginA: 1, // Marge retirée du courant disponible (A)
    voltageV: 230, // Tension simple (V)
    phases: 1, // 1 = monophasé, 3 = triphasé
  },

  // Limites de la borne (IEC 61851 : 6 A minimum)
  charger: {
    minCurrentA: 6,
    maxCurrentA: 32,
    efficiency: 0.9, // Rendement chargeur embarqué + câble
    defaultTargetSoc: 100, // % visé si l'utilisateur ne le précise pas
  },

  // Bus RS485 Modbus RTU partagé par la STM32 et les deux MFM (Pi = maître).
  // path : adaptateur USB-RS485. Pour tester sans matériel, mettre le lien du
  // simulateur (tools/modbus-sim) : "/run/user/1000/evse-rs485".
  rs485: {
    path: '/dev/serial/by-id/usb-Silicon_Labs_CP2103_USB_to_UART_Bridge_Controller_0001-if00-port0',
    baudRate: 9600,
    parity: 'none', // 'none' | 'even' | 'odd'
    dataBits: 8,
    stopBits: 1,
    // Chaque esclave est traité jusqu'au bout (question + réponse complète)
    // avant de passer au suivant :
    timeoutMs: 5000, // attente max de la réponse d'un esclave (ms), sauf réglage propre
    interFrameDelayMs: 50, // silence entre deux échanges (ms) : l'esclave suivant est prêt
    openDelayMs: 200, // pause après l'ouverture du port, avant la 1re trame (ms)
  },

  // Centrales de mesure Selec MFM384-R-C (table Modbus fixe, voir mfm384.js).
  // role "consommation" -> compté dans Iconsommation (calcul de Irecharge)
  // role "borne"        -> courant de la borne, recopié dans le registre 5 de la STM32
  // timeoutMs (facultatif) : délai d'attente propre à cet esclave, ex.
  //   { name: 'MFM borne', slaveId: 5, role: 'borne', timeoutMs: 2000 }
  meters: [
    { name: 'MFM installation', slaveId: 10, role: 'consommation' },
    { name: 'MFM borne', slaveId: 5, role: 'borne' },
  ],

  // Carte STM32 : table registreModbus.txt (registres Holding 0 à 14)
  // timeoutMs (facultatif) : délai d'attente propre à la STM32
  stm32: {
    slaveId: 14,
  },

  // Cadence d'interrogation du bus
  monitor: {
    stm32PollMs: 500,
    meterPollMs: 1000,
    offlineAfterFailures: 3, // échecs consécutifs avant de déclarer un équipement hors ligne
  },
};
