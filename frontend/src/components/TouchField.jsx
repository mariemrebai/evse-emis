/**
 * Champ de saisie tactile (sans clavier système).
 * Un appui le rend « actif » ; la saisie se fait ensuite avec
 * <NumericKeypad> ou <VirtualKeyboard>. À utiliser avec useTouchFields().
 *
 * @param {string} label
 * @param {string} value
 * @param {boolean} active      champ en cours de saisie
 * @param {() => void} onSelect appelé lors de l'appui
 * @param {string} [placeholder]
 * @param {string} [unit]       unité affichée à droite (%, kWh, A...)
 * @param {string} [hint]       petite mention à côté du libellé (ex. « Facultatif »)
 * @param {string} [icon]       icône affichée au début du champ
 * @param {boolean} [required]  ajoute un astérisque au libellé
 * @param {boolean} [masked]    affiche des points (code PIN)
 * @param {boolean} [large]     texte agrandi
 * @param {boolean} [warning]   valeur estimée à vérifier (bordure orange)
 */
import { Icon } from './Icon.jsx';

export function TouchField({
  label,
  value,
  active,
  onSelect,
  placeholder = '',
  unit,
  hint,
  icon,
  required = false,
  masked = false,
  large = false,
  warning = false,
}) {
  const shown = masked ? '•'.repeat(value.length) : value;
  const classes = [
    'touch-field',
    active && 'touch-field--active',
    large && 'touch-field--large',
    warning && 'touch-field--warning',
  ];

  return (
    <div className={classes.filter(Boolean).join(' ')}>
      {label && (
        <span className="touch-field__label">
          {label}
          {required && <span className="touch-field__required"> *</span>}
          {hint && <span className="touch-field__hint">{hint}</span>}
        </span>
      )}
      <button type="button" className="touch-field__box" onClick={onSelect}>
        {icon && <Icon name={icon} size={22} className="touch-field__icon" />}
        <span dir="auto" className={shown ? 'touch-field__value' : 'touch-field__placeholder'}>
          {shown || placeholder}
        </span>
        {active && <span className="touch-field__caret" />}
        {unit && <span className="touch-field__unit">{unit}</span>}
      </button>
    </div>
  );
}
