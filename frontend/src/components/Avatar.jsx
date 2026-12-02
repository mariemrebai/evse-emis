/** Pastille ronde avec l'initiale du profil (couleur stable par nom). */
import { avatarHue, initial } from '../utils/format.js';

export function Avatar({ name, size = 'md' }) {
  return (
    <span className={`avatar avatar--${size}`} style={{ '--hue': avatarHue(name) }}>
      {initial(name)}
    </span>
  );
}
