interface AtsScoreRingProps {
  score: number;
  size?: number;
  strokeWidth?: number;
  label?: string;
  sublabel?: string;
}

export function AtsScoreRing({
  score,
  size = 112,
  strokeWidth = 9,
  label,
  sublabel,
}: AtsScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    clamped >= 80
      ? '#10b981'
      : clamped >= 65
        ? '#7c6cf8'
        : clamped >= 45
          ? '#f59e0b'
          : '#f43f5e';

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-label={`Score ${clamped} out of 100`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{
            transition: 'stroke-dashoffset 650ms cubic-bezier(0.22, 1, 0.36, 1), stroke 220ms ease',
          }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-display tabular-nums font-bold leading-none" style={{ fontSize: size * 0.25, color: 'var(--text-primary)' }}>
          {clamped}
        </span>
        <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
          {label ?? '/ 100'}
        </span>
        {sublabel && (
          <span className="mt-0.5 text-[9px] font-semibold" style={{ color: strokeColor }}>
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}
