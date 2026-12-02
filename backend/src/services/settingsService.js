/**
 * Gestion des réglages modifiables depuis l'écran Paramètres
 * (Imax STEG et marge de sécurité), protégés par un code PIN.
 */
import { timingSafeEqual } from 'node:crypto';
import { ForbiddenError, ValidationError } from '../domain/errors.js';

export class SettingsService {
  /**
   * @param {object} config           configuration chargée (modifiée en place)
   * @param {import('../config/configRepository.js').ConfigRepository} configRepository
   */
  constructor(config, configRepository) {
    this.config = config;
    this.configRepository = configRepository;
  }

  /** Vérifie le code PIN (comparaison à temps constant). */
  checkPin(pin) {
    const expected = Buffer.from(String(this.config.settingsPin));
    const given = Buffer.from(String(pin ?? ''));
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      throw new ForbiddenError();
    }
  }

  /** Réglages visibles par l'écran Paramètres. */
  getGridSettings() {
    const { imaxA, safetyMarginA, voltageV, phases } = this.config.grid;
    return { imaxA, safetyMarginA, voltageV, phases, mode: this.config.mode };
  }

  /** Met à jour Imax / marge puis sauvegarde le fichier de configuration. */
  async updateGridSettings(pin, { imaxA, safetyMarginA }) {
    this.checkPin(pin);

    const imax = Number(imaxA);
    const margin = Number(safetyMarginA);
    if (!Number.isFinite(imax) || imax < 6 || imax > 500) {
      throw new ValidationError('Imax doit être compris entre 6 et 500 A.', 'IMAX_RANGE', { min: 6, max: 500 });
    }
    if (!Number.isFinite(margin) || margin < 0 || margin >= imax) {
      throw new ValidationError('La marge doit être positive et inférieure à Imax.', 'MARGIN_INVALID');
    }

    // Modification EN PLACE : le ChargeCalculator garde une référence
    // sur config.grid et voit donc immédiatement les nouvelles valeurs.
    this.config.grid.imaxA = imax;
    this.config.grid.safetyMarginA = margin;
    await this.configRepository.save(this.config);
    return this.getGridSettings();
  }
}
