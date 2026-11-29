import type { CSSProperties } from 'react';

export interface RocketLaunch {
  id: number;
  name: string;
  accent: string;
  leftPct: number;
  tiltDeg: number;
}

interface VoterRocketsProps {
  rockets: RocketLaunch[];
}

export default function VoterRockets({ rockets }: VoterRocketsProps) {
  if (rockets.length === 0) return null;

  return (
    <div className="rocket-layer" aria-hidden="true">
      {rockets.map((r) => {
        const style = {
          '--rocket-left': `${r.leftPct}%`,
          '--rocket-accent': r.accent,
          '--rocket-tilt': `${r.tiltDeg}deg`,
        } as CSSProperties;

        return (
          <div key={r.id} className="voter-rocket" style={style}>
            <div className="rocket-body">
              <svg
                className="rocket-svg"
                width="44"
                height="62"
                viewBox="0 0 44 62"
                fill="none"
                aria-hidden="true"
              >
                {/* Left & right fins */}
                <path d="M12 35L4 47L13 45Z" fill="var(--rocket-accent)" />
                <path d="M32 35L40 47L31 45Z" fill="var(--rocket-accent)" />
                {/* Fuselage */}
                <path
                  d="M22 3C15.5 11.5 12 22 12 36V44H32V36C32 22 28.5 11.5 22 3Z"
                  fill="var(--surface)"
                  stroke="var(--rocket-accent)"
                  strokeWidth="2.2"
                />
                {/* Nose cone accent */}
                <path
                  d="M22 3C18.6 7.5 16.2 12.6 14.8 18H29.2C27.8 12.6 25.4 7.5 22 3Z"
                  fill="var(--rocket-accent)"
                />
                {/* Porthole window */}
                <circle
                  cx="22"
                  cy="28"
                  r="4.5"
                  fill="color-mix(in srgb, var(--rocket-accent) 28%, var(--bg))"
                  stroke="var(--rocket-accent)"
                  strokeWidth="2"
                />
                {/* Exhaust nozzle */}
                <rect x="16.5" y="44" width="11" height="4" rx="1.5" fill="var(--text-muted)" />
                {/* Animated flame */}
                <path
                  className="rocket-flame-outer"
                  d="M17.5 48C17.5 53 20 58 22 61C24 58 26.5 53 26.5 48H17.5Z"
                  fill="#f97316"
                />
                <path
                  className="rocket-flame-inner"
                  d="M19.5 48C19.5 51.5 21 54.5 22 56.5C23 54.5 24.5 51.5 24.5 48H19.5Z"
                  fill="#fde047"
                />
              </svg>
              <div className="rocket-trail" />
            </div>
            <div className="rocket-banner">{r.name}</div>
          </div>
        );
      })}
    </div>
  );
}
