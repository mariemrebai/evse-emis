/**
 * QR code « Suivre sur mon téléphone ».
 * Le lien contient le jeton secret de la session : seul le téléphone qui
 * le scanne peut suivre cette recharge (voir backend mobileRoutes.js).
 */
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Button } from './Button.jsx';
import { Icon } from './Icon.jsx';

export function MobileQrDialog({ url, onClose }) {
  const { t } = usePreferences();
  const [svg, setSvg] = useState('');

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })
      .then((markup) => !cancelled && setSvg(markup))
      .catch(() => !cancelled && setSvg(''));
    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="dialog qr-dialog" onClick={(e) => e.stopPropagation()}>
        <span className="dialog__icon qr-dialog__icon">
          <Icon name="phone" size={34} />
        </span>
        <p className="dialog__message">{t('session.qrTitle')}</p>
        {/* SVG généré localement par la bibliothèque qrcode (aucun contenu externe) */}
        <div className="qr-dialog__code" dangerouslySetInnerHTML={{ __html: svg }} />
        <p className="muted qr-dialog__text">{t('session.qrText')}</p>
        <div className="dialog__actions">
          <Button variant="secondary" large onClick={onClose}>
            {t('session.qrClose')}
          </Button>
        </div>
      </div>
    </div>
  );
}
