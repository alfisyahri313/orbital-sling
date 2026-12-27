# ORBITAL SLING — Roadmap

## Phase 1 — Kinetic Toy (Completed)
- Deterministic `120 Hz` orbital tether physics (`src/core/simulation.ts`)
- Launch sightline preview, bounce prediction, and live physics tuning panel (`T`)
- Core hub types (standard, capacitor, elastic), pinball bumpers, safe & hazard walls, shard combos, and kinetic pulse
- 2D HTML5 Canvas renderer and procedural Web Audio SFX (`src/audio/synth.ts`)
- Initial GitHub Pages deployment pipeline

## Phase 2 — 2.5D Polish, Map Editor, Progression & Test Suite (Completed)
- **Visuals & Audio:** 2.5D Three.js WebGL renderer with **Clay Cosmos** & **Neon Cyber** themes, procedural clay textures/sculpting, reactive synthwave BGM, and mobile portrait touch layout
- **Traversal & Level Design:** Mag-Rails with Overclock & Tether-Snap, Boost Rings, Prism targets (tether-slice & smash), Angular Speed Cap, Master Flow Path trajectory, and Recovery Beacon
- **Arenas:** Redesigned all 3 built-in arenas (**1 · Clay Orbit**, **2 · Mag-Rail Express**, **3 · Vortex Core**)
- **Map Editor:** Built-in blueprint designer with Flow Path tool, Catmull-Rom rails, Arc Shard Brush, undo/redo, JSON import/export, and custom arena library
- **Progression & Replays:** 3-star ratings, `S/A/B/C` grades, campaign completion summary, personal-best badges, and 15 Hz Ghost Drone recording/playback in both 2.5D and 2D renderers (`G`)
- **Onboarding UX:** Context-aware, toggleable gameplay hints (`H`)
- **Testing & Modularization:** Extracted `src/render/renderer3dHelpers.ts` and `src/editor/editorGeometry.ts`; added Vitest unit test suites for math, deterministic simulation, progression/ghosts, built-in arenas, and editor geometry

## Phase 3 — Campaign Expansion & Community Sharing (Planned)
- **World 2 & 3 Arenas:** Expand beyond the opening 3 arenas with progressive mechanics, split routes, and unlockable themes
- **Shareable Map Links & Codes:** Encode custom editor arenas into shareable URLs/codes alongside JSON import/export
- **Leaderboards & Challenge Ghosts:** Optional cloud-synced time/score leaderboards and downloadable target ghosts
- **Further Modularization:** Split remaining large render/editor modules (`renderer3d.ts` and `editor.ts`) into focused scene/tool submodules
- **Accessibility & Performance:** Reduced-motion / high-contrast options, WebGL chunk splitting (`manualChunks`), and automated browser smoke tests
