/**
 * Fonctions d'accès à l'API de la borne.
 * Les écrans n'appellent jamais fetch directement : ils passent par ici.
 * Si une route change côté backend, seul ce fichier est à modifier.
 */
import { request } from './client.js';

export const evseApi = {
  // --- Profils ---
  listProfiles: () => request('/profiles'),
  getProfile: (id) => request(`/profiles/${id}`),
  createProfile: (profile) => request('/profiles', { method: 'POST', body: profile }),
  updateProfile: (id, profile) => request(`/profiles/${id}`, { method: 'PUT', body: profile }),
  deleteProfile: (id) => request(`/profiles/${id}`, { method: 'DELETE' }),

  // --- Moteur de recherche véhicule ---
  searchVehicles: (query) => request(`/vehicles?q=${encodeURIComponent(query)}`),
  listBrands: () => request('/vehicles/brands'),
  searchVehiclesWeb: (query) => request(`/vehicles/web?q=${encodeURIComponent(query)}`),

  // --- Recharge ---
  prepareCharge: ({ profileId, currentSoc, targetSoc }) =>
    request('/charge/prepare', { method: 'POST', body: { profileId, currentSoc, targetSoc } }),
  startCharge: ({ profileId, currentSoc, targetSoc }) =>
    request('/charge/start', { method: 'POST', body: { profileId, currentSoc, targetSoc } }),
  stopCharge: () => request('/charge/stop', { method: 'POST' }),
  getSession: () => request('/session'),
  releaseSession: () => request('/session/release', { method: 'POST' }),
  getMeasurements: () => request('/measurements'),
  getStation: () => request('/station'),
  /** État lu sur le bus RS485 : STM32 (registres décodés), MFM, alertes. */
  getStationStatus: () => request('/station/status'),

  // --- Paramètres ---
  unlockSettings: (pin) => request('/settings/unlock', { method: 'POST', body: { pin } }),
  getSettings: () => request('/settings'),
  updateSettings: (pin, values) => request('/settings', { method: 'PUT', body: { pin, ...values } }),
};
