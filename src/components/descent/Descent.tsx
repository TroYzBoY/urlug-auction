"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import Link from "next/link";
import { BrandMark } from "@/components/site/BrandMark";
import { t } from "@/lib/copy";
import { Shaft } from "./Shaft";
import { Decode } from "./Decode";
import {
  descent,
  easeIn,
  easeOut,
  seg,
  useDescentFrame,
  useSceneRef,
  type DescentState,
} from "./useDescent";
import s from "./Descent.module.css";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DESCENT — the front door.
 *
 * You fall. The page is a shaft: daylight is above and recedes, the hall is
 * below and is dark, and every scene is one floor further down. The palette is
 * not themed — it is simply how much light reaches that depth.
 *
 * Two floors, named rather than numbered:
 *   Гудамж → Танхим
 *
 * The three between them (Үүд, Шат, Босго — the clocks, the rounds and the
 * hammer) were cut; the rules page carries the mechanics.
 *
 * Animation never re-renders React. One subscriber writes custom properties
 * onto the stage elements per frame, and the CSS module does the rest; the
 * component tree renders exactly once.
 * ─────────────────────────────────────────────────────────────────────────────
 */

/** Masked character roll — the connective typography of the whole piece. */
function Split({ text }: { text: string }) {
  return (
    <>
      {[...text].map((ch, i) => (
        <span key={i} className={s.ch}>
          <span className={s.chIn} style={{ "--i": i } as CSSProperties}>
            {ch === " " ? " " : ch}
          </span>
        </span>
      ))}
    </>
  );
}

export function Descent() {
  /*
   * Named rather than held in an array: `stage[1]` reads identically to a
   * human but not to `react-hooks/refs`, which cannot tell an index into a
   * list of ref OBJECTS from an access to a ref's `.current`.
   */
  const stage0 = useRef<HTMLDivElement | null>(null);
  const stage1 = useRef<HTMLDivElement | null>(null);

  const scene0 = useSceneRef(0);
  const scene1 = useSceneRef(1);

  /* Last progress written per scene. One of the two is parked at 0 or 1 at
     any moment, and rewriting its custom properties every frame invalidates
     style for that subtree sixty times a second to produce the identical
     result. */
  const lastT = useRef<number[]>([-1, -1]);

  /* The glitch writes onto its own few headings, not onto the root: a custom
     property changed on the root restyles every element in the descent, every
     frame the glitch runs. */
  const rootEl = useRef<HTMLDivElement | null>(null);
  const glitchEls = useRef<HTMLElement[]>([]);
  const glitchOn = useRef(false);
  /* The last handover fade written to the stages. */
  const lastHandoff = useRef(-1);

  useEffect(() => {
    const root = rootEl.current;
    if (!root) return;
    glitchEls.current = Array.from(
      root.querySelectorAll<HTMLElement>(`.${s.glitch}`),
    );
  }, []);

  /*
   * One loop, owned by the one component that needs it. Started in an effect
   * rather than at module scope so that navigating away to /lots actually
   * stops it — a module-level start leaves a rAF running for the rest of the
   * session, measuring a page that is no longer mounted.
   *
   * The scene refs register in effects declared above this one, and React
   * runs effects in declaration order, so geometry is already known by the
   * time `start()` measures. The frame subscriber below is primed on
   * subscribe, so it cannot miss the single emit of the reduced-motion path.
   */
  useEffect(() => {
    descent.start();
    return () => descent.stop();
  }, []);

  useDescentFrame((d: DescentState) => {
    /*
     * ── The handover ──
     *
     * Near each scene boundary the stages fade toward nothing and back, so
     * one scene's content dissolves into the ground and the next one's rises
     * out of it. The ground itself stays still. `burn` is already the right
     * curve — zero away from a boundary, full exactly where the incoming
     * stage pins, smooth in between — it just no longer drives a fog over the
     * page. Written to both stages, and only when it moves.
     */
    if (Math.abs(d.burn - lastHandoff.current) > 0.002) {
      lastHandoff.current = d.burn;
      const h = d.burn.toFixed(3);
      for (const st of [stage0, stage1]) {
        st.current?.style.setProperty("--handoff", h);
      }
    }

    /*
     * ── The glitch ──
     *
     * The headings split into cyan and purple and jump sideways. It peaks
     * halfway through each
     * dissolve, when the burn is at its most ragged, and only while the page
     * is moving — a reader who stops mid-dissolve gets a still screen. It
     * bursts once as the page opens. Nothing is written while it is idle, and
     * the reduced-motion path never sets a burn or a clock, so it never runs
     * there.
     */
    const b = d.burn;
    const intro = seg(d.t, 0.1, 0.25) * (1 - seg(d.t, 0.3, 0.9));
    const g = Math.max(4 * b * (1 - b) * Math.min(1, d.vel * 5), intro * 0.8);
    if (g > 0.02) {
      /* New offsets on roughly every third frame: a stepped jump reads as a
         bad signal, a smooth one as a wobble. */
      const jump = !glitchOn.current || Math.random() < 0.35;
      const gj = (Math.random() * 2 - 1).toFixed(2);
      for (const el of glitchEls.current) {
        if (!glitchOn.current) el.setAttribute("data-on", "");
        el.style.setProperty("--glitch", g.toFixed(3));
        if (jump) el.style.setProperty("--gj", gj);
      }
      glitchOn.current = true;
    } else if (glitchOn.current) {
      glitchOn.current = false;
      for (const el of glitchEls.current) el.removeAttribute("data-on");
    }

    /** True when this scene's progress moved enough to be worth restyling. */
    const moved = (i: number) => {
      if (Math.abs(d.scene[i] - lastT.current[i]) < 0.0004) return false;
      lastT.current[i] = d.scene[i];
      return true;
    };

    /* ── 01 · ГУДАМЖ — the monolith docks, then we fall through it ── */
    const s1 = stage0.current;
    if (s1 && moved(0)) {
      const t = d.scene[0];
      set(s1, {
        roll: -1.25 * t,
        fade: 1 - seg(t, 0, 0.45),
        lift: seg(t, 0, 0.5),
        lineFade: 1 - seg(t, 0.05, 0.5),
        portalScale: 1 + easeIn(t) * 6.5,
        portalFade: 1 - seg(t, 0.55, 0.95),
      });
    }

    /* ── 02 · ТАНХИМ — the door opens ── */
    const s5 = stage1.current;
    if (s5 && moved(1)) {
      const t = d.scene[1];
      set(s5, {
        door: easeOut(seg(t, 0, 0.6)),
        /* Out completely by the end of the scene. It used to keep a third of
           its light, and that wash then scrolled away with the stage and
           showed its bottom edge as a hard line across the epilogue. */
        doorFade: seg(t, 0, 0.2) * (1 - seg(t, 0.7, 1)),
        roll: 1.15 * (1 - easeOut(seg(t, 0.2, 0.62))),
        ledeFade: seg(t, 0.35, 0.62),
      });
    }
  });

  return (
    <div ref={rootEl} className={s.root}>
      <Shaft />
      <div className={s.vignette} aria-hidden />

      {/* The wordmark is a way out, not just a label — on the About page this
          landing has no navbar, so tapping the logo returns to the catalogue.
          Anchor nested inside the .float .mark box, the same shape as the jump
          link below, so `.float a` gives it the right opacity, hover glow and
          no underline. */}
      <div className={`${s.float} ${s.mark}`}>
        <Link href="/lots">
          <BrandMark height={22} eager />
          {t.brand.name}
        </Link>
      </div>
      <div className={`${s.float} ${s.jump}`}>
        <Link href="/lots">{t.nav.lots}</Link>
      </div>

      {/* ══ 01 · ГУДАМЖ ═══════════════════════════════════════════════════ */}
      <section ref={scene0} className={`${s.scene} ${s.s1}`}>
        <div ref={stage0} className={s.stage}>
          <svg className={s.portal} viewBox="0 0 100 100" aria-hidden>
            <rect x="6" y="6" width="88" height="88" strokeWidth="1" opacity=".22" />
            <rect x="17" y="17" width="66" height="66" strokeWidth="1" opacity=".16" />
            <rect x="28" y="28" width="44" height="44" strokeWidth="1" opacity=".11" />
            <rect x="39" y="39" width="22" height="22" strokeWidth="1" opacity=".07" />
          </svg>

          <div className={s.s1Wrap}>
            <div className={s.slate}>
              <span><Decode text={t.home.slatePlace} scene={0} /></span>
              <span><Decode text={t.home.slateEdition} scene={0} /></span>
              <span><Decode text={t.home.slateYear} scene={0} /></span>
            </div>
            {/* The logo over the name: the one full-size lockup on the site. */}
            <BrandMark height={112} eager className={s.heroMark} />
            <h1 className={`${s.wordmark} ${s.glitch}`}>
              <Split text={t.brand.name} />
            </h1>
            <p className={s.s1Line}>
              <b>{t.home.headline[0]}</b> {t.home.headline[1]}
            </p>
            <p className={s.s1Sub}>
              <Decode text={t.home.eyebrow} scene={0} duration={900} />
            </p>
          </div>

          <div className={s.cue}>
            <span>{t.descent.scrollCue}</span>
            <i />
          </div>
          <div className={s.floor}>
            <Decode text={t.descent.floors.street} scene={0} />
          </div>
        </div>
      </section>

      {/* ══ 02 · ТАНХИМ ═══════════════════════════════════════════════════ */}
      <section ref={scene1} className={`${s.scene} ${s.s5}`}>
        <div ref={stage1} className={s.stage}>
          <div className={s.door} aria-hidden>
            <i />
          </div>
          <div className={s.s5Wrap}>
            <p className={s.eyebrow}>
              <Decode text={t.descent.floors.hall} scene={1} />
            </p>
            <h2 className={s.glitch}>
              <Split text={t.descent.hallTitle} />
            </h2>
            <p className={s.s5Lede}>{t.descent.hallLede}</p>
          </div>
          <div className={s.floor}>
            <Decode text={t.descent.floors.hall} scene={1} />
          </div>
        </div>
      </section>

      {/* ══ epilogue — the one thing on this page that goes anywhere ═══════ */}
      <div className={s.epilogue}>
        <div className={s.enter}>
          <Link href="/lots">{t.descent.enter}</Link>
          <small>{t.home.pointNote}</small>
        </div>
      </div>

      {/*
        The dissolve into the page below. Rendered last so it paints over the
        final scene, and absolutely positioned at the bottom of the descent so
        it only exists there — see `.tail` in the stylesheet for why the shaft
        used to end at a visible line.
      */}
      <div className={s.tail} aria-hidden />
    </div>
  );
}

/** Writes a batch of custom properties onto a stage element. */
function set(el: HTMLElement, vars: Record<string, number>) {
  for (const k in vars) el.style.setProperty(`--${k}`, String(vars[k]));
}
