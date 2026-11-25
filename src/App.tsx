/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useState } from 'react';
import { AnalyticsModal } from './components/AnalyticsModal.tsx';
import { ControlDock } from './components/ControlDock.tsx';
import { TopBar } from './components/TopBar.tsx';
import { AerialPathSplash } from './components/AerialPathSplash.tsx';
import { AerialScene } from './scene/AerialScene.tsx';
import { useLabStore } from './store/useLabStore.ts';

export default function App() {
  // ?autostart=1 (used by automated tests) skips the logo splash entirely.
  const skipSplash =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';
  const [splashDone, setSplashDone] = useState(skipSplash);
  const setIntroHold = useLabStore((s) => s.setIntroHold);

  // When the splash fades out, release the held 3D intro flyover so the
  // sequence reads: animated logo → city flyover → chase camera.
  const handleSplashFinish = useCallback(() => {
    setSplashDone(true);
    setIntroHold(false);
  }, [setIntroHold]);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-surface-2 select-none">
      {/* Full-bleed 3D WebGL Scene (preloads behind the splash) */}
      <AerialScene />

      {/* Subtle architectural vignette framing (pointer-events-none) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(245,247,249,0) 64%, rgba(15,23,42,0.10) 100%)',
        }}
      />

      {/* 3-Zone Top Navigation Bar */}
      <TopBar />

      {/* Live Analytics & Parallel Worker Benchmark Drawer */}
      <AnalyticsModal />

      {/* Collapsible Bottom Mission Control Dock */}
      <ControlDock />

      {/* Animated logo splash — the site's starting scene */}
      {!splashDone && <AerialPathSplash onFinish={handleSplashFinish} />}
    </main>
  );
}
