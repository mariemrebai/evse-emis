/**
 * Erreurs métier. Chaque type porte le code HTTP renvoyé par l'API,
 * ce qui évite des `if/else` sur les messages dans les routes.
 *
 * `code` + `params` permettent à l'interface d'afficher le message dans la
 * langue choisie (fr / en / ar) ; `message` reste le texte français par défaut.
 */
export class AppError extends Error {
  constructor(message, httpStatus = 500, code = 'INTERNAL', params = {}) {
    super(message);
    this.name = this.constructor.name;
    this.httpStatus = httpStatus;
    this.code = code;
    this.params = params;
  }
}

/** Donnée saisie invalide (400). */
export class ValidationError extends AppError {
  constructor(message, code = 'VALIDATION', params = {}) {
    super(message, 400, code, params);
  }
}

/** Ressource introuvable (404). */
export class NotFoundError extends AppError {
  constructor(message, code = 'NOT_FOUND', params = {}) {
    super(message, 404, code, params);
  }
}

/** Code d'accès incorrect (403). */
export class ForbiddenError extends AppError {
  constructor(message = 'Code incorrect.') {
    super(message, 403, 'PIN_INVALID');
  }
}

/** Échec de communication avec un équipement : MFM ou STM32 (503). */
export class HardwareError extends AppError {
  constructor(message, code = 'HARDWARE', params = {}) {
    super(message, 503, code, params);
  }
}

/** Service Internet injoignable ou en erreur (recherche véhicule en ligne) (503). */
export class ExternalServiceError extends AppError {
  constructor(message) {
    super(message, 503, 'WEB_UNAVAILABLE');
  }
}

/** Action impossible dans l'état actuel (ex. borne déjà occupée) (409). */
export class ConflictError extends AppError {
  constructor(message, code = 'CONFLICT', params = {}) {
    super(message, 409, code, params);
  }
}
