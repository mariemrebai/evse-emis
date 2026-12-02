/**
 * Modèles du domaine et leur validation.
 *
 * Chaque fonction `createX` vérifie les données et retourne un objet
 * propre, ou lève une ValidationError avec un message lisible par
 * l'utilisateur (affiché tel quel sur l'écran).
 */
import { randomUUID } from 'node:crypto';
import { ValidationError } from './errors.js';

/** Convertit en nombre et vérifie min <= valeur <= max. */
function toNumber(value, label, { min = -Infinity, max = Infinity, field } = {}) {
  const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
  if (value === '' || value === null || value === undefined || !Number.isFinite(n)) {
    throw new ValidationError(`${label} : valeur numérique requise.`, 'FIELD_NUMBER', { field });
  }
  if (n < min || n > max) {
    throw new ValidationError(`${label} doit être compris entre ${min} et ${max}.`, 'FIELD_RANGE', {
      field,
      min,
      max,
    });
  }
  return n;
}

function toText(value, label, field) {
  const text = String(value ?? '').trim();
  if (!text) throw new ValidationError(`${label} est obligatoire.`, 'FIELD_REQUIRED', { field });
  return text;
}

/**
 * Caractéristiques techniques d'un véhicule hybride rechargeable.
 * @returns {{brand:string, model:string, years:string, batteryKwh:number,
 *            acMaxPowerKw:number, maxCurrentA:number, phases:number}}
 */
export function createVehicleSpec(data = {}) {
  const phases = toNumber(data.phases ?? 1, 'Nombre de phases', { min: 1, max: 3, field: 'phases' });
  if (phases !== 1 && phases !== 3) {
    throw new ValidationError('Nombre de phases : 1 ou 3.', 'PHASES_INVALID');
  }
  return {
    brand: toText(data.brand, 'La marque', 'brand'),
    model: toText(data.model, 'Le modèle', 'model'),
    years: String(data.years ?? '').trim(),
    batteryKwh: toNumber(data.batteryKwh, 'Capacité batterie (kWh)', { min: 1, max: 200, field: 'batteryKwh' }),
    acMaxPowerKw: toNumber(data.acMaxPowerKw, 'Puissance de charge AC (kW)', { min: 1, max: 50, field: 'acMaxPowerKw' }),
    maxCurrentA: toNumber(data.maxCurrentA, 'Courant max véhicule (A)', { min: 6, max: 80, field: 'maxCurrentA' }),
    phases,
  };
}

/** Profil utilisateur (nom + véhicule validé par l'utilisateur). */
export function createUserProfile(data = {}, id = randomUUID()) {
  return {
    id,
    name: toText(data.name, 'Le nom du profil', 'name'),
    vehicle: createVehicleSpec(data.vehicle),
  };
}

/**
 * Demande de recharge saisie par l'utilisateur.
 * @param {unknown} currentSoc % actuel (obligatoire)
 * @param {unknown} targetSoc  % souhaité (facultatif)
 * @param {number} defaultTargetSoc valeur utilisée si targetSoc est vide
 */
export function createChargeRequest(currentSoc, targetSoc, defaultTargetSoc) {
  const current = toNumber(currentSoc, 'Le pourcentage actuel', { min: 0, max: 100, field: 'currentSoc' });
  const isEmpty = targetSoc === undefined || targetSoc === null || targetSoc === '';
  const target = isEmpty
    ? defaultTargetSoc
    : toNumber(targetSoc, 'Le pourcentage souhaité', { min: 1, max: 100, field: 'targetSoc' });

  if (target <= current) {
    throw new ValidationError(
      `Le pourcentage souhaité (${target} %) doit être supérieur au pourcentage actuel (${current} %).`,
      'TARGET_NOT_ABOVE_CURRENT',
      { target, current },
    );
  }
  return { currentSoc: current, targetSoc: target };
}
