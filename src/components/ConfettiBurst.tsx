import { useEffect, useRef } from 'react';
import { OPTION_PALETTE } from '../utils/palette.ts';

interface ConfettiBurstProps {
  trigger: number;
}

const ICON_SVGS = [
  // Poll bars
  '<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="13" width="4.2" height="8" rx="1.4" fill="currentColor" opacity="0.7"/><rect x="9.9" y="4" width="4.2" height="17" rx="1.4" fill="currentColor"/><rect x="16.8" y="9" width="4.2" height="12" rx="1.4" fill="currentColor" opacity="0.88"/></svg>',
  // Check badge
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  // Crown
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 18h14l1-10-4.5 3.5L12 5 8.5 11.5 4 8l1 10z"/></svg>',
  // Sparkle
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 7.2L22 12l-7.6 2.8L12 22l-2.4-7.2L2 12l7.6-2.8L12 2z"/></svg>',
  // Bolt
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
  // Heart
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21s-7.5-4.7-9.6-9.1C.8 8.4 3 4.5 6.8 4.5c2.1 0 3.7 1.1 5.2 2.8 1.5-1.7 3.1-2.8 5.2-2.8 3.8 0 6 3.9 4.4 7.4C19.5 16.3 12 21 12 21z"/></svg>',
];

interface Particle {
  el: HTMLSpanElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  tilt: number;
  vtilt: number;
  gravity: number;
  drag: number;
  delayMs: number;
  lifeMs: number;
  maxLifeMs: number;
  isIcon: boolean;
}

export default function ConfettiBurst({ trigger }: ConfettiBurstProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (trigger <= 0) return;
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const layer = layerRef.current;
    if (!layer) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const particles: Particle[] = [];

    const rand = (min: number, max: number) => min + Math.random() * (max - min);
    const totalPieces = vw < 600 ? 54 : 82;
    const iconCount = vw < 600 ? 12 : 18;

    // Launch from three cannons along the bottom edge (left, center, right)
    const origins = [
      { x: vw * 0.14, spreadMin: -0.15, spreadMax: 0.72 },
      { x: vw * 0.5, spreadMin: -0.58, spreadMax: 0.58 },
      { x: vw * 0.86, spreadMin: -0.72, spreadMax: 0.15 },
    ];

    for (let i = 0; i < totalPieces; i += 1) {
      const isIcon = i < iconCount;
      const origin = origins[i % origins.length];
      const color = OPTION_PALETTE[i % OPTION_PALETTE.length];

      const el = document.createElement('span');
      el.className = isIcon ? 'confetti-piece is-icon' : 'confetti-piece is-ribbon';
      el.style.setProperty('--piece-color', color);

      if (isIcon) {
        el.innerHTML = ICON_SVGS[i % ICON_SVGS.length];
      } else {
        const w = rand(7, 13);
        const h = Math.random() < 0.38 ? w : rand(4, 7);
        el.style.width = `${w}px`;
        el.style.height = `${h}px`;
        if (Math.random() < 0.28) {
          el.style.borderRadius = '50%';
        }
      }

      el.style.opacity = '0';
      layer.appendChild(el);

      const angle = -Math.PI / 2 + rand(origin.spreadMin, origin.spreadMax);
      const speed = isIcon
        ? rand(vh * 0.017, vh * 0.025)
        : rand(vh * 0.015, vh * 0.027);

      particles.push({
        el,
        x: origin.x + rand(-28, 28),
        y: vh + rand(12, 42),
        vx: Math.cos(angle) * speed * (vw < 600 ? 0.75 : 1),
        vy: Math.sin(angle) * speed,
        rot: rand(-40, 40),
        vrot: isIcon ? rand(-4.5, 4.5) : rand(-9, 9),
        tilt: rand(0, 360),
        vtilt: isIcon ? rand(-2, 2) : rand(-10, 10),
        gravity: isIcon ? 0.42 : rand(0.32, 0.48),
        drag: isIcon ? 0.986 : rand(0.978, 0.988),
        delayMs: rand(0, 240),
        lifeMs: 0,
        maxLifeMs: rand(2100, 3100),
        isIcon,
      });
    }

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dtMs = Math.min(34, now - lastTime);
      const dt = dtMs / 16.667;
      lastTime = now;

      let alive = 0;
      for (const p of particles) {
        if (p.delayMs > 0) {
          p.delayMs -= dtMs;
          alive += 1;
          continue;
        }

        p.lifeMs += dtMs;
        if (p.lifeMs >= p.maxLifeMs || p.y > vh + 80) {
          if (p.el.style.opacity !== '0') {
            p.el.style.opacity = '0';
          }
          continue;
        }

        alive += 1;
        p.vx *= Math.pow(p.drag, dt);
        p.vy = p.vy * Math.pow(p.drag, dt) + p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vrot * dt;
        p.tilt += p.vtilt * dt;

        const progress = p.lifeMs / p.maxLifeMs;
        const opacity = progress < 0.72 ? 1 : Math.max(0, 1 - (progress - 0.72) / 0.28);
        const scaleX = p.isIcon ? 1 : Math.cos((p.tilt * Math.PI) / 180);

        p.el.style.opacity = String(opacity);
        p.el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0) rotate(${p.rot}deg) scaleX(${scaleX.toFixed(2)})`;
      }

      if (alive > 0) {
        rafId = window.requestAnimationFrame(step);
      } else {
        layer.replaceChildren();
      }
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      layer.replaceChildren();
    };
  }, [trigger]);

  return <div ref={layerRef} className="confetti-layer" aria-hidden="true" />;
}
