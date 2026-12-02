/**
 * Transforme toute erreur en réponse JSON { error: "message", code, params }.
 * `code` + `params` servent à l'interface pour traduire le message.
 * Les erreurs métier (AppError) portent leur propre code HTTP ;
 * les autres sont des bugs -> 500 avec un message générique.
 */
import { AppError } from '../domain/errors.js';

export function errorHandler(logger = console) {
  // Express reconnaît un gestionnaire d'erreurs à ses 4 paramètres.
  // eslint-disable-next-line no-unused-vars
  return (err, _req, res, _next) => {
    if (err instanceof AppError) {
      if (err.httpStatus >= 500) logger.error(err.message);
      return res.status(err.httpStatus).json({ error: err.message, code: err.code, params: err.params });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Requête JSON invalide.', code: 'INVALID_JSON' });
    }
    logger.error(err);
    return res.status(500).json({ error: 'Erreur interne du serveur.', code: 'INTERNAL' });
  };
}
