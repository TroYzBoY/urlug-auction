"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "@/lib/copy";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ROOM'S SIGNALS: the final-seconds alarm, the winner reveal, and the buzz.
 *
 * All three sit OUTSIDE the console. The room's own elements carry a standing
 * rule — nothing that moves, scales or blurs the price, the clocks or the bid
 * button — so these are separate layers over the page, portalled to <body>,
 * pointer-events off, animating opacity (the alarm) or a layer of their own
 * (the reveal). The reveal only ever opens once pressing has stopped, so there
 * is no bid button left for it to cover.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * The screen's edges glow and pulse in the rust of the hot clock while the bid
 * clock is in its final seconds. Opacity only, and under reduced motion the
 * pulse is cut by the global block, leaving a steady glow.
 */
export function EdgeAlarm({ on }: { on: boolean }) {
  /* `on` can only become true after the countdown has started on the client,
     so the server and the hydrating render agree on rendering nothing. */
  if (!on || typeof document === "undefined") return null;
  return createPortal(
    <div aria-hidden className="room-alarm" />,
    document.body,
  );
}

/** A short vibration, where the device has one. Android does; iOS Safari has
    no Vibration API, so there it is silently nothing. */
export function buzz(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(pattern);
    }
  } catch {
    /* A blocked vibration is never worth an error in the room. */
  }
}

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds this spark lives. */
  life: number;
  /** Seconds it has lived. */
  age: number;
  size: number;
  glow: HTMLCanvasElement;
};

const COLORS = [
  "71,234,255",
  "131,56,255",
  "186,149,255",
  "243,245,255",
  "162,245,255",
];
/* Radius of a glow sprite, in CSS px. A spark is drawn at a fraction of it. */
const GLOW = 12;

/** How long the winner's name stays up once it has arrived. */
export const REVEAL_MS = 5_000;
/** The fade at the end of it. Matches `.winner-reveal.is-leaving`. */
const REVEAL_FADE_MS = 450;

/**
 * One soft dot of light per colour, drawn once. Every spark is then a single
 * `drawImage` of its colour's sprite — a live `shadowBlur` per spark per frame
 * is the most expensive thing 2D canvas does, and on a phone without much GPU
 * it turns sparks into a few stuttering frames.
 */
function glowSprite(rgb: string, dpr: number) {
  const c = document.createElement("canvas");
  c.width = c.height = GLOW * 2 * dpr;
  const g = c.getContext("2d")!;
  const r = GLOW * dpr;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.18, `rgba(${rgb},1)`);
  grad.addColorStop(0.45, `rgba(${rgb},0.35)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WINNER, ANNOUNCED
 *
 * Opens the moment the last clock reaches zero on this screen — "Ялагч" with
 * the name still to come — and takes the name as soon as the server's result
 * lands, usually well under a second later. The name then holds for five
 * seconds with small sparks rising around it, fades, and is gone; the result
 * panel underneath says the same thing from then on.
 *
 * Everyone in the room sees it, not only the winner, and it reads the same
 * whoever the lot went to: a winner, a name. The winner's own screen adds a
 * line of congratulations and a few more sparks.
 *
 * Under reduced motion the sparks are not drawn and the fades are cut by the
 * global block; the card itself, which was always the content, stays up for
 * the same five seconds.
 * ─────────────────────────────────────────────────────────────────────────────
 */
export function WinnerReveal({
  name,
  isYou,
  onDone,
}: {
  /** null until the server has named the winner. */
  name: string | null;
  /** The viewer is the winner. */
  isYou: boolean;
  /** Called once the name has been up for its five seconds and faded. Stable. */
  onDone: () => void;
}) {
  const named = name !== null;
  const [leaving, setLeaving] = useState(false);

  /* The five seconds run from the name, not from the clock reaching zero: the
     wait for the server is not time anyone got to read it. */
  useEffect(() => {
    if (!named) return;
    const hold = setTimeout(() => setLeaving(true), REVEAL_MS);
    const end = setTimeout(onDone, REVEAL_MS + REVEAL_FADE_MS);
    return () => {
      clearTimeout(hold);
      clearTimeout(end);
    };
  }, [named, onDone]);

  /* Only ever mounted after something changed on this screen, never on the
     first render, so there is always a document to portal into. */
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      role="status"
      aria-live="assertive"
      className={`winner-reveal ${leaving ? "is-leaving" : ""}`}
    >
      <div className="winner-reveal-card">
        {named && <RevealSparks dense={isYou} />}
        <p className="eyebrow text-flare text-xs tracking-[0.3em]">
          {t.room.winner}
        </p>
        {named ? (
          <p
            key="name"
            data-numerals
            className="winner-reveal-name display text-ink mt-3 text-[clamp(2rem,9vw,3.5rem)] leading-[1.05]"
          >
            {name}
          </p>
        ) : (
          <p className="text-muted mt-4 flex items-center justify-center gap-1.5 text-sm">
            <span className="winner-reveal-dot" />
            <span className="winner-reveal-dot [animation-delay:0.15s]" />
            <span className="winner-reveal-dot [animation-delay:0.3s]" />
            <span className="sr-only">{t.room.revealPending}</span>
          </p>
        )}
        {named && isYou && (
          <p className="text-flare mt-3 text-sm font-medium">
            {t.room.revealYou}
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * The little sparks around the name: a small pop when it lands, then a light,
 * steady rise from around the card for as long as it is up. Its own canvas,
 * behind the card's text, sized to the card and the margin around it.
 */
function RevealSparks({ dense }: { dense: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  /* Decided on the first render: this only mounts in the browser. */
  const [still] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    if (still) return;
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const box = cv.getBoundingClientRect();
    const w = box.width;
    const h = box.height;
    cv.width = w * dpr;
    cv.height = h * dpr;
    ctx.scale(dpr, dpr);

    const glows = COLORS.map((rgb) => glowSprite(rgb, dpr));
    const pick = () => glows[(Math.random() * glows.length) | 0]!;
    const cx = w / 2;
    const cy = h / 2;
    /* The card's size within the canvas: see .winner-reveal-sparks. */
    const cardW = w / 1.6;
    const cardH = h / 2.2;
    const sparks: Spark[] = [];

    /* The pop: outward from the name, fast, short-lived. */
    const pop = dense ? 56 : 32;
    for (let i = 0; i < pop; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 90 + Math.random() * 170;
      sparks.push({
        x: cx + Math.cos(a) * cardW * 0.18,
        y: cy + Math.sin(a) * cardH * 0.18,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7 - 30,
        life: 0.7 + Math.random() * 0.6,
        age: 0,
        size: 0.35 + Math.random() * 0.45,
        glow: pick(),
      });
    }

    /* The rise: from a point on the card's edge, drifting up and out. */
    const spawn = () => {
      const side = Math.random();
      const x =
        side < 0.5
          ? cx + (Math.random() - 0.5) * cardW
          : cx + (side < 0.75 ? -1 : 1) * cardW * 0.5;
      const y =
        side < 0.5
          ? cy + (Math.random() < 0.6 ? -1 : 1) * cardH * 0.5
          : cy + (Math.random() - 0.5) * cardH;
      sparks.push({
        x,
        y,
        vx: (x - cx) * (0.15 + Math.random() * 0.25),
        vy: -(25 + Math.random() * 45),
        life: 0.9 + Math.random() * 0.9,
        age: 0,
        size: 0.3 + Math.random() * 0.4,
        glow: pick(),
      });
    };
    const perSecond = dense ? 34 : 20;
    /* Stops rising early enough for the last ones to be gone by the fade. */
    const emitUntil = (REVEAL_MS - 900) / 1000;

    const start = performance.now();
    let last = start;
    let owed = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      const elapsed = (now - start) / 1000;
      last = now;

      if (elapsed < emitUntil) {
        owed += perSecond * dt;
        for (; owed >= 1; owed--) spawn();
      }

      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]!;
        s.age += dt;
        if (s.age >= s.life) {
          sparks.splice(i, 1);
          continue;
        }
        s.vx *= 0.97;
        s.vy = s.vy * 0.97 - 6 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const k = s.age / s.life;
        /* In quickly, out slowly, and a little flicker while alive. */
        const alpha =
          Math.min(1, k * 8) * (1 - k) * (0.75 + Math.random() * 0.25);
        const r = GLOW * s.size;
        ctx.globalAlpha = alpha;
        ctx.drawImage(s.glow, s.x - r, s.y - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      if (elapsed < emitUntil || sparks.length > 0) {
        raf = requestAnimationFrame(frame);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [still, dense]);

  if (still) return null;
  return <canvas ref={ref} aria-hidden className="winner-reveal-sparks" />;
}
