# ORBITAL SLING

A modernized *StarDrone*-inspired **2.5D Clay Cosmos orbital slingshot arcade game** built with **TypeScript, Vite, Three.js, and HTML5 Canvas**, featuring hand-sculpted 3D Clay Star collectibles, consistent-radius hub orbiting, hub-locked orbit camera, Magnet Pickups, procedurally validated arenas, Mag-Rails, 3-Star Progression, Personal-Best Ghost Replays, an illustrated Field Guide, Settings, and a hidden Developer Map Editor.

## Quick Start

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

## Features

- **Strict 2.5D Clay Cosmos Presentation:** Powered by Three.js WebGL with sculpted matte plasticine aesthetics, 14 fps stop-motion idle feel, puffy clay cloud trails, blobby clay splats, and chunky **3D beveled Clay Star** collectibles with glowing halos (2D canvas retained strictly as a silent fallback if WebGL is unavailable).
- **Start Menu, Level Select & Illustrated Field Guide:** Launch straight into the game with **`START GAME`**, browse campaign progress in **`LEVEL SELECT`**, and inspect every mechanic & component with real sprite images and diagrams in the **`GAME GUIDE`**.
- **Consistent Orbit Radius & Hub-Locked Camera:** Latching onto any hub smoothly locks your drone onto the hub's sweet-spot `orbitRadius` (rendered as a subtle track ring and auto-detected from nearby shards if omitted) while locking the camera squarely onto the hub so orbits are crisp and never disorienting.
- **Built-in Player Magnet & Magnet Pickups:** Your drone passively attracts nearby stars (`105 px`, widening to `185 px` on the final 3 stars), and collecting floating **Magnet Pickups** triggers an 8-second **`290 px` magnetic field** that sweeps entire arcs into your hull.
- **3 Procedurally Built, Rule-Validated Arenas** ([`MAP_DESIGN_RULES.md`](MAP_DESIGN_RULES.md)):
  1. **1 · Solar Cradle** (`Clay Cosmos`) — Welcoming Figure-8 circuit with zero hazards, intro Mag-Rail, central Capacitor, Magnet Pickups, and tether-slice Prisms
  2. **2 · Slipstream Foundry** (`Clay Cosmos`) — High-speed twin Elastic Hub relay connected by chained Mag-Rail expressways, Magnet Pickups, and Hyper Boost Rings
  3. **3 · Nebula Crucible** (`Clay Cosmos`) — High-tempo gauntlet with spike-guarded outer corner chamfers, twin spline rails, Magnet Pickups, and a 3-prism Capacitor Core
- **3-Star Progression & Ghost Replays:** Local personal-best tracking (`bestScore`, `bestTimeSec`, `bestStars`, `S/A/B/C` grades, campaign completion) plus 15 Hz personal-best Ghost recording and playback.
- **Settings & Hidden Developer Mode:** Toggle Ghost, Contextual Hints, BGM, and Master Audio from **`SETTINGS`**. Developer tools (**Map Editor** & **Live Physics Tuning**) are hidden by default for players.
- **Procedural Audio & Mobile Touch:** Zero-asset Web Audio SFX, speed/combo-reactive synthwave BGM, and dedicated multi-touch secondary action button for mobile portrait & landscape.

## Controls

| Action | Input |
| --- | --- |
| **Launch / Tether & Rail-Snap** | Hold `Left Click` or `Space` |
| **Reel-In (tethered) / Overclock (rail) / Kinetic Pulse (free-fly)** | `Right Click`, `Shift`, or Touch Action Button |
| **Open / Close Game Guide** | `I` |
| **Open / Close Level Select** | `L` |
| **Open / Close Settings** | `Esc` |
| **Instant Restart** | `R` |
| **Toggle Ghost / Hints / BGM / Mute** | `G` / `H` / `B` / `M` (also in Settings) |
| **Switch Arenas** | `1`–`9` |

### Developer Mode (Hidden)

To unlock the **Map Editor** (`E`) and **Live Physics Tuning** (`T`) inside Settings:
- Visit the app with `?dev=1`, **or**
- Press `Ctrl+Shift+D`, **or**
- Click the version label at the bottom of **Settings** 5 times.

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

- `src/main.ts` — App bootstrap, Title Screen, Level Select, Field Guide, Settings, hidden Developer Mode, and fixed-timestep loop
- `src/core/math.ts` — 2D vector, segment collision, reflection, and raycast utilities
- `src/core/types.ts` — Shared entity (`Hub.orbitRadius`, `TetherState.targetRadius`, `MagnetPickup`), arena, tuning, and callback schemas
- `src/core/progression.ts` — 3-star evaluation, `S/A/B/C` grading, ghost interpolation/downsampling, and `localStorage` persistence
- `src/core/simulation.ts` — Deterministic `120 Hz` physics loop, consistent-radius tether solver, hub-locked camera, magnet field, rail solver, recovery beacon, and ghost recording
- `src/levels/arenaRules.ts` — Procedural map-design constants, station/rail/magnet builders, and `validateArenaRules` verifier
- `src/levels/arenas.ts` — The 3 rule-validated arenas (`Solar Cradle`, `Slipstream Foundry`, `Nebula Crucible`)
- `src/themes/themes.ts` — `Clay Cosmos` lighting, surface, and palette specification
- `src/render/renderer3d.ts` — Three.js 2.5D Clay Cosmos renderer (diorama, clay stars, hub orbit tracks, clay puffs & splats, magnets, ghost drone)
- `src/render/renderer3dHelpers.ts` — Extracted procedural texture, chevron, Clay Star, sculpting, and disposal helpers
- `src/render/renderer.ts` — Silent 2D canvas fallback renderer (used only if WebGL is unavailable)
- `src/editor/editor.ts` & `src/editor/editorGeometry.ts` & `src/editor/storage.ts` — Hidden developer Map Editor
- `src/audio/synth.ts` & `src/audio/music.ts` — Procedural Web Audio API SFX and reactive BGM
- `*.test.ts` — Vitest suites covering math, physics, consistent orbit locking, progression/ghosts, procedural arena rules, and editor geometry
