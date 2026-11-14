# Aerial Path — 3D Multi-Objective UAV Path Planning & Parallel Computing Lab

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.186-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)

**Aerial Path** is an interactive 3D autonomous drone path-planning laboratory set inside a procedurally generated urban voxel environment. It combines aerodynamic energy physics, 3D wind vector fields, obstacle proximity risk modeling, and multi-threaded Web Worker execution to benchmark **3D A\***, **Parallel Ant Colony Optimization (ACO)**, and **Tabular Q-Learning** in real time.

---

## ✨ Key Features

### 1. Procedural 3D Urban Environment
- **Seeded City Generation**: Deterministic Mulberry32 PRNG and 2D fractional Brownian motion (`fbm2D`) generate terrain, street layouts, and varied cityscapes (default `44 × 22 × 44` voxel grid at `12 m` horizontal and `6 m` vertical resolution per cell).
- **Districts & Architectural Archetypes**: Five urban districts (`financial`, `tech`, `residential`, `harbor`, `park`) populated with `stepped`, `tower`, `podium`, `warehouse`, and `terrace` buildings, helipads, and spires.
- **3D Risk Field**: Precomputed obstacle proximity risk field (`Float32Array`) and collision-free preset routes, plus interactive 3D start/end point picking.

### 2. Aerodynamic & Wind Physics Model
- **3D Wind Vector Field**: Altitude-dependent power-law boundary-layer wind shear combined with spatial urban canyon wake turbulence (`speed`, `directionDeg`, `turbulence`).
- **Quadcopter Energy Model**: Simulates a `2.4 kg` quadcopter at `11.5 m/s` nominal cruise speed, computing:
  - Ground velocity vs. airspeed vectors (headwind/tailwind effects)
  - Hover baseline power (`195 W`) and parasitic aerodynamic drag (`1.18 * airspeed²`)
  - Gravitational climb cost and descent recovery
  - Banking / turning angle deceleration and maneuver power penalties
  - Battery consumption (`Wh`) and remaining battery percentage checks against `batteryLimitWh`
- **Multi-Objective Cost Function**: Tune normalized weights in real time for **Distance**, **Energy Consumption**, and **Obstacle Proximity Risk**.

### 3. 3D Pathfinding & AI Algorithms (26-Connected Voxel Space)
All solvers operate on a collision-checked 3D voxel space (`isStepCollisionFree`) with anti-corner-clipping guards and share the same physical cost evaluator (`evaluateStepCost`):
- **3D A\* Search (`runAStar`)**: Deterministic optimal baseline using a `MinHeap` priority queue and an admissible 3D distance-and-energy heuristic.
- **Parallel Ant Colony Optimization (`runACOSubColony` / `runACO`)**: Dispatches independent sub-colonies across a Web Worker pool (`PathWorkerPool`), guided by a precomputed 3D BFS goal-distance potential field, pheromone trails, evaporation, and merged pheromone edge visualization (`finalizeACOMergedResult`).
- **Tabular Q-Learning (`runQLearning`)**: Reinforcement learning planner with potential-initialized state values, decaying ε-greedy exploration, terminal goal rewards, and greedy policy extraction.
- **Obstacle-Safe Path Smoothing (`smoothAndVerifyPath`)**: Continuous 3D line-of-sight smoothing (`isSegmentClear3D`) that preserves safety margins around buildings.

### 4. Real-Time 3D Visualization & Analytics
- **Three.js 3D Viewport**: Architectural concrete/travertine procedural textures, PBR lighting (`RoomEnvironment`), animated procedural quadcopter (`createProceduralDrone`), thermal energy-coded trajectory tubes (teal → amber → crimson), explored frontier voxels, pheromone edges, and wind field vectors.
- **Camera & Playback Controls**: `intro`, `chase`, `side`, `top`, and `orbit` camera modes, variable playback speed, `Space` to play/pause, and `H` to collapse/expand the control dock.
- **Analytics & Parallel Benchmark Modal**: Interactive `Recharts` visualizations across four tabs:
  1. **Energy & Flight Profile**: Power (`W`), cumulative energy (`Wh`), altitude, terrain clearance, headwind, and battery `%`.
  2. **Convergence Curves**: Iteration/episode cost progression.
  3. **Algorithm Comparison**: Side-by-side comparison of A\*, Parallel ACO, and Q-Learning.
  4. **Parallel Worker Benchmark**: Multi-worker speedup & parallel efficiency scaling (`1` to `8` Web Workers) and grid resolution scaling (`28×28×16` to `52×52×24`).

### 5. Technical Report
Includes a detailed LaTeX reference manual and compiled PDF covering the mathematical formulations, aerodynamics, and parallel computing architecture:
- [`aerial_path_technical_report.pdf`](./aerial_path_technical_report.pdf)
- [`aerial_path_technical_report.tex`](./aerial_path_technical_report.tex)

---

## 🛠️ Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Tailwind CSS v4, Motion, Lucide React |
| **3D Graphics** | Three.js (`OrbitControls`, `RoomEnvironment`, custom canvas textures & instanced meshes) |
| **State Management** | Zustand |
| **Parallelism** | Web Workers (`src/workers/workerPool.ts`, `src/workers/pathWorker.ts`) |
| **Charts & Telemetry** | Recharts |
| **Build Tooling** | Vite 8 |

---

## 📁 Project Structure

```text
├── aerial_path_technical_report.pdf   # Compiled technical & algorithmic manual
├── aerial_path_technical_report.tex   # LaTeX source for technical manual
├── index.html                         # App entry HTML & metadata
├── metadata.json                      # App manifest
├── package.json                       # Dependencies and npm scripts
├── tsconfig.json                      # TypeScript configuration
├── vite.config.ts                     # Vite & Tailwind CSS v4 configuration
└── src/
    ├── App.tsx                        # Main layout shell
    ├── main.tsx                       # React root mount
    ├── index.css                      # Global styles
    ├── components/
    │   ├── AnalyticsModal.tsx         # Telemetry, convergence, comparison & benchmark charts
    │   ├── ControlDock.tsx            # Mission, cost weights, wind & playback controls
    │   └── TopBar.tsx                 # Top navigation & primary recompute action
    ├── core/
    │   ├── algorithms.ts              # 3D A*, ACO sub-colonies, Q-Learning & path smoothing
    │   ├── algorithms.test.ts         # Node test suite for city, cost model & planners
    │   ├── cityGenerator.ts           # Seeded procedural 3D city, terrain & risk field
    │   ├── costModel.ts               # Wind field, quadcopter aerodynamics & telemetry
    │   └── types.ts                   # Core TypeScript types & interfaces
    ├── scene/
    │   ├── AerialScene.tsx            # Three.js renderer, city meshes, wind & path overlays
    │   └── DroneModel.ts              # Procedural 3D quadcopter rig & rotor animation
    ├── store/
    │   └── useLabStore.ts             # Zustand store managing simulation, UI & benchmarks
    └── workers/
        ├── pathWorker.ts              # Web Worker entrypoint for single & ACO tasks
        └── workerPool.ts              # Worker pool manager, parallel ACO & scaling benchmarks
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v18 or newer recommended)
- **npm** (or **bun**)

### Installation

```bash
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>
npm install
```

### Environment Variables (Optional)
If needed for local extensions, copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

### Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Type Checking & Production Build

```bash
# Type-check with TypeScript
npm run lint

# Build for production
npm run build

# Preview production build locally
npm run preview
```

---

## 🎮 Controls & Shortcuts

- **Click in 3D Scene** (with Start/End picker active): Set custom start or destination air coordinates.
- **Orbit / Pan / Zoom**: Drag and scroll in the Three.js viewport (automatically detaches follow cameras into `orbit` mode).
- **`Space`**: Play / Pause drone flight simulation along the computed trajectory.
- **`H`**: Toggle Cinema / Zen mode (collapse or expand the control dock).
