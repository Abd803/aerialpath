/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AnalyticsModal } from './components/AnalyticsModal.tsx';
import { ControlDock } from './components/ControlDock.tsx';
import { TopBar } from './components/TopBar.tsx';
import { AerialScene } from './scene/AerialScene.tsx';

export default function App() {
  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#f2ede4] select-none">
      {/* Full-bleed 3D WebGL Scene */}
      <AerialScene />

      {/* Subtle architectural vignette framing (pointer-events-none) */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-10"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(242,237,228,0) 64%, rgba(28,25,23,0.12) 100%)',
        }}
      />

      {/* 3-Zone Top Navigation Bar */}
      <TopBar />

      {/* Live Analytics & Parallel Worker Benchmark Drawer */}
      <AnalyticsModal />

      {/* Collapsible Bottom Mission Control Dock */}
      <ControlDock />
    </main>
  );
}
