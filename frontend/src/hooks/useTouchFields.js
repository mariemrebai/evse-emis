/**
 * Gestion d'un groupe de champs saisis avec le clavier tactile intégré.
 *
 * Sur la borne il n'y a pas de clavier physique : les champs ne sont pas
 * des <input> natifs (qui feraient apparaître le clavier du système), mais
 * des zones cliquables. Le champ « actif » reçoit les touches pressées sur
 * le clavier virtuel ou le pavé numérique.
 *
 * @param {Record<string, string>} initialValues valeurs initiales
 * @param {Record<string, {numeric?: boolean, maxLength?: number}>} rules
 *
 * Exemple :
 *   const form = useTouchFields({ soc: '' }, { soc: { numeric: true, maxLength: 3 } });
 *   <TouchField {...form.bind('soc')} />
 *   <NumericKeypad onKey={form.press} />
 */
import { useCallback, useState } from 'react';

export const KEY_BACKSPACE = 'BACKSPACE';
export const KEY_CLEAR = 'CLEAR';

/** Applique une touche à une valeur en respectant les règles du champ. */
function applyKey(value, key, rule = {}) {
  if (key === KEY_BACKSPACE) return value.slice(0, -1);
  if (key === KEY_CLEAR) return '';
  if (rule.maxLength && value.length >= rule.maxLength) return value;
  if (rule.numeric) {
    if (!/^[0-9.]$/.test(key)) return value;
    if (key === '.' && value.includes('.')) return value; // un seul séparateur
  }
  return value + key;
}

export function useTouchFields(initialValues, rules = {}) {
  const [values, setValues] = useState(initialValues);
  const [active, setActive] = useState(Object.keys(initialValues)[0]);

  /** Touche pressée sur un clavier virtuel -> modifie le champ actif. */
  const press = useCallback(
    (key) => {
      setValues((prev) => ({ ...prev, [active]: applyKey(prev[active] ?? '', key, rules[active]) }));
    },
    [active, rules],
  );

  const setValue = useCallback((name, value) => {
    setValues((prev) => ({ ...prev, [name]: String(value ?? '') }));
  }, []);

  /** Propriétés à passer à <TouchField>. */
  const bind = (name) => ({
    value: values[name] ?? '',
    active: active === name,
    onSelect: () => setActive(name),
  });

  return {
    values,
    setValues,
    setValue,
    active,
    setActive,
    press,
    bind,
    isNumeric: (name) => Boolean(rules[name]?.numeric),
  };
}
