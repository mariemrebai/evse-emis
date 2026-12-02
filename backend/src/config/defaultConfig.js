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

  // Bus RS485 partagé par les deux centrales de mesure
  rs485: {
    path: '/dev/ttyUSB0',
    baudRate: 9600,
    parity: 'none', // 'none' | 'even' | 'odd'
    dataBits: 8,
    stopBits: 1,
    timeoutMs: 500,
  },

  // Centrales de mesure (MFM). Registres par défaut : Eastron SDM630
  // (input registers, float32 : courant phase 1/2/3 en 0x06/0x08/0x0A).
  // role "consommation" -> pris en compte dans Iconsommation
  // role "borne"        -> lu pour information, non soustrait
  meters: [
    {
      name: 'MFM installation',
      slaveId: 1,
      role: 'consommation',
      functionCode: 4, // 3 = holding registers, 4 = input registers
      currentRegisters: [0x0006, 0x0008, 0x000a],
      wordOrder: 'big', // ordre des mots du float32 : 'big' | 'little'
    },
    {
      name: 'MFM borne',
      slaveId: 2,
      role: 'borne',
      functionCode: 4,
      currentRegisters: [0x0006, 0x0008, 0x000a],
      wordOrder: 'big',
    },
  ],

  // Liaison UART vers la carte STM32
  stm32: {
    path: '/dev/ttyAMA0',
    baudRate: 115200,
    timeoutMs: 1000,
  },
};
