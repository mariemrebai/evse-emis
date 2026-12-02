/**
 * Barre du haut, commune à tous les écrans.
 *
 * @param {string} [title]        titre centré
 * @param {() => void} [onBack]   affiche un bouton « Retour »
 * @param {number} [step]         étape du parcours (0 profil, 1 batterie, 2 recharge) :
 *                                affiche l'indicateur d'étapes à la place du titre
 * @param {React.ReactNode} [start] contenu à gauche (si pas de bouton retour)
 * @param {React.ReactNode} [end]   contenu supplémentaire à droite
 */
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Icon } from './Icon.jsx';
import { PreferenceControls } from './PreferenceControls.jsx';

const STEPS = ['profile', 'battery', 'charge'];

function Stepper({ current }) {
  const { t } = usePreferences();
  return (
    <ol className="stepper">
      {STEPS.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'active' : 'todo';
        return (
          <li key={step} className={`stepper__item stepper__item--${state}`}>
            <span className="stepper__dot">{state === 'done' ? <Icon name="check" size={16} strokeWidth={3} /> : index + 1}</span>
            <span className="stepper__label">{t(`steps.${step}`)}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function Header({ title, onBack, step, start, end }) {
  const { t } = usePreferences();

  return (
    <header className="header">
      <div className="header__start">
        {onBack ? (
          <button type="button" className="back-btn" onClick={onBack}>
            <Icon name="back" size={26} />
            <span>{t('common.back')}</span>
          </button>
        ) : (
          start
        )}
      </div>

      <div className="header__center">
        {step !== undefined ? <Stepper current={step} /> : <h1 className="header__title">{title}</h1>}
      </div>

      <div className="header__end">
        {end}
        <PreferenceControls />
      </div>
    </header>
  );
}
