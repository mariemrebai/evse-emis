/**
 * Contrats (interfaces) des services.
 *
 * JavaScript n'a pas d'interfaces : on utilise des classes de base dont
 * les méthodes lèvent une erreur si elles ne sont pas redéfinies.
 *
 * Principe d'inversion des dépendances (SOLID) : la logique métier et
 * l'API dépendent de ces contrats, jamais des implémentations concrètes.
 * Exemple : passer de la simulation au matériel réel ne modifie que
 * container.js.
 */

const notImplemented = (name) => {
  throw new Error(`${name} doit être implémentée par la sous-classe.`);
};

/** Stockage des profils utilisateurs. */
export class ProfileRepository {
  /** @returns {Promise<object[]>} */
  async list() { notImplemented('list'); }
  /** @returns {Promise<object|null>} */
  async get(_id) { notImplemented('get'); }
  /** Crée ou met à jour un profil (identifié par son id). */
  async save(_profile) { notImplemented('save'); }
  /** @returns {Promise<boolean>} true si le profil existait */
  async delete(_id) { notImplemented('delete'); }
}

/** Moteur de recherche des caractéristiques véhicule. */
export class VehicleCatalog {
  /** @returns {Promise<object[]>} liste de VehicleSpec */
  async search(_query, _limit) { notImplemented('search'); }
  /** @returns {Promise<{brand:string, count:number}[]>} marques disponibles */
  async brands() { notImplemented('brands'); }
}

/** Recherche de véhicules sur Internet. */
export class VehicleWebFinder {
  /** @returns {Promise<object[]>} VehicleSpec + sources + champs estimés */
  async find(_query) { notImplemented('find'); }
}

/** Lecture des centrales de mesure. */
export class ConsumptionMeter {
  /** Iconsommation en A (somme des MFM de rôle "consommation"). Lève HardwareError. */
  async readConsumptionA() { notImplemented('readConsumptionA'); }
  /** Lecture détaillée de toutes les MFM : [{name, role, currentA}] (diagnostic). */
  async readAll() { notImplemented('readAll'); }
}

/** Pilotage de la borne (carte STM32). */
export class ChargerController {
  /** Envoie le courant de recharge autorisé (A). Lève HardwareError. */
  async setChargeCurrent(_currentA) { notImplemented('setChargeCurrent'); }
  /** Demande l'arrêt de la recharge. */
  async stopCharge() { notImplemented('stopCharge'); }
}
