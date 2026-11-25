/**
 * AerialPath logo splash — the site's starting scene.
 *
 * Runs the bundled GSAP intro animation (public/aerialpath-intro.js, derived
 * from "AerialPath intro animation.html" with the Replay / Dark-background
 * buttons removed). The overlay pops in with a splash fade, plays the logo
 * sequence once, holds the finished logo briefly, then fades out and notifies
 * the app so the 3D intro flyover can begin.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import './AerialPathSplash.css';

interface IntroHandle {
  timeline: { eventCallback: (type: string, cb?: () => void) => unknown };
  replay: () => void;
  destroy: () => void;
}

declare global {
  interface Window {
    AerialPathIntro?: (
      el: HTMLElement,
      opts?: { theme?: 'light' | 'dark'; idle?: boolean; speed?: number }
    ) => Promise<IntroHandle | undefined>;
  }
}

let introScriptPromise: Promise<void> | null = null;

/** Loads the GSAP intro bundle once. */
function loadIntroScript(): Promise<void> {
  if (!introScriptPromise) {
    introScriptPromise = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script');
      el.src = '/aerialpath-intro.js';
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => reject(new Error('Failed to load aerialpath-intro.js'));
      document.head.appendChild(el);
    });
  }
  return introScriptPromise;
}

export const AerialPathSplash: React.FC<{ onFinish: () => void }> = ({ onFinish }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const introRef = useRef<IntroHandle | null>(null);
  const finishedRef = useRef(false);
  const [leaving, setLeaving] = useState(false);

  const leave = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setLeaving(true);
    window.setTimeout(() => onFinish(), 650); // matches the CSS fade-out
  }, [onFinish]);

  useEffect(() => {
    let cancelled = false;
    let holdTimer = 0;

    loadIntroScript()
      .then(() => {
        if (cancelled || !stageRef.current || !window.AerialPathIntro) {
          if (!cancelled && !window.AerialPathIntro) leave();
          return;
        }
        window
          .AerialPathIntro(stageRef.current, { theme: 'light' })
          .then((intro) => {
            if (cancelled) {
              intro?.destroy();
              return;
            }
            introRef.current = intro ?? null;
            const tl = intro?.timeline;
            try {
              // The logo sequence ends ~6.1s in; hold the finished logo a
              // little longer before fading (total ≈ 10 s on screen).
              tl?.eventCallback('onComplete', () => {
                if (!finishedRef.current) holdTimer = window.setTimeout(leave, 3500);
              });
              // Windows Server / "show animations off" reports
              // prefers-reduced-motion: reduce, which makes the bundle jump
              // straight to the final frame. The splash is the product's
              // opening scene, so force full playback regardless.
              const anyTl = tl as unknown as {
                progress: () => number;
                restart: (includeDelay?: boolean) => unknown;
              } | null;
              if (anyTl && anyTl.progress() >= 1) {
                anyTl.restart(true);
              }
            } catch {
              /* fallback timer below still dismisses the splash */
            }
          })
          .catch(() => leave());
      })
      .catch(() => leave());

    // Safety net: never trap the user behind the splash (~12.5 s worst case).
    const fallbackTimer = window.setTimeout(leave, 12500);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') leave();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      cancelled = true;
      window.clearTimeout(fallbackTimer);
      window.clearTimeout(holdTimer);
      window.removeEventListener('keydown', onKey);
      introRef.current?.destroy();
    };
  }, [leave]);

  return (
    <div
      className={`ap-splash${leaving ? ' ap-splash--leaving' : ''}`}
      onClick={leave}
      role="presentation"
    >
      <div className="ap-splash__stage" ref={stageRef} />
      <button type="button" className="ap-splash__skip" onClick={leave}>
        Skip
      </button>
    </div>
  );
};

export default AerialPathSplash;
