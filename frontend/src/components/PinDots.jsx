/**
 * Affichage du code PIN en pastilles (● ● ○ ○), plus lisible qu'un champ.
 * @param {number} length   nombre de chiffres saisis
 * @param {number} [slots]  nombre minimal de pastilles affichées
 * @param {boolean} [error] secousse + couleur rouge après un code faux
 */
export function PinDots({ length, slots = 4, error = false }) {
  const count = Math.max(slots, length);
  return (
    <div className={`pin-dots ${error ? 'pin-dots--error' : ''}`} dir="ltr" aria-label={`${length}`}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className={`pin-dots__dot ${i < length ? 'is-filled' : ''}`} />
      ))}
    </div>
  );
}
