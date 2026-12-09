/**
 * Bandeau rouge affiché sur tous les écrans quand la borne est en défaut
 * (défaut signalé par la STM32, carte de contrôle muette...).
 *
 * L'utilisateur voit la cause et sait que la recharge est impossible ;
 * le détail technique est dans l'écran Diagnostic (Paramètres).
 */
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { blockingAlerts, useStationStatus } from '../hooks/useStationStatus.jsx';
import { Icon } from './Icon.jsx';

export function StationAlertBanner() {
  const { t } = usePreferences();
  const { status } = useStationStatus();
  const alerts = blockingAlerts(status);
  if (alerts.length === 0) return null;

  const [first, ...others] = alerts;
  return (
    <div className="station-alert" role="alert">
      <span className="station-alert__icon">
        <Icon name="alert" size={30} />
      </span>
      <div className="station-alert__text">
        <strong>
          {t('alerts.title')} : {t(`alerts.${first.code}`, first.params)}
          {others.length > 0 && <span className="station-alert__more"> {t('alerts.more', { count: others.length })}</span>}
        </strong>
        <span>{t('alerts.contact')}</span>
      </div>
    </div>
  );
}
