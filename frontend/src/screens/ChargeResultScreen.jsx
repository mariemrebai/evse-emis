/**
 * Écran 3 — Résultat du calcul.
 *
 * Autorisé : temps de recharge estimé, puis l'utilisateur CONFIRME.
 *            La confirmation envoie Irecharge à la STM32 et ouvre l'écran
 *            de suivi (/session) : la borne devient occupée.
 * Refusé   : raison (courant insuffisant...) + possibilité de réessayer.
 *
 * Le plan et la demande sont transmis par l'écran précédent (location.state).
 */
import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Button } from '../components/Button.jsx';
import { Icon } from '../components/Icon.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';

export function ChargeResultScreen() {
  const navigate = useNavigate();
  const { state } = useLocation();
  const { t, formatNumber, formatDuration, formatTime } = usePreferences();
  const [plan, setPlan] = useState(state?.plan ?? null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  // Accès direct à l'URL sans calcul préalable -> retour à l'accueil
  if (!plan) return <Navigate to="/" replace />;
  const { profile, request } = state;
  const ok = plan.authorized;

  const refusal =
    plan.reason === 'INSUFFICIENT_CURRENT'
      ? t('result.insufficient', {
          available: formatNumber(Math.max(plan.availableA, 0)),
          min: plan.minCurrentA ?? 6,
        })
      : plan.message;

  /** Confirmation : la borne démarre et passe en « occupée ». */
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await evseApi.startCharge(request);
      if (result.session) {
        navigate('/session', { replace: true });
      } else {
        setPlan(result.plan); // la consommation a augmenté entre-temps : refus
        setBusy(false);
      }
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <Header step={2} onBack={() => navigate(-1)} />

      <main className="screen__body result">
        <div className={`authorized ${ok ? 'authorized--ok' : 'authorized--ko'}`}>
          {/* Gauche : confirmation visuelle */}
          <section className="authorized__left">
            <span className="authorized__icon">
              <span className="authorized__wave" />
              <span className="authorized__wave authorized__wave--late" />
              <Icon name={ok ? 'bolt' : 'alert'} size={54} strokeWidth={2.4} />
            </span>
            <h2 className="authorized__title">{ok ? t('result.okTitle') : t('result.koTitle')}</h2>
            <p className="authorized__text" dir="auto">
              {ok ? t('result.okText', { name: profile?.name ?? '' }) : refusal}
            </p>
            {profile && (
              <span className="authorized__vehicle">
                <Icon name="car" size={20} />
                <span dir="auto">
                  {profile.vehicle.brand} {profile.vehicle.model}
                </span>
              </span>
            )}
          </section>

          {/* Droite : temps estimé + actions */}
          <section className="authorized__right">
            {ok ? (
              <>
                <span className="authorized__label">
                  <Icon name="clock" size={22} /> {t('result.duration')}
                </span>
                <span className="authorized__time" dir="auto">
                  {formatDuration(plan.durationH)}
                </span>
                <span className="authorized__end">
                  {t('session.endAt', {
                    time: formatTime(new Date(Date.now() + plan.durationH * 3_600_000)),
                  })}
                </span>

                <div className="authorized__battery">
                  <div className="authorized__bar">
                    <span className="authorized__fill" style={{ width: `${plan.currentSoc}%` }} />
                    <span
                      className="authorized__todo"
                      style={{
                        insetInlineStart: `${plan.currentSoc}%`,
                        width: `${plan.targetSoc - plan.currentSoc}%`,
                      }}
                    />
                  </div>
                  {/* Suit le sens de la barre (de droite à gauche en arabe) */}
                  <div className="authorized__soc">
                    <span>
                      <Icon name="battery" size={18} /> <bdi dir="ltr">{plan.currentSoc} %</bdi>
                    </span>
                    <strong dir="ltr">{plan.targetSoc} %</strong>
                  </div>
                </div>

                <ErrorMessage error={error} />

                <Button large icon="check" className="authorized__confirm" onClick={confirm} disabled={busy}>
                  {busy ? t('result.starting') : t('result.confirm')}
                </Button>
                <Button variant="ghost" icon="x" onClick={() => navigate('/', { replace: true })}>
                  {t('common.cancel')}
                </Button>
              </>
            ) : (
              <>
                <ErrorMessage error={error} />
                <Button large icon="retry" className="authorized__confirm" onClick={() => navigate(-1)}>
                  {t('result.retry')}
                </Button>
                <Button
                  variant="secondary"
                  large
                  icon="home"
                  onClick={() => navigate('/', { replace: true })}
                >
                  {t('result.home')}
                </Button>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
