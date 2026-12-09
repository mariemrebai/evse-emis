/**
 * Anneau du niveau de batterie (même code couleur que la borne :
 * rouge < 20 %, orange < 50 %, vert au-delà) avec repère de l'objectif.
 */
export function BatteryRing({ soc, target, charging, children }) {
  const size = 260;
  const stroke = 18;
  const r = (size - stroke) / 2 - 14;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  const clamp = (x) => Math.min(100, Math.max(0, x ?? 0));
  const level = soc < 20 ? 'low' : soc < 50 ? 'mid' : 'high';
  const angle = (clamp(target) / 100) * 2 * Math.PI - Math.PI / 2;
  const point = (radius, da = 0) => `${c + radius * Math.cos(angle + da)},${c + radius * Math.sin(angle + da)}`;
  const outer = r + stroke / 2 + 3;

  return (
    <div className={`ring ring--${level} ${charging ? 'ring--charging' : ''}`}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <defs>
          <linearGradient id="ring-gradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" className="ring__stop-a" />
            <stop offset="100%" className="ring__stop-b" />
          </linearGradient>
        </defs>
        <circle className="ring__track" cx={c} cy={c} r={r} strokeWidth={stroke} />
        {soc > 0 && (
          <circle
            className="ring__fill"
            cx={c}
            cy={c}
            r={r}
            strokeWidth={stroke}
            transform={`rotate(-90 ${c} ${c})`}
            strokeDasharray={`${(clamp(soc) / 100) * circumference} ${circumference}`}
          />
        )}
        <polygon className="ring__target" points={[point(outer), point(outer + 11, -0.07), point(outer + 11, 0.07)].join(' ')} />
      </svg>
      <div className="ring__center">{children}</div>
    </div>
  );
}
