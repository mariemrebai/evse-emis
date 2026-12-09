/**
 * Écran 1 — Choix du profil (écran d'accueil).
 *
 * - Appui sur une carte        -> écran de saisie du % batterie
 * - Crayon sur une carte       -> édition du profil
 * - « Nouveau profil »         -> création
 * - Engrenage                  -> Paramètres (Imax STEG)
 * - FR / EN / عربي, ☀ / ☾      -> langue et thème (en haut à droite)
 *
 * Si une recharge est en cours, l'accueil affiche « Borne occupée »
 * (avec le % et le temps restant) à la place des profils.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Icon } from '../components/Icon.jsx';
import { Avatar } from '../components/Avatar.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { SocRing } from '../components/SocRing.jsx';
import { avatarHue, vehicleLabel } from '../utils/format.js';
import { isBusy, useSession } from '../hooks/useSession.js';
import { BusyBadge } from './SessionScreen.jsx';
import { blockingAlerts, useStationStatus } from '../hooks/useStationStatus.jsx';

/** Heure courante, rafraîchie toutes les 15 s. */
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Borne occupée : résumé de la recharge en cours. */
function OccupiedView({ session }) {
  const navigate = useNavigate();
  const { t, formatDuration, formatTime } = usePreferences();
  const soc = session.status === 'waiting' ? session.startSoc : session.socNow;
  const freeAt =
    session.status === 'charging' && session.remainingH !== null
      ? formatTime(new Date(Date.now() + session.remainingH * 3_600_000))
      : null;
  const detail = {
    waiting: t('session.homeWaiting', { name: session.name }),
    charging:
      session.remainingH !== null
        ? t('session.homeCharging', { name: session.name, time: formatDuration(session.remainingH) })
        : t('session.chargingTitle'),
    completed: t('session.homeDone', { name: session.name }),
  }[session.status];

  return (
    <div className="occupied card">
      <SocRing soc={soc} target={session.targetSoc} charging={session.status === 'charging'} size={220}>
        <span className="soc-ring__value soc-ring__value--sm" dir="ltr">
          {soc}
          <small>%</small>
        </span>
        <span className="soc-ring__goal" dir="ltr">
          {t('session.target')} {session.targetSoc} %
        </span>
      </SocRing>
      <div className="occupied__info">
        <BusyBadge />
        <p className="occupied__detail" dir="auto">
          {detail}
        </p>
        {freeAt && (
          <p className="occupied__free">
            <Icon name="clock" size={22} /> {t('session.freeAt', { time: freeAt })}
          </p>
        )}
        <button type="button" className="btn btn--primary btn--large" onClick={() => navigate('/session')}>
          <Icon name="activity" size={26} /> {t('session.view')}
        </button>
      </div>
    </div>
  );
}

function Brand({ busy }) {
  const { t, formatTime } = usePreferences();
  const now = useNow();
  const { status } = useStationStatus();
  const faulted = blockingAlerts(status).length > 0;
  const dotClass = faulted ? 'status-dot--fault' : busy ? 'status-dot--busy' : '';
  const label = faulted ? t('alerts.title') : busy ? t('session.busy') : t('app.available');
  return (
    <div className="brand">
      <span className="brand__logo">
        <Icon name="bolt" size={26} strokeWidth={2.4} />
      </span>
      <div className="brand__text">
        <strong>{t('app.title')}</strong>
        <span className="brand__status">
          <span className={`status-dot ${dotClass}`} /> {label} · {formatTime(now)}
        </span>
      </div>
    </div>
  );
}

export function ProfileSelectScreen() {
  const navigate = useNavigate();
  const { t, formatNumber } = usePreferences();
  const [profiles, setProfiles] = useState(null); // null = chargement
  const [error, setError] = useState(null);
  const { session } = useSession(4000);
  const busy = isBusy(session);

  useEffect(() => {
    evseApi
      .listProfiles()
      .then(setProfiles)
      .catch((err) => {
        setProfiles([]);
        setError(err);
      });
  }, []);

  const settingsButton = (
    <button
      type="button"
      className="icon-btn"
      aria-label={t('home.settings')}
      onClick={() => navigate('/settings')}
    >
      <Icon name="settings" size={26} />
    </button>
  );

  return (
    <div className="screen">
      {/* Indicateur d'étapes en haut, comme sur les écrans suivants (étape 1 : Profil) */}
      <Header start={<Brand busy={busy} />} end={settingsButton} step={busy ? undefined : 0} />

      {busy ? (
        <main className="screen__body home">
          <OccupiedView session={session} />
        </main>
      ) : (
        <main className="screen__body home">
          <div className="home__intro">
            <span className="home__hello">{t('home.hello')}</span>
            <h2 className="home__title">{t('home.title')}</h2>
            <p className="home__subtitle">
              <Icon name="user" size={20} /> {t('home.subtitle')}
            </p>
          </div>

          <ErrorMessage error={error} />
          {profiles === null && <p className="muted center">{t('common.loading')}</p>}

          {profiles && (
            <div className="profile-grid">
              {profiles.map((profile) => (
                <div key={profile.id} className="profile-card" style={{ '--hue': avatarHue(profile.name) }}>
                  <button
                    type="button"
                    className="profile-card__main"
                    onClick={() => navigate(`/charge/${profile.id}`)}
                  >
                    <Avatar name={profile.name} size="lg" />
                    <span className="profile-card__name" dir="auto">
                      {profile.name}
                    </span>
                    <span className="profile-card__vehicle">
                      <Icon name="car" size={18} />
                      <span dir="auto">{vehicleLabel(profile.vehicle)}</span>
                    </span>
                    <span className="profile-card__chips">
                      <span className="chip">
                        <Icon name="battery" size={16} />{' '}
                        <span dir="ltr">{formatNumber(profile.vehicle.batteryKwh)} kWh</span>
                      </span>
                      <span className="chip">
                        <Icon name="bolt" size={16} />{' '}
                        <span dir="ltr">{formatNumber(profile.vehicle.acMaxPowerKw)} kW</span>
                      </span>
                    </span>
                    <span className="profile-card__cta">
                      {t('home.start')} <Icon name="next" size={20} strokeWidth={2.6} />
                    </span>
                  </button>
                  <button
                    type="button"
                    className="profile-card__edit"
                    aria-label={t('home.edit')}
                    onClick={() => navigate(`/profile/${profile.id}/edit`)}
                  >
                    <Icon name="edit" size={20} />
                  </button>
                </div>
              ))}

              <button
                type="button"
                className="profile-card profile-card--new"
                onClick={() => navigate('/profile/new')}
              >
                <span className="profile-card__plus">
                  <Icon name="plus" size={36} strokeWidth={2.4} />
                </span>
                <span className="profile-card__name">{t('home.newProfile')}</span>
                <span className="muted">{t('home.newProfileHint')}</span>
              </button>
            </div>
          )}
        </main>
      )}
    </div>
  );
}
