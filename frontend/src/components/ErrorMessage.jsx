/**
 * Message d'erreur (rien si pas d'erreur), traduit dans la langue choisie.
 * @param {object|string|null} error erreur de l'API, { key } ou texte
 */
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Icon } from './Icon.jsx';

export function ErrorMessage({ error }) {
  const { translateError } = usePreferences();
  if (!error) return null;
  return (
    <p className="error-message" role="alert">
      <Icon name="alert" size={22} />
      <span>{translateError(error)}</span>
    </p>
  );
}
