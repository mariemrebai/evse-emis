/**
 * Sélecteurs de langue (FR / EN / عربي) et de thème (clair / sombre),
 * affichés en haut à droite de chaque écran.
 */
import { LANGUAGES } from '../i18n/translations.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Icon } from './Icon.jsx';

export function PreferenceControls() {
  const { lang, setLang, theme, setTheme, t } = usePreferences();

  return (
    <div className="prefs">
      <div className="segmented" role="group" aria-label={t('prefs.language')}>
        {Object.entries(LANGUAGES).map(([code, { label }]) => (
          <button
            key={code}
            type="button"
            lang={code}
            className={`segmented__btn ${code === lang ? 'is-active' : ''}`}
            aria-pressed={code === lang}
            onClick={() => setLang(code)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="segmented" role="group" aria-label={t('prefs.theme')}>
        {[
          ['light', 'sun'],
          ['dark', 'moon'],
        ].map(([value, icon]) => (
          <button
            key={value}
            type="button"
            className={`segmented__btn segmented__btn--icon ${theme === value ? 'is-active' : ''}`}
            aria-pressed={theme === value}
            aria-label={t(`prefs.${value}`)}
            onClick={() => setTheme(value)}
          >
            <Icon name={icon} size={22} />
          </button>
        ))}
      </div>
    </div>
  );
}
