/**
 * Jauge de batterie : niveau actuel (plein) et niveau visé (hachuré).
 * Se met à jour pendant la saisie pour que l'utilisateur voie ce qu'il demande.
 *
 * @param {number|null} current % actuel (null tant que rien n'est saisi)
 * @param {number} target       % visé
 * @param {number} [batteryKwh] capacité, pour afficher l'énergie à ajouter
 */
import { usePreferences } from '../i18n/PreferencesContext.jsx';

const clamp = (x) => Math.min(100, Math.max(0, x));

export function BatteryGauge({ current, target, batteryKwh }) {
  const { t, formatNumber } = usePreferences();
  const hasCurrent = current !== null && Number.isFinite(current);
  const c = hasCurrent ? clamp(current) : 0;
  const goal = clamp(target);
  const level = c < 20 ? 'low' : c < 50 ? 'mid' : 'high';
  const showGain = hasCurrent && batteryKwh && goal > c;

  return (
    <div className="gauge">
      <div className="gauge__head">
        <span className="gauge__title">{t('charge.battery')}</span>
        <span className="gauge__values" dir="ltr">
          <strong>{hasCurrent ? `${c} %` : '– %'}</strong>
          <span className="gauge__arrow">→</span>
          <strong className="gauge__goal">{goal} %</strong>
        </span>
      </div>
      <div className="gauge__bar">
        <div className="gauge__track">
          <div className={`gauge__fill gauge__fill--${level}`} style={{ width: `${c}%` }} />
          {hasCurrent && goal > c && (
            <div className="gauge__target" style={{ insetInlineStart: `${c}%`, width: `${goal - c}%` }} />
          )}
        </div>
        <span className="gauge__cap" />
      </div>
      <div className="gauge__foot">
        {showGain
          ? t('charge.toAdd', { kwh: formatNumber((batteryKwh * (goal - c)) / 100) })
          : !hasCurrent && t('charge.enterCurrent')}
      </div>
    </div>
  );
}
