/**
 * Application « Ma recharge » : suivi en direct de la recharge.
 *
 *   1. L'utilisateur scanne le QR code affiché par la borne
 *      -> lien https://<borne>/m/#t=<jeton>
 *        - version web : le lien ouvre directement cette page
 *        - application Android : bouton « Scanner le QR code »
 *   2. L'application interroge GET /api/mobile/session toutes les 3 s
 *   3. Fin de recharge : notification et récapitulatif
 */
import { useEffect, useMemo, useState } from 'react';
import { BatteryRing } from './BatteryRing.jsx';
import { LANGUAGES, detectLanguage, makeI18n } from './i18n.js';
import { parseLink } from './link.js';
import { isNative, scanQrCode } from './platform.js';
import { store, takeLinkFromUrl } from './storage.js';
import { useChargeSession } from './useChargeSession.js';
import { useInstallPrompt, useNotifications } from './usePwa.js';

const ICON = `${import.meta.env.BASE_URL}icon.svg`;
const APK_URL = '/m/ma-recharge.apk';

/** Borne suivie au démarrage : lien ouvert (web) ou dernière borne mémorisée. */
function initialLink() {
  const stored = store.get('link');
  const fromUrl = isNative ? null : takeLinkFromUrl();
  if (fromUrl && fromUrl.token !== stored?.token) {
    store.set('link', fromUrl);
    store.set('last', null); // nouvelle recharge : on oublie l'ancienne
    return fromUrl;
  }
  return stored;
}

export function App() {
  const [lang, setLang] = useState(() => store.get('lang') ?? detectLanguage());
  const i18n = useMemo(() => makeI18n(lang), [lang]);
  const { t } = i18n;
  const [link, setLink] = useState(initialLink);
  const notifications = useNotifications();

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = LANGUAGES[lang].dir;
    document.title = t('appName');
    store.set('lang', lang);
  }, [lang, t]);

  const follow = (next) => {
    notifications.cancelAll();
    store.set('last', null);
    store.set('link', next);
    setLink(next);
  };
  const forget = () => follow(null);

  return (
    <div className="app">
      <header className="topbar">
        <span className="topbar__brand">
          <img src={ICON} alt="" width="28" height="28" />
          {t('appName')}
        </span>
        <nav className="lang" aria-label="Langue">
          {Object.entries(LANGUAGES).map(([code, { label }]) => (
            <button key={code} className={code === lang ? 'is-active' : ''} onClick={() => setLang(code)}>
              {label}
            </button>
          ))}
        </nav>
      </header>

      {link ? (
        <Tracker key={link.token} link={link} i18n={i18n} notifications={notifications} onForget={forget} onFollow={follow} />
      ) : (
        <main className="content">
          <Welcome i18n={i18n} onFollow={follow} />
        </main>
      )}

      {!isNative && <GetAndroidApp i18n={i18n} />}
      {!isNative && <InstallHint i18n={i18n} />}
    </div>
  );
}

/** Suivi d'une session (remis à zéro à chaque nouveau QR code grâce à `key`). */
function Tracker({ link, i18n, notifications, onForget, onFollow }) {
  const { t } = i18n;
  const { session, ended, offline, updatedAt } = useChargeSession(link, {
    onCompleted: (s) => notifications.notify(t('notifyTitle'), t('notifyBody', { name: s.name, soc: s.socNow })),
    onUpdate: (s) => {
      if (s.status === 'charging' && s.remainingH !== null) {
        const at = new Date(Date.now() + s.remainingH * 3_600_000);
        notifications.scheduleEnd(at, t('notifyTitle'), t('notifyEstimated', { name: s.name, soc: s.targetSoc }));
      } else if (s.status === 'expired') {
        notifications.cancelAll();
      }
    },
  });

  return (
    <>
      <main className="content">
        {!session && ended ? (
          <Welcome i18n={i18n} ended onFollow={onFollow} onForget={onForget} />
        ) : !session ? (
          <div className="loading" aria-busy="true" />
        ) : (
          <SessionView session={session} ended={ended} i18n={i18n} notifications={notifications} onForget={onForget} onFollow={onFollow} />
        )}
      </main>
      <footer className="footer">
        {offline ? (
          <span className="footer__offline">{t('offline')}</span>
        ) : updatedAt && !ended ? (
          <span>{t('updated', { time: i18n.time(updatedAt) })}</span>
        ) : null}
      </footer>
    </>
  );
}

/** Scanner (application Android) ou coller le lien du QR code. */
function LinkInput({ i18n: { t }, onFollow }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [showPaste, setShowPaste] = useState(!isNative);

  const submit = (value) => {
    const link = parseLink(value);
    if (!link) return setError(t('badLink'));
    setError(null);
    onFollow(link);
  };

  const scan = async () => {
    setError(null);
    try {
      const value = await scanQrCode();
      if (value) submit(value);
    } catch (err) {
      setError(err.code === 'SCANNER_INSTALLING' ? t('scannerInstalling') : t('scannerError'));
    }
  };

  return (
    <div className="link-input">
      {isNative && (
        <button className="btn" onClick={scan}>
          {t('scan')}
        </button>
      )}
      {showPaste ? (
        <form
          className="paste"
          onSubmit={(e) => {
            e.preventDefault();
            submit(text);
          }}
        >
          <input
            type="url"
            inputMode="url"
            placeholder={t('pastePlaceholder')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            dir="ltr"
          />
          <button className="btn btn--small" type="submit" disabled={!text.trim()}>
            OK
          </button>
        </form>
      ) : (
        <button className="link-btn" onClick={() => setShowPaste(true)}>
          {t('pasteInstead')}
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Welcome({ i18n, ended = false, onFollow, onForget }) {
  const { t } = i18n;
  return (
    <section className="card welcome">
      <div className="welcome__art" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="64" height="64">
          <rect x="6" y="6" width="20" height="20" rx="3" />
          <rect x="38" y="6" width="20" height="20" rx="3" />
          <rect x="6" y="38" width="20" height="20" rx="3" />
          <path d="M40 40h6v6h-6zM52 40h6v6h-6zM46 46h6v6h-6zM40 52h6v6h-6zM52 52h6v6h-6z" />
        </svg>
      </div>
      <h1>{ended ? t('status.ended') : t('welcomeTitle')}</h1>
      <p className="muted">{ended ? t('endedText') : t(isNative ? 'welcomeTextApp' : 'welcomeText')}</p>
      {(isNative || ended) && <LinkInput i18n={i18n} onFollow={onFollow} />}
      {onForget && (
        <button className="btn btn--ghost" onClick={onForget}>
          {t('forget')}
        </button>
      )}
    </section>
  );
}

function SessionView({ session, ended, i18n, notifications, onForget, onFollow }) {
  const { t, number, time, duration } = i18n;
  const status = ended ? 'ended' : session.status;
  const active = status === 'waiting' || status === 'charging';
  const soc = session.status === 'waiting' ? session.startSoc : session.socNow;
  const endTime =
    status === 'charging' && session.remainingH !== null
      ? time(new Date(Date.now() + session.remainingH * 3_600_000))
      : null;

  return (
    <>
      <section className="card hero">
        <BatteryRing soc={soc} target={session.targetSoc} charging={status === 'charging'}>
          <span className="hero__soc" dir="ltr">
            {soc}
            <small>%</small>
          </span>
          <span className="hero__target" dir="auto">
            {t('target', { soc: session.targetSoc })}
          </span>
        </BatteryRing>

        <span className={`pill pill--${status}`}>
          <span className="pill__dot" />
          {ended ? t('lastSummary') : t(`status.${status}`)}
        </span>

        <p className="hero__who" dir="auto">
          <strong>{session.name}</strong>
          <span className="muted">
            {session.vehicle.brand} {session.vehicle.model}
          </span>
        </p>
      </section>

      {status === 'waiting' && <p className="card note">{t('waitingText')}</p>}

      {status === 'charging' && (
        <section className="card remaining">
          <span className="label">{t('remaining')}</span>
          <span className="remaining__value" dir="auto">
            {session.remainingH !== null ? duration(session.remainingH) : '—'}
          </span>
          {endTime && <span className="muted">{t('endAt', { time: endTime })}</span>}
        </section>
      )}

      {status === 'completed' && (
        <section className="card note note--done">
          <strong>{t(`endReasons.${session.endReason ?? 'target'}`)}</strong>
          <span>{t('unplug')}</span>
        </section>
      )}

      {status === 'expired' && <p className="card note note--warn">{t('expiredText')}</p>}
      {status === 'ended' && <p className="card note">{t('endedText')}</p>}

      {session.status !== 'waiting' && (
        <section className="stats">
          {status === 'charging' && <Stat label={t('power')} value={`${number(session.powerKw, 1)} kW`} />}
          <Stat label={t('energy')} value={`${number(session.energyKwh, 1)} kWh`} />
          {status === 'charging' && <Stat label={t('current')} value={`${number(session.currentA, 1)} A`} />}
          <Stat label={t('elapsed')} value={duration(session.elapsedH)} />
        </section>
      )}

      {active && notifications.supported && (
        <button
          className={`btn ${notifications.enabled ? 'btn--done' : ''}`}
          onClick={notifications.enable}
          disabled={notifications.enabled || notifications.denied}
        >
          {notifications.denied ? t('notifyDenied') : notifications.enabled ? t('notifyActive') : t('notifyOn')}
        </button>
      )}

      {ended && (
        <>
          {isNative && <LinkInput i18n={i18n} onFollow={onFollow} />}
          <button className="btn btn--ghost" onClick={onForget}>
            {t('forget')}
          </button>
        </>
      )}
    </>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <b>{value}</b>
    </div>
  );
}

/** Version web sur Android : propose l'application si la borne a un APK à télécharger. */
function GetAndroidApp({ i18n: { t } }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!/android/i.test(navigator.userAgent)) return;
    fetch(APK_URL, { method: 'HEAD', cache: 'no-store' })
      .then((res) => setAvailable(res.ok))
      .catch(() => {});
  }, []);
  if (!available) return null;
  return (
    <div className="install">
      <span>{t('getApp')}</span>
      <a className="btn btn--small" href={APK_URL} download>
        {t('getAppBtn')}
      </a>
    </div>
  );
}

function InstallHint({ i18n: { t } }) {
  const install = useInstallPrompt();
  if (!install) return null;
  return (
    <div className="install">
      <span>{t('install')}</span>
      <button className="btn btn--small" onClick={install}>
        {t('installBtn')}
      </button>
    </div>
  );
}
