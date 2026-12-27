# ORBITAL SLING

A modernized *StarDrone*-inspired **2.5D orbital slingshot arcade game** built with **TypeScript, Vite, Three.js, and HTML5 Canvas**, featuring dual **Clay Cosmos** & **Neon Cyber** themes, Mag-Rails, a built-in Map Editor, 3-Star Progression, Personal-Best Ghost Replays, and procedural Web Audio.

## Quick Start

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

## Features

- **Dual Renderers & Themes:** Switch live between **2.5D WebGL** (`Three.js`) and **2D Canvas**, and toggle between **Clay Cosmos** (hand-sculpted plasticine aesthetic with 14 fps stop-motion idle feel) and **Neon Cyber**.
- **3 Redesigned Arenas:**
  1. **1 · Clay Orbit** — Grand Figure-8 clay roller-coaster with central capacitor and tether-slice prisms
  2. **2 · Mag-Rail Express** — High-speed multi-rail spline circuit with overclock launches and tether-snaps
  3. **3 · Vortex Core** — High-tempo pinball core with elastic/capacitor hubs and hazard walls
- **Deep Kinetic Mechanics:** Deterministic `120 Hz` tether physics, Angular Speed Cap, Reel-In acceleration, Apex Surge boosts, Capacitor & Elastic hubs, Mag-Rails with Overclock & Tether-Snap, Boost Rings, Prism shattering & tether-slicing, Kinetic Pulse shard vacuum, Master Flow Path trajectory, and Recovery Beacon.
- **3-Star Progression & Ghost Replays:** Local personal-best tracking (`bestScore`, `bestTimeSec`, `bestStars`, `S/A/B/C` grades, campaign completion) plus 15 Hz personal-best Ghost recording and playback in both 2.5D and 2D renderers.
- **Contextual Onboarding Hints:** Non-blocking, context-aware tips for launch, hub latching, reel-in/apex release, rail overclocking/tether-snap, kinetic pulse, and off-track recovery (toggleable with `H`).
- **Built-in Map Editor:** Visual blueprint editor with Flow Path sketching, Catmull-Rom Mag-Rails, Arc Shard Brush, Safe/Spike walls, Boost Rings, Prisms, hubs, undo/redo, JSON import/export, and `localStorage` persistence.
- **Procedural Audio & Mobile Touch:** Zero-asset Web Audio SFX, speed/combo-reactive synthwave BGM, and dedicated multi-touch secondary action button for mobile portrait & landscape.

## Controls

| Action | Input |
| --- | --- |
| **Launch / Tether & Rail-Snap** | Hold `Left Click` or `Space` |
| **Reel-In (tethered) / Overclock (rail) / Kinetic Pulse (free-fly)** | `Right Click`, `Shift`, or Touch Action Button |
| **Switch Visual Theme (Clay / Neon)** | `C` |
| **Open / Close Map Editor** | `E` |
| **Toggle 2.5D / 2D Renderer** | `V` |
| **Toggle Personal-Best Ghost** | `G` |
| **Toggle Contextual Hints** | `H` |
| **Toggle Reactive BGM** | `B` |
| **Mute / Unmute All Audio** | `M` |
| **Live Physics Tuning Panel** | `T` |
| **Instant Restart** | `R` |
| **Switch Arenas** | `1`–`9` |

## Scripts

```bash
npm run dev        # Start Vite dev server
npm run build      # Typecheck and build production bundle to dist/
npm run preview    # Preview production bundle locally
npm run typecheck  # Run TypeScript compiler checks (noEmit)
npm test           # Run Vitest unit test suite
npm run test:watch # Run Vitest in watch mode
```

## Architecture

- `src/main.ts` — App bootstrap, input routing, HUD, campaign UI, ghost/hint toggles, and fixed-timestep loop
- `src/core/math.ts` — 2D vector, segment collision, reflection, and raycast utilities
- `src/core/types.ts` — Shared entity, arena, tuning, and simulation callback schemas
- `src/core/progression.ts` — 3-star evaluation, `S/A/B/C` grading, ghost interpolation/downsampling, and `localStorage` persistence
- `src/core/simulation.ts` — Deterministic `120 Hz` physics loop, tether/rail solvers, recovery beacon, and ghost recording
- `src/levels/arenas.ts` — Built-in arena definitions (`Clay Orbit`, `Mag-Rail Express`, `Vortex Core`)
- `src/themes/themes.ts` — `Clay Cosmos` and `Neon Cyber` lighting, surface, and palette specifications
- `src/render/renderer3d.ts` — Three.js 2.5D renderer (clay diorama, neon grids, trails, ghost drone, particles)
- `src/render/renderer3dHelpers.ts` — Extracted procedural texture, chevron, sculpting, and disposal helpers
- `src/render/renderer.ts` — HTML5 2D Canvas renderer fallback, ghost drone, bounce sightline, and minimap
- `src/render/assetLoader.ts` — Backdrop and SVG sprite preloader
- `src/editor/editor.ts` — Built-in interactive level editor and inspector
- `src/editor/editorGeometry.ts` — Extracted editor tool metadata, constants, and Catmull-Rom/polyline helpers
- `src/editor/storage.ts` — Custom arena normalization, JSON import/export, and `localStorage` library
- `src/audio/synth.ts` & `src/audio/music.ts` — Procedural Web Audio API SFX and reactive BGM
- `*.test.ts` — Vitest unit tests covering math, deterministic simulation, progression/ghosts, built-in arenas, and editor geometry
