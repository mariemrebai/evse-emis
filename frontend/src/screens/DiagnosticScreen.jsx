/**
 * Diagnostic de la borne (technicien, accessible depuis Paramètres après le code).
 *
 * Données en direct du bus RS485 (GET /api/station/status, chaque seconde) :
 *   - contrôleur EVSE et défauts actifs (FAULT_MASK 32 bits), avec les
 *     indications des documents (broches STM32, logique du verrou) ;
 *   - interface pilote IEC 61851 (CP, PP), mesures ;
 *   - contacteur et verrou motorisé (IN1/IN2, PC7) ;
 *   - les deux centrales de mesure MFM384 ;
 *   - registres bruts 0 à 14.
 */
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { usePreferences } from '../i18n/PreferencesContext.jsx';
import { useStationStatus } from '../hooks/useStationStatus.jsx';
import { Header } from '../components/Header.jsx';
import { Icon } from '../components/Icon.jsx';
import { ErrorMessage } from '../components/ErrorMessage.jsx';
import { dutyToCurrentA } from '../utils/pilot.js';

const STATE_TONE = { CHARGING: 'ok', FAULT: 'danger', STOPPING: 'warning', STARTING: 'accent' };

function Row({ label, children }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong dir="ltr">{children}</strong>
    </div>
  );
}

function Pill({ on, onLabel, offLabel, danger = false }) {
  return <span className={`diag-pill ${on ? (danger ? 'diag-pill--danger' : 'diag-pill--on') : ''}`}>{on ? onLabel : offLabel}</span>;
}

function OnlineChip({ online }) {
  const { t } = usePreferences();
  return <span className={`chip ${online ? 'chip--ok' : 'chip--danger'}`}>{online ? t('diag.online') : t('diag.offline')}</span>;
}

/** Libellé traduit si connu, sinon le code brut (valeur non documentée). */
function useLabel() {
  const { t } = usePreferences();
  return (group, code) => {
    const key = `diag.${group}.${code}`;
    const text = t(key);
    return text === key ? code : text;
  };
}

function AlertList({ alerts }) {
  const { t } = usePreferences();
  return (
    <ul className="diag-alerts">
      {alerts.map((a) => {
        const hintKey = `alertHints.${a.code}`;
        const hint = t(hintKey);
        return (
          <li key={`${a.code}-${a.params?.bit ?? a.params?.name ?? ''}`} className={`diag-alert diag-alert--${a.severity}`}>
            <Icon name="alert" size={20} />
            <span>
              <strong>
                {t(`alerts.${a.code}`, a.params)}
                {a.params?.bit !== undefined && <small className="diag-alert__bit">bit {a.params.bit}</small>}
              </strong>
              {hint !== hintKey && <small className="diag-alert__hint">{hint}</small>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Stm32Panels({ stm32, alerts }) {
  const { t, formatNumber } = usePreferences();
  const label = useLabel();
  const s = stm32.status;
  const errors = alerts.filter((a) => a.severity === 'error');
  const warnings = alerts.filter((a) => a.severity === 'warning');

  return (
    <>
      <div className="diag-grid diag-grid--top">
        <section className={`card diag-card diag-state diag-state--${stm32.online && s ? STATE_TONE[s.evseState] ?? 'idle' : 'danger'}`}>
          <h3 className="card__title">
            {t('diag.evse')} <OnlineChip online={stm32.online} />
          </h3>
          <span className="diag-state__value">{s ? s.evseState : '—'}</span>
          <span className="diag-state__label">{s ? label('evseStates', s.evseState) : stm32.error}</span>
          <small className="muted">STM32 · {t('diag.slave', { id: stm32.slaveId })}</small>
        </section>

        <section className={`card diag-card ${errors.length ? 'diag-card--danger' : ''}`}>
          <h3 className="card__title">
            {t('diag.faults')}
            {s && <span className="chip" dir="ltr">{t('diag.faultMask')} 0x{s.faultMask.toString(16).toUpperCase().padStart(8, '0')}</span>}
          </h3>
          {errors.length === 0 ? (
            <p className="diag-nominal">
              <Icon name="check" size={22} /> {t('diag.noFault')}
            </p>
          ) : (
            <AlertList alerts={errors} />
          )}
          {warnings.length > 0 && (
            <>
              <h4 className="diag-subtitle">{t('diag.warnings')}</h4>
              <AlertList alerts={warnings} />
            </>
          )}
        </section>
      </div>

      {s && (
        <>
          <div className="diag-metrics">
            <div className="tile">
              <small>{t('diag.cpVoltage')}</small>
              <b dir="ltr">{formatNumber(s.cp.voltageMv / 1000, 2)} V</b>
            </div>
            <div className="tile">
              <small>{t('diag.duty')}</small>
              <b dir="ltr">{s.cp.dutyPercent} %</b>
              {/* IEC 61851 : courant = duty × 0,6 (100 % = continu, 5 % = ISO 15118) */}
              <small dir="ltr">
                {s.cp.dutyPercent === 5
                  ? 'ISO 15118'
                  : dutyToCurrentA(s.cp.dutyPercent) === null
                    ? '—'
                    : `= ${formatNumber(dutyToCurrentA(s.cp.dutyPercent), 1)} A`}
              </small>
            </div>
            <div className="tile">
              <small>{t('diag.measured')}</small>
              <b dir="ltr">{formatNumber(s.measuredCurrentMa / 1000, 2)} A</b>
            </div>
            <div className="tile">
              <small>{t('diag.offered')}</small>
              <b dir="ltr">{formatNumber(s.offeredCurrentMa / 1000, 1)} A</b>
            </div>
            <div className={`tile ${s.temperatureC >= 65 ? 'tile--danger' : ''}`}>
              <small>{t('diag.temperature')}</small>
              <b dir="ltr">{s.temperatureC === null ? '—' : `${formatNumber(s.temperatureC, 1)} °C`}</b>
            </div>
          </div>

          <div className="diag-grid">
            <section className="card diag-card">
              <h3 className="card__title">{t('diag.pilot')}</h3>
              <Row label={t('diag.cpState')}>
                {s.cp.state} · {label('cpStates', s.cp.state)}
              </Row>
              <Row label={t('diag.lastEvent')}>{s.cp.event}</Row>
              <Row label={t('diag.pp')}>{label('ppStates', s.pp.state)}</Row>
              <Row label={t('diag.cable')}>{s.pp.cableA ? `${s.pp.cableA} A` : '—'}</Row>
              <Row label={t('diag.authorization')}>
                <Pill on={s.commands.authorized} onLabel={t('diag.on')} offLabel={t('diag.off')} />
              </Row>
            </section>

            <section className="card diag-card">
              <h3 className="card__title">{t('diag.actuators')}</h3>
              <Row label={`${t('diag.contactor')} · ${t('diag.command')} (PB9)`}>
                <Pill on={s.contactor.command} onLabel={t('diag.closed')} offLabel={t('diag.open')} />
              </Row>
              <Row label={`${t('diag.contactor')} · ${t('diag.feedback')} (PB8)`}>
                <Pill
                  on={s.contactor.feedback}
                  onLabel={t('diag.closed')}
                  offLabel={t('diag.open')}
                  danger={s.contactor.feedback !== s.contactor.command}
                />
              </Row>
              <Row label={t('diag.lock')}>{label('lockStates', s.lock.state)}</Row>
              <Row label={`${t('diag.motor')} (PB14 / PB15)`}>{label('motorStates', s.lock.motor)}</Row>
              <Row label={t('diag.pc7')}>
                {s.lock.pc7 ? '1' : '0'} · {label('lockStates', s.lock.pc7 ? 'LOCKED' : 'UNLOCKED')}
              </Row>
            </section>
          </div>
        </>
      )}
    </>
  );
}

function MeterCard({ meter }) {
  const { t, formatNumber } = usePreferences();
  const list = (values, digits, unit) =>
    values ? `${values.map((v) => (v === null ? '—' : formatNumber(v, digits))).join(' / ')} ${unit}` : '—';
  return (
    <section className={`card diag-card ${meter.online ? '' : 'diag-card--danger'}`}>
      <h3 className="card__title">
        {meter.name} <small className="muted">({t(`settings.roles.${meter.role}`)} · {t('diag.slave', { id: meter.slaveId })})</small>
        <OnlineChip online={meter.online} />
      </h3>
      {!meter.online && meter.error && <p className="muted">{meter.error}</p>}
      <Row label={t('diag.voltages')}>{list(meter.voltagesV, 1, 'V')}</Row>
      <Row label={t('diag.currents')}>{list(meter.currentsA, 2, 'A')}</Row>
      <Row label={t('diag.power')}>{meter.powerKw === undefined ? '—' : `${formatNumber(meter.powerKw, 2)} kW`}</Row>
      <Row label={t('diag.pfFreq')}>
        {meter.powerFactor === undefined ? '—' : `${formatNumber(meter.powerFactor, 2)} / ${formatNumber(meter.frequencyHz, 2)} Hz`}
      </Row>
      <Row label={t('diag.energy')}>{meter.energyKwh === undefined ? '—' : `${formatNumber(meter.energyKwh, 1)} kWh`}</Row>
    </section>
  );
}

export function DiagnosticScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = usePreferences();
  const { status, error } = useStationStatus();

  // Écran réservé au technicien : on n'y arrive que par Paramètres (code saisi)
  if (!location.state?.unlocked) return <Navigate to="/settings" replace />;

  return (
    <div className="screen">
      <Header title={t('diag.title')} onBack={() => navigate('/settings')} />
      <main className="screen__body diag">
        <ErrorMessage error={error} />
        {status?.mode === 'simulation' && <p className="error-message">{t('diag.simulation')}</p>}
        {status?.stm32 && <Stm32Panels stm32={status.stm32} alerts={status.alerts} />}
        {status?.meters?.length > 0 && (
          <>
            <h3 className="diag-subtitle">{t('diag.meters')}</h3>
            <div className="diag-grid">
              {status.meters.map((m) => (
                <MeterCard key={m.slaveId} meter={m} />
              ))}
            </div>
          </>
        )}
        {status?.stm32?.status && (
          <p className="diag-registers" dir="ltr">
            {t('diag.registers')} :{' '}
            {status.stm32.status.registers.map((r) => r.toString(16).toUpperCase().padStart(4, '0')).join(' ')}
          </p>
        )}
      </main>
    </div>
  );
}
