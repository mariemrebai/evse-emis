/**
 * Pavé numérique tactile.
 * @param {(key: string) => void} onKey reçoit '0'..'9', '.', BACKSPACE ou CLEAR
 * @param {boolean} [allowDecimal] affiche la touche '.'
 * @param {boolean} [compact] 2 lignes de 6 touches (sous un formulaire)
 *
 * Le pavé reste en disposition gauche → droite, même en arabe
 * (comme sur un téléphone ou un distributeur de billets).
 */
import { KEY_BACKSPACE, KEY_CLEAR } from '../hooks/useTouchFields.js';
import { Icon } from './Icon.jsx';

export function NumericKeypad({ onKey, allowDecimal = true, compact = false }) {
  const extra = allowDecimal ? '.' : KEY_CLEAR;
  const keys = compact
    ? ['1', '2', '3', '4', '5', '6', '7', '8', '9', extra, '0', KEY_BACKSPACE]
    : ['7', '8', '9', '4', '5', '6', '1', '2', '3', extra, '0', KEY_BACKSPACE];

  const label = (key) => {
    if (key === KEY_BACKSPACE) return <Icon name="backspace" size={compact ? 26 : 32} />;
    if (key === KEY_CLEAR) return 'C';
    return key;
  };

  return (
    <div className={`keypad ${compact ? 'keypad--compact' : ''}`} dir="ltr">
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          className={`keypad__key ${key.length > 1 ? 'keypad__key--action' : ''}`}
          // onPointerDown réagit dès le contact : plus réactif sur écran tactile
          onPointerDown={(e) => {
            e.preventDefault();
            onKey(key);
          }}
        >
          {label(key)}
        </button>
      ))}
    </div>
  );
}
