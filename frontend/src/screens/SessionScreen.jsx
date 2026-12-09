/**
 * Écran de suivi de la recharge (borne occupée).
 *
 *   waiting   : « Branchez votre véhicule » (la recharge démarre seule)
 *   charging  : % de batterie, temps restant, heure de fin estimée
 *   completed : récapitulatif, puis « Terminer » libère la borne
 *
 * Les données viennent de GET /api/session (rafraîchi toutes les 2 s).
 * En attente du véhicule, les étapes du branchement (câble, verrou, signal
 * pilote, demande du véhicule, contacteur) sont lues en direct sur la STM32
 * (GET /api/station/status), comme dans le document technique (section 7).
 * En fin de recharge, le message de débranchement suit l'état du verrou.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { evseApi } from '../api/evseApi.js';
import { isBusy, useSession } from '../hooks/useSession.js';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { Header } from '../components/Header.jsx';
import { Button } from '../components/Button.jsx';
import { Icon } from '../components/Icon.jsx';
import { SocRing } from '../components/SocRing.jsx';
import { Avatar } from '../components/Avatar.jsx';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { MobileQrDialog } from '../components/MobileQrDialog.jsx';
import { useStationStatus } from '../hooks/useStationStatus.jsx';
import { plugSteps, unplugStatus } from '../utils/pilot.js';

/**
 * Étapes du branchement lues en direct sur la STM32 (document technique,
 * section 7, étapes 6 à 10). null si la carte n'est pas lue (simulation,
 * carte muette) : l'écran affiche alors les consignes fixes.
 */
function PlugProgress({ s }) {
  const { t, formatNumber } = usePreferences();
  return (
    <ol className="plug-steps">
      {plugSteps(s).map(({ key, state, detailKey, params }) => (
        <li key={key} className={`plug-steps__step plug-steps__step--${state}`}>
          <span className="plug-steps__mark">
            {state === 'done' ? <Icon name="check" size={18} strokeWidth={3} /> : <span className="plug-steps__dot" />}
          </span>
          <span className="plug-steps__text">
            {t(`session.live.${key}`)}
            {detailKey && (
              <small dir="auto">
                {t(`session.live.detail.${detailKey}`, {
                  ...params,
                  a: Number.isInteger(params?.a) ? params.a : formatNumber(params?.a, 1),
                })}
              </small>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Pendant la recharge : verrou, câble et courant réellement consommé. */
function LiveChips({ s, currentA }) {
  const { t, formatNumber } = usePreferences();
  return (
    <div className="live-chips">
      {s.lock.state === 'LOCKED' && (
        <span className="chip chip--ok">
          <Icon name="lock" size={16} /> {t('session.lockedChip')}
        </span>
      )}
      {s.pp.cableA > 0 && <span className="chip">{t('session.cableChip', { a: s.pp.cableA })}</span>}
      <span className="chip" dir="auto">
        {t('session.currentChip', {
          measured: formatNumber(currentA, 1),
          offered: formatNumber(s.offeredCurrentMa / 1000, 1),
        })}
      </span>
    </div>
  );
}

/** Pastille « Borne occupée » (aussi utilisée sur l'accueil). */
export function BusyBadge() {
  const { t } = usePreferences();
  return (
    <span className="busy-badge">
      <span className="busy-badge__dot" /> {t('session.busy')}
    </span>
  );
}

export function SessionScreen() {
  const navigate = useNavigate();
  const { t, formatNumber, formatDuration, formatTime } = usePreferences();
  const { session, error: pollError, refresh } = useSession(2000);
  const [error, setError] = useState(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const { status: station } = useStationStatus();
  // État de la STM32 si elle est lue sur le bus (absent en simulation ou carte muette)
  const stm32 = station?.stm32?.online ? station.stm32.status : null;

  // Plus de session (libérée, expirée) -> accueil
  useEffect(() => {
    if (session && !isBusy(session)) navigate('/', { replace: true });
  }, [session, navigate]);

  if (!session || !isBusy(session)) {
    return (
      <div className="screen">
        <Header title={t('session.title')} />
      </div>
    );
  }

  const run = (action) => async () => {
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(err);
    }
  };
  const stop = run(async () => {
    setConfirmStop(false);
    await evseApi.stopCharge();
  });
  const release = run(async () => {
    await evseApi.releaseSession();
    navigate('/', { replace: true });
  });

  const { status } = session;
  const soc = status === 'waiting' ? session.startSoc : session.socNow;
  const endTime =
    session.remainingH !== null ? formatTime(new Date(Date.now() + session.remainingH * 3_600_000)) : null;

  return (
    <div className="screen">
      <Header title={t('session.title')} start={<BusyBadge />} />

      <main className="screen__body session">
        <div className="session-card">
          {/* Visuel : anneau de batterie */}
          <section className="session-card__visual">
            <SocRing soc={soc} target={session.targetSoc} charging={status === 'charging'} size={290}>
              <span className="soc-ring__value" dir="ltr">
                {soc}
                <small>%</small>
              </span>
              <span className="soc-ring__goal" dir="ltr">
                <Icon name="battery" size={16} /> {t('session.target')} {session.targetSoc} %
              </span>
              {/* Le Pi estime le % à partir de l'énergie mesurée : la voiture ne le transmet
                  pas par le signal CP (il faudra ISO 15118). */}
              {status !== 'waiting' && <span className="soc-ring__estimated">{t('session.estimated')}</span>}
            </SocRing>
            <p className="session__who" dir="auto">
              <Avatar name={session.name} size="sm" />
              <span>
                <strong>{session.name}</strong>
                <small>
                  {session.vehicle.brand} {session.vehicle.model}
                </small>
              </span>
            </p>
            {session.mobileUrl && status !== 'completed' && (
              <Button variant="secondary" icon="phone" onClick={() => setShowQr(true)}>
                {t('session.followOnPhone')}
              </Button>
            )}
          </section>

          {/* Informations selon l'état */}
          <section className="session-card__info">
            {status === 'waiting' && (
              <>
                <span className="session__icon session__icon--waiting">
                  <Icon name="plug" size={40} />
                </span>
                <h2 className="session__title">{t('session.waitingTitle')}</h2>
                {/* Les étapes en direct remplacent le texte d'explication (place sur l'écran 10") */}
                {!stm32 && <p className="muted">{t('session.waitingText')}</p>}
                {stm32 ? (
                  <PlugProgress s={stm32} />
                ) : (
                  <ol className="how-to">
                    {['step1', 'step2', 'step3'].map((step, i) => (
                      <li key={step}>
                        <span className="how-to__num">{i + 1}</span>
                        {t(`result.${step}`)}
                      </li>
                    ))}
                  </ol>
                )}
                <Button variant="ghost-danger" large icon="x" onClick={stop}>
                  {t('common.cancel')}
                </Button>
              </>
            )}

            {status === 'charging' && (
              <>
                <span className="session__state">
                  <span className="session__state-dot" /> {t('session.chargingTitle')}
                </span>
                <div className="session__time">
                  <span className="session__label">{t('session.remaining')}</span>
                  <span className="session__remaining" dir="auto">
                    {session.remainingH !== null ? formatDuration(session.remainingH) : '—'}
                  </span>
                  {endTime && (
                    <span className="session__end">
                      <Icon name="clock" size={18} /> {t('session.endAt', { time: endTime })}
                    </span>
                  )}
                </div>
                {stm32 && <LiveChips s={stm32} currentA={session.currentA} />}
                <Button variant="ghost-danger" large icon="x" onClick={() => setConfirmStop(true)}>
                  {t('session.stop')}
                </Button>
              </>
            )}

            {status === 'completed' && (
              <>
                {session.endReason === 'fault' ? (
                  <>
                    <span className="session__icon session__icon--fault">
                      <Icon name="alert" size={40} strokeWidth={2.4} />
                    </span>
                    <h2 className="session__title">{t('session.faultTitle')}</h2>
                  </>
                ) : (
                  <>
                    <span className="session__icon session__icon--done">
                      <Icon name="check" size={40} strokeWidth={2.6} />
                    </span>
                    <h2 className="session__title">{t('session.doneTitle')}</h2>
                  </>
                )}
                <p className="muted">{t(`session.endReasons.${session.endReason ?? 'target'}`)}</p>
                <div className="tiles tiles--2">
                  <div className="tile">
                    <Icon name="battery" size={22} />
                    <b dir="ltr">{formatNumber(session.energyKwh, 1)} kWh</b>
                    <small>{t('result.energy')}</small>
                  </div>
                  <div className="tile">
                    <Icon name="clock" size={22} />
                    <b dir="auto">{formatDuration(session.elapsedH)}</b>
                    <small>{t('session.elapsed')}</small>
                  </div>
                </div>
                {(() => {
                  const unplug = unplugStatus(stm32, station?.alerts);
                  return (
                    <p className={`session__unplug session__unplug--${unplug}`}>
                      <Icon name={unplug === 'unplug' ? 'plug' : 'lock'} size={20} /> {t(`session.${unplug}`)}
                    </p>
                  );
                })()}
                <Button large icon="check" onClick={release}>
                  {t('session.finish')}
                </Button>
              </>
            )}

            <ErrorMessage error={error ?? pollError} />
          </section>
        </div>
      </main>

      {showQr && session.mobileUrl && (
        <MobileQrDialog url={session.mobileUrl} onClose={() => setShowQr(false)} />
      )}

      {confirmStop && (
        <ConfirmDialog
          icon="x"
          message={t('session.stopConfirm')}
          confirmLabel={t('session.stop')}
          onConfirm={stop}
          onCancel={() => setConfirmStop(false)}
        />
      )}
    </div>
  );
}
