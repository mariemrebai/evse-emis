/**
 * Fenêtre de confirmation tactile (remplace window.confirm, illisible
 * et non stylable sur une borne).
 */
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Button } from './Button.jsx';
import { Icon } from './Icon.jsx';

export function ConfirmDialog({ message, confirmLabel, icon = 'trash', onConfirm, onCancel }) {
  const { t } = usePreferences();
  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true">
      <div className="dialog">
        <span className="dialog__icon">
          <Icon name={icon} size={34} />
        </span>
        <p className="dialog__message">{message}</p>
        <div className="dialog__actions">
          <Button variant="secondary" large onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" large onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
