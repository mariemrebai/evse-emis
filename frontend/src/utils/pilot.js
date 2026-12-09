/**
 * Lecture de l'état STM32 pour l'utilisateur (module PUR).
 *
 * Suit le déroulement d'une recharge du document technique (section 7) :
 *
 *   6  câble branché          PP = CONNECTED, CP passe de A à B
 *   7  prise verrouillée      registre 10 = LOCKED
 *   8  borne prête (PWM)      CP B2, registre 4 = rapport cyclique (27 % = 16 A)
 *   9  véhicule demande       CP C2 (+6 V)
 *   10 contacteur fermé       registre 8 : commande (PB9) ET retour (PB8)
 */

/**
 * Courant annoncé à la voiture par le rapport cyclique (IEC 61851, section 5.2).
 * @param {number} duty rapport cyclique en %
 * @returns {number|null} courant en A, null si le signal n'annonce pas de courant
 *   (100 % = signal continu, 5 % = communication numérique ISO 15118)
 */
export function dutyToCurrentA(duty) {
  if (!Number.isFinite(duty) || duty < 8 || duty > 97) return null;
  if (duty < 10) return 6; // 8-10 % : 6 A (tolérance de la norme)
  if (duty <= 85) return Math.round(duty * 0.6 * 10) / 10;
  return Math.round((duty - 64) * 2.5 * 10) / 10;
}

const PWM_STATES = ['B2', 'C2', 'D2'];
const EV_REQUEST_STATES = ['C1', 'C2', 'D1', 'D2'];

/**
 * Étapes du branchement, chacune « done », « active » (la prochaine) ou « todo ».
 * @param {object} s état décodé de la STM32 (stm32.status)
 * @returns {{key: string, state: 'done'|'active'|'todo', params?: object, detailKey?: string}[]}
 */
export function plugSteps(s) {
  const plugged = s.pp.state === 'CONNECTED' || /^[BCD]/.test(s.cp.state);
  const announcedA = dutyToCurrentA(s.cp.dutyPercent);
  const steps = [
    {
      key: 'plugged',
      done: plugged,
      detailKey: plugged && s.pp.cableA ? 'cable' : null,
      params: { a: s.pp.cableA },
    },
    {
      key: 'locked',
      done: s.lock.state === 'LOCKED',
      detailKey: s.lock.state === 'ENGAGING' ? 'locking' : null,
    },
    {
      key: 'ready',
      done: PWM_STATES.includes(s.cp.state) && announcedA !== null,
      detailKey: announcedA !== null ? 'announced' : null,
      params: { a: announcedA, duty: s.cp.dutyPercent },
    },
    { key: 'vehicle', done: EV_REQUEST_STATES.includes(s.cp.state) },
    { key: 'contactor', done: s.contactor.command && s.contactor.feedback },
  ];

  // Une étape n'est « faite » que si les précédentes le sont (ordre de la séquence)
  let blocked = false;
  return steps.map(({ done, ...step }) => {
    const state = blocked ? 'todo' : done ? 'done' : 'active';
    if (state !== 'done') blocked = true;
    return { ...step, state };
  });
}

/**
 * Message de fin de recharge selon le verrou (sections 7, étape 16, et 10).
 * @returns {'unplug'|'unlocking'|'keepLocked'}
 */
export function unplugStatus(s, alerts = []) {
  if (!s) return 'unplug';
  // Contacteur soudé : la prise reste sous tension, le câble reste verrouillé
  if (alerts.some((a) => a.code === 'FAULT_CONTACTOR_WELDED')) return 'keepLocked';
  if (s.lock.state === 'UNLOCKED') return 'unplug';
  return 'unlocking';
}
