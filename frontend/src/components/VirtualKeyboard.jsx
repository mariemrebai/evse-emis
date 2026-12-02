/**
 * Clavier virtuel pour la saisie de texte (nom, recherche véhicule).
 *
 * Disposition selon la langue : AZERTY (fr), QWERTY (en), arabe (ar).
 * La touche « ع / ABC » passe du clavier latin au clavier arabe.
 *
 * @param {(key: string) => void} onKey reçoit un caractère ou BACKSPACE
 */
import { useEffect, useState } from 'react';
import { KEY_BACKSPACE } from '../hooks/useTouchFields.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Icon } from './Icon.jsx';

const KEY_SHIFT = 'SHIFT';
const KEY_LAYOUT = 'LAYOUT';
const ACTION_KEYS = new Set([KEY_SHIFT, KEY_BACKSPACE, KEY_LAYOUT]);

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

const LAYOUTS = {
  azerty: {
    dir: 'ltr',
    rows: [
      ['a', 'z', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
      ['q', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'm'],
      [KEY_SHIFT, 'w', 'x', 'c', 'v', 'b', 'n', '-', '.', KEY_BACKSPACE],
    ],
  },
  qwerty: {
    dir: 'ltr',
    rows: [
      ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
      ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '-'],
      [KEY_SHIFT, 'z', 'x', 'c', 'v', 'b', 'n', 'm', '.', KEY_BACKSPACE],
    ],
  },
  arabic: {
    dir: 'rtl',
    rows: [
      ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج'],
      ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
      ['ذ', 'ء', 'ؤ', 'ر', 'ى', 'ة', 'و', 'ز', 'ظ', 'د', KEY_BACKSPACE],
    ],
  },
};

/** Clavier proposé par défaut pour chaque langue de l'interface. */
const LAYOUT_FOR_LANG = { fr: 'azerty', en: 'qwerty', ar: 'arabic' };
/** Clavier latin à utiliser quand on quitte le clavier arabe. */
const LATIN_FOR_LANG = { fr: 'azerty', en: 'qwerty', ar: 'azerty' };

export function VirtualKeyboard({ onKey }) {
  const { lang, t } = usePreferences();
  const [layoutName, setLayoutName] = useState(LAYOUT_FOR_LANG[lang]);
  const [upperCase, setUpperCase] = useState(true); // majuscule pour la 1re lettre

  // Changement de langue -> clavier correspondant
  useEffect(() => setLayoutName(LAYOUT_FOR_LANG[lang]), [lang]);

  const layout = LAYOUTS[layoutName];
  const isLatin = layoutName !== 'arabic';

  const handle = (key) => {
    if (key === KEY_SHIFT) {
      setUpperCase((u) => !u);
    } else if (key === KEY_LAYOUT) {
      setLayoutName(isLatin ? 'arabic' : LATIN_FOR_LANG[lang]);
    } else if (isLatin && upperCase && key !== KEY_BACKSPACE) {
      onKey(key.toUpperCase());
      setUpperCase(false); // comme sur un téléphone : une seule majuscule
    } else {
      onKey(key);
    }
  };

  const label = (key) => {
    if (key === KEY_SHIFT) return <Icon name="shift" size={24} />;
    if (key === KEY_BACKSPACE) return <Icon name="backspace" size={26} />;
    if (key === KEY_LAYOUT) return isLatin ? 'ع' : 'ABC';
    if (key === ' ') return t('keyboard.space');
    return isLatin && upperCase ? key.toUpperCase() : key;
  };

  const renderKey = (key, extraClass = '') => (
    <button
      key={key}
      type="button"
      className={[
        'vkb__key',
        ACTION_KEYS.has(key) && 'vkb__key--action',
        key === KEY_SHIFT && upperCase && 'vkb__key--on',
        extraClass,
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={(e) => {
        e.preventDefault();
        handle(key);
      }}
    >
      {label(key)}
    </button>
  );

  return (
    <div className="vkb">
      <div className="vkb__row" dir="ltr">
        {DIGITS.map((key) => renderKey(key))}
      </div>
      {layout.rows.map((row, i) => (
        <div key={`${layoutName}-${i}`} className="vkb__row" dir={layout.dir}>
          {row.map((key) => renderKey(key))}
        </div>
      ))}
      <div className="vkb__row">
        {renderKey(KEY_LAYOUT, 'vkb__key--layout')}
        {renderKey(' ', 'vkb__key--space')}
      </div>
    </div>
  );
}
