/**
 * Bouton tactile.
 * @param {'primary'|'secondary'|'danger'|'ghost'} variant style du bouton
 * @param {boolean} large bouton plus haut (actions principales)
 * @param {string} [icon] nom d'une icône (voir Icon.jsx) affichée avant le texte
 */
import { Icon } from './Icon.jsx';

export function Button({ variant = 'primary', large = false, icon, className = '', children, ...props }) {
  const classes = ['btn', `btn--${variant}`, large && 'btn--large', className].filter(Boolean);
  return (
    <button type="button" className={classes.join(' ')} {...props}>
      {icon && <Icon name={icon} size={large ? 28 : 22} />}
      {children}
    </button>
  );
}
