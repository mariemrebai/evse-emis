/** Avertissement avant le retour automatique à l'accueil (borne publique). */
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Icon } from './Icon.jsx';

export function IdleWarning({ seconds }) {
  const { t } = usePreferences();
  return (
    <div className="idle-warning" role="status">
      <span className="idle-warning__count">{seconds}</span>
      <span className="idle-warning__text">
        <strong>{t('idle.title', { seconds })}</strong>
        <span>{t('idle.hint')}</span>
      </span>
      <Icon name="home" size={26} />
    </div>
  );
}
