import { useEffect, useRef, useState } from 'react';

interface RollingNumberProps {
  value: number;
  className?: string;
}

export default function RollingNumber({ value, className = '' }: RollingNumberProps) {
  const [prevValue, setPrevValue] = useState(value);
  const [tick, setTick] = useState(0);
  const lastRef = useRef(value);

  useEffect(() => {
    if (value !== lastRef.current) {
      setPrevValue(lastRef.current);
      lastRef.current = value;
      setTick((t) => t + 1);
    }
  }, [value]);

  const currentStr = String(value);
  const prevStr = String(prevValue);
  const maxLen = Math.max(currentStr.length, prevStr.length);
  const curPadded = currentStr.padStart(maxLen, ' ');
  const prevPadded = prevStr.padStart(maxLen, ' ');

  return (
    <span className={`rolling-number ${className}`} aria-label={currentStr}>
      {Array.from(curPadded).map((ch, idx) => {
        const oldCh = prevPadded[idx];
        const changed = tick > 0 && oldCh !== ch;
        if (ch === ' ') return null;
        return (
          <span key={idx} className="digit-slot" aria-hidden="true">
            {changed && oldCh !== ' ' && (
              <span key={`old-${tick}-${idx}`} className="digit-char is-old">
                {oldCh}
              </span>
            )}
            <span
              key={`new-${tick}-${idx}`}
              className={`digit-char ${changed ? 'is-new' : ''}`}
            >
              {ch}
            </span>
          </span>
        );
      })}
    </span>
  );
}
