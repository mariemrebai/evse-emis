/**
 * Écran Paramètres (technicien) — protégé par code PIN.
 *
 * Étape 1 : saisie du code.
 * Étape 2 : réglage de Imax STEG et de la marge de sécurité, avec
 *           affichage en direct du courant mesuré par les MFM et du
 *           courant qui resterait disponible pour la recharge.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { useTouchFields } from '../hooks/useTouchFields.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Button } from '../components/Button.jsx';
import { Icon } from '../components/Icon.jsx';
import { TouchField } from '../components/TouchField.jsx';
import { NumericKeypad } from '../components/NumericKeypad.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { PinDots } from '../components/PinDots.jsx';

const MEASURE_REFRESH_MS = 2000;

/** Étape 1 : déverrouillage par code PIN. */
function PinStep({ onUnlocked }) {
  const { t } = usePreferences();
  const rules = useMemo(() => ({ pin: { numeric: true, maxLength: 8 } }), []);
  const form = useTouchFields({ pin: '' }, rules);
  const [error, setError] = useState(null);

  const unlock = async () => {
    try {
      await evseApi.unlockSettings(form.values.pin);
      onUnlocked(form.values.pin);
    } catch (err) {
      form.setValue('pin', '');
      setError(err);
    }
  };

  const handleKey = (key) => {
    setError(null);
    form.press(key);
  };

  return (
    <main className="screen__body split">
      <section className="split__main pin-step">
        <div className="card pin-step__card">
          <span className="pin-step__icon">
            <Icon name="lock" size={40} />
          </span>
          <h2>{t('settings.locked')}</h2>
          <p className="muted">{t('settings.restricted')}</p>
          <PinDots length={form.values.pin.length} error={Boolean(error)} />
          <ErrorMessage error={error} />
          <Button large icon="lock" onClick={unlock} disabled={!form.values.pin}>
            {t('settings.unlock')}
          </Button>
        </div>
      </section>
      <aside className="split__keypad">
        <NumericKeypad onKey={handleKey} allowDecimal={false} />
      </aside>
    </main>
  );
}

/** Mesures en direct des centrales (rafraîchies périodiquement). */
function LiveMeasurements({ imaxA, safetyMarginA }) {
  const { t, formatNumber } = usePreferences();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const measurements = await evseApi.getMeasurements();
        if (cancelled) return; // écran quitté pendant la requête
        setData(measurements);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err);
      }
    };
    refresh();
    const timer = setInterval(refresh, MEASURE_REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const available =
    data && Number.isFinite(imaxA) && Number.isFinite(safetyMarginA)
      ? Math.max(imaxA - data.consumptionA - safetyMarginA, 0)
      : null;

  return (
    <div className="card measurements">
      <h3 className="card__title">
        <span className="live-dot" /> {t('settings.live')}
      </h3>
      <ErrorMessage error={error} />
      {data?.meters.map((m) => (
        <div key={m.name} className="detail-row">
          <span>
            {m.name} <small className="muted">({t(`settings.roles.${m.role}`)})</small>
          </span>
          <strong dir="ltr">{formatNumber(m.currentA)} A</strong>
        </div>
      ))}
      {data && (
        <div className="detail-row">
          <span>{t('settings.consumption')}</span>
          <strong dir="ltr">{formatNumber(data.consumptionA)} A</strong>
        </div>
      )}
      {available !== null && (
        <div className="detail-row detail-row--total">
          <span>{t('settings.availableForCharge')}</span>
          <strong dir="ltr">{formatNumber(available)} A</strong>
        </div>
      )}
    </div>
  );
}

/** Étape 2 : formulaire Imax / marge. */
function GridSettingsStep({ pin }) {
  const { t } = usePreferences();
  const navigate = useNavigate();
  const rules = useMemo(
    () => ({
      imaxA: { numeric: true, maxLength: 5 },
      safetyMarginA: { numeric: true, maxLength: 4 },
    }),
    [],
  );
  const form = useTouchFields({ imaxA: '', safetyMarginA: '' }, rules);
  const { setValues } = form;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    evseApi
      .getSettings()
      .then((s) => {
        setInfo(s);
        setValues({ imaxA: String(s.imaxA), safetyMarginA: String(s.safetyMarginA) });
      })
      .catch(setError);
  }, [setValues]);

  const handleKey = (key) => {
    setSaved(false);
    setError(null);
    form.press(key);
  };

  const save = async () => {
    setError(null);
    setSaved(false);
    try {
      setInfo(await evseApi.updateSettings(pin, form.values));
      setSaved(true);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <main className="screen__body split">
      <section className="split__main settings">
        <div className="card settings__card">
          <h3 className="card__title">
            <Icon name="gauge" size={20} /> {t('settings.grid')}
            {info && (
              <span className="settings__chips">
                <span className="chip">
                  {info.phases === 3 ? t('settings.three') : t('settings.single')} · {info.voltageV} V
                </span>
                <span className={`chip ${info.mode === 'simulation' ? 'chip--warning' : 'chip--ok'}`}>
                  {t(`settings.modes.${info.mode}`)}
                </span>
              </span>
            )}
          </h3>
          <div className="settings__fields">
            <TouchField label={t('settings.imax')} unit="A" required large {...form.bind('imaxA')} />
            <TouchField label={t('settings.margin')} unit="A" large {...form.bind('safetyMarginA')} />
          </div>
          <p className="formula" dir="ltr">
            {t('settings.formula')}
          </p>
          <ErrorMessage error={error} />
          {saved && (
            <p className="success-message">
              <Icon name="check" size={22} /> {t('settings.saved')}
            </p>
          )}
          <Button large icon="check" onClick={save}>
            {t('settings.save')}
          </Button>
          <Button variant="secondary" icon="activity" onClick={() => navigate('/diagnostic', { state: { unlocked: true } })}>
            {t('settings.diagnostic')}
          </Button>
        </div>
        <LiveMeasurements imaxA={info?.imaxA} safetyMarginA={info?.safetyMarginA} />
      </section>
      <aside className="split__keypad">
        <NumericKeypad onKey={handleKey} />
      </aside>
    </main>
  );
}

export function SettingsScreen() {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const [pin, setPin] = useState(null); // null = verrouillé

  return (
    <div className="screen">
      <Header title={t('settings.title')} onBack={() => navigate('/')} />
      {pin === null ? <PinStep onUnlocked={setPin} /> : <GridSettingsStep pin={pin} />}
    </div>
  );
}
