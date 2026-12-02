/**
 * Protocole texte entre le Raspberry Pi et la STM32 (UART).
 *
 * Format inspiré de NMEA, simple à parser en C sur la STM32 :
 *
 *     $<CMD>[,<arg1>,<arg2>...]*<CS>\r\n
 *
 *   CS = XOR de tous les octets entre '$' et '*', en hexadécimal (2 car.)
 *
 * Commandes envoyées par le Raspberry :
 *     $SETI,16.0*XX   -> courant de recharge autorisé = 16.0 A
 *     $STOP*XX        -> arrêt de la recharge
 *
 * Réponses attendues de la STM32 :
 *     $ACK,SETI*XX    -> commande acceptée
 *     $NACK,SETI,<raison>*XX -> commande refusée
 *
 * Pour changer de protocole (binaire, Modbus...), il suffit de remplacer
 * ce module : Stm32Charger n'utilise que buildFrame / parseFrame.
 */

export function checksum(payload) {
  let cs = 0;
  for (const char of Buffer.from(payload, 'ascii')) cs ^= char;
  return cs.toString(16).toUpperCase().padStart(2, '0');
}

/** Construit une trame : buildFrame('SETI', ['16.0']) -> '$SETI,16.0*XX\r\n' */
export function buildFrame(command, args = []) {
  const payload = [command, ...args].join(',');
  return `$${payload}*${checksum(payload)}\r\n`;
}

/**
 * Analyse une ligne reçue.
 * @returns {{command:string, args:string[]} | null} null si trame invalide
 */
export function parseFrame(line) {
  const match = /^\$([^*]+)\*([0-9A-Fa-f]{2})$/.exec(line.trim());
  if (!match || checksum(match[1]) !== match[2].toUpperCase()) return null;
  const [command, ...args] = match[1].split(',');
  return { command, args };
}
