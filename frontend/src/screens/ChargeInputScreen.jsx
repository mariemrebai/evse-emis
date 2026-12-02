/**
 * Écran 2 — Message de bienvenue + saisie du niveau de batterie.
 *
 *   - % actuel   : OBLIGATOIRE
 *   - % souhaité : facultatif (100 % par défaut, défini côté backend)
 *
 * La jauge se met à jour pendant la saisie. « Calculer » envoie la demande
 * au backend, qui lit Iconsommation, calcule Irecharge et l'envoie à la
 * STM32 si la recharge est autorisée.
 */
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { useTouchFields } from '../hooks/useTouchFields.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Button } from '../components/Button.jsx';
import { Icon } from '../components/Icon.jsx';
import { Avatar } from '../components/Avatar.jsx';
import { TouchField } from '../components/TouchField.jsx';
import { NumericKeypad } from '../components/NumericKeypad.jsx';
import { BatteryGauge } from '../components/BatteryGauge.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { vehicleLabel } from '../utils/format.js';

const DEFAULT_TARGET = 100;
const QUICK_TARGETS = [80, 90, 100];

/** Valeur saisie -> nombre, ou null si vide. */
const toPercent = (text) => (text === '' ? null : Number(text));

export function ChargeInputScreen() {
  const { profileId } = useParams();
  const navigate = useNavigate();
  const { t, formatNumber } = usePreferences();

  const rules = useMemo(
    () => ({
      currentSoc: { numeric: true, maxLength: 3 },
      targetSoc: { numeric: true, maxLength: 3 },
    }),
    [],
  );
  const form = useTouchFields({ currentSoc: '', targetSoc: '' }, rules);

  const [profile, setProfile] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    evseApi.getProfile(profileId).then(setProfile).catch(setError);
  }, [profileId]);

  const current = toPercent(form.values.currentSoc);
  const target = toPercent(form.values.targetSoc) ?? DEFAULT_TARGET;

  /** Touche du pavé : on efface l'erreur dès que l'utilisateur corrige. */
  const handleKey = (key) => {
    setError(null);
    form.press(key);
  };

  const pickTarget = (value) => {
    setError(null);
    form.setValue('targetSoc', value);
  };

  const submit = async () => {
    // Vérification immédiate du champ obligatoire ; le reste est validé par le backend
    if (form.values.currentSoc === '') {
      form.setActive('currentSoc');
      setError({ key: 'charge.missingCurrent' });
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const request = { profileId, currentSoc: form.values.currentSoc, targetSoc: form.values.targetSoc };
      const plan = await evseApi.prepareCharge(request);
      // La demande est transmise pour être confirmée sur l'écran suivant
      navigate('/result', { state: { plan, profile, request } });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header onBack={() => navigate('/')} step={1} />

      <main className="screen__body split">
        <section className="split__main charge-input">
          {profile && (
            <div className="welcome card">
              <Avatar name={profile.name} size="lg" />
              <div className="welcome__body">
                <h2 className="welcome__title" dir="auto">
                  {t('charge.greeting', { name: profile.name })}
                </h2>
                <p className="welcome__text">{t('charge.welcome')}</p>
                <span className="chip chip--soft">
                  <Icon name="car" size={18} />
                  <span dir="auto">{vehicleLabel(profile.vehicle)}</span> ·{' '}
                  <span dir="ltr">{formatNumber(profile.vehicle.batteryKwh)} kWh</span>
                </span>
              </div>
            </div>
          )}

          <div className="card charge-input__card">
            <BatteryGauge current={current} target={target} batteryKwh={profile?.vehicle.batteryKwh} />

            <div className="charge-input__fields">
              <TouchField
                label={t('fields.currentSoc')}
                unit="%"
                required
                large
                placeholder={t('charge.currentPlaceholder')}
                {...form.bind('currentSoc')}
              />
              <TouchField
                label={t('fields.targetSoc')}
                hint={t('charge.targetHint')}
                unit="%"
                large
                placeholder={t('charge.targetPlaceholder')}
                {...form.bind('targetSoc')}
              />
            </div>

            <div className="quick-targets">
              <span className="quick-targets__label">{t('charge.quickTarget')}</span>
              {QUICK_TARGETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`pill ${target === value ? 'is-active' : ''}`}
                  onClick={() => pickTarget(value)}
                >
                  {value} %
                </button>
              ))}
            </div>
          </div>

          <ErrorMessage error={error} />

          <Button large icon="bolt" onClick={submit} disabled={busy || !profile}>
            {busy ? t('charge.computing') : t('charge.submit')}
          </Button>
        </section>

        <aside className="split__keypad">
          <NumericKeypad onKey={handleKey} allowDecimal={false} />
        </aside>
      </main>
    </div>
  );
}
