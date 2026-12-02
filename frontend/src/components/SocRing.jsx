/**
 * Anneau de progression de la batterie.
 *
 *   - arc en dégradé (rouge < 20 %, orange < 50 %, vert au-delà)
 *   - pendant la recharge : un reflet lumineux parcourt l'arc
 *   - objectif : petit repère placé À L'EXTÉRIEUR de l'anneau
 *     (il ne chevauche jamais le début de l'arc)
 *
 * @param {number} soc       % actuel
 * @param {number} target    % visé
 * @param {boolean} [charging]
 * @param {number} [size]    diamètre en px
 * @param {React.ReactNode} [children] contenu au centre
 */
import { useId } from 'react';

const STROKE = 20;
const MARGIN = 22; // place pour le repère d'objectif autour de l'anneau

export function SocRing({ soc, target, charging = false, size = 300, children }) {
  const gradientId = useId();
  const clamp = (x) => Math.min(100, Math.max(0, x));
  const box = size + 2 * MARGIN;
  const center = box / 2;
  const r = (size - STROKE) / 2;
  const circumference = 2 * Math.PI * r;
  const filled = (clamp(soc) / 100) * circumference;
  const level = soc < 20 ? 'low' : soc < 50 ? 'mid' : 'high';

  // Repère d'objectif : petit triangle à l'extérieur, pointé vers l'anneau
  const angle = (clamp(target) / 100) * 2 * Math.PI - Math.PI / 2;
  const at = (radius, offset = 0) => [
    center + radius * Math.cos(angle + offset),
    center + radius * Math.sin(angle + offset),
  ];
  const outer = r + STROKE / 2 + 4;
  const tip = at(outer);
  const left = at(outer + 13, -0.06);
  const right = at(outer + 13, 0.06);

  return (
    <div
      className={`soc-ring soc-ring--${level} ${charging ? 'soc-ring--charging' : ''}`}
      style={{ width: box, height: box }}
    >
      <svg viewBox={`0 0 ${box} ${box}`} width={box} height={box} aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="soc-ring__stop-a" />
            <stop offset="100%" className="soc-ring__stop-b" />
          </linearGradient>
        </defs>

        <circle className="soc-ring__halo" cx={center} cy={center} r={r - STROKE} />
        <circle className="soc-ring__track" cx={center} cy={center} r={r} strokeWidth={STROKE} fill="none" />
        {soc > 0 && (
          <g transform={`rotate(-90 ${center} ${center})`}>
            <circle
              className="soc-ring__fill"
              cx={center}
              cy={center}
              r={r}
              stroke={`url(#${gradientId})`}
              strokeWidth={STROKE}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${filled} ${circumference}`}
            />
            {charging && (
              <circle
                className="soc-ring__flow"
                cx={center}
                cy={center}
                r={r}
                strokeWidth={STROKE - 8}
                fill="none"
                strokeLinecap="round"
                style={{ '--len': `${filled}px` }}
                strokeDasharray={`${Math.min(46, filled)} ${circumference}`}
              />
            )}
          </g>
        )}
        <polygon className="soc-ring__target" points={[tip, left, right].map((p) => p.join(',')).join(' ')} />
      </svg>
      <div className="soc-ring__center">{children}</div>
    </div>
  );
}
