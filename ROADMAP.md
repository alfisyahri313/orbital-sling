# ORBITAL SLING — Roadmap

## Phase 1 — Kinetic Toy (Completed)
- Deterministic `120 Hz` orbital tether physics (`src/core/simulation.ts`)
- Launch sightline preview, bounce prediction, and live physics tuning panel
- Core hub types (standard, capacitor, elastic), pinball bumpers, safe & hazard walls, shard combos, and kinetic pulse
- Procedural Web Audio SFX (`src/audio/synth.ts`) and initial GitHub Pages pipeline

## Phase 2 — 2.5D Polish, Player Shell, Procedural Arenas & Test Suite (Completed)
- **Strict 2.5D Clay Cosmos Presentation:** Three.js WebGL renderer with sculpted **Clay Cosmos** theme, chunky 3D beveled Clay Star collectibles, subtle hub sweet-spot orbit rings, reactive synthwave BGM, and mobile portrait touch layout
- **Player Shell & UX:** Full Title/Start Screen (`START GAME`), Level Select modal, comprehensive in-game **Field Guide** explaining every component & mechanic, and clean **Settings** modal
- **Hidden Developer Mode:** Map Editor (`E`) and Live Physics Tuning (`T`) gated behind `?dev=1`, `Ctrl+Shift+D`, or 5× clicking the version label in Settings
- **Consistent Orbit Radius:** Hubs lock tethered drones onto a consistent sweet-spot `orbitRadius` matching item arcs (explicit or auto-detected from nearby shards)
- **Procedural Map Design Rules:** Created `src/levels/arenaRules.ts` and `MAP_DESIGN_RULES.md`; deleted the old 3 maps and recreated **1 · Solar Cradle**, **2 · Slipstream Foundry**, and **3 · Nebula Crucible** with zero rule violations
- **Progression & Replays:** 3-star ratings, `S/A/B/C` grades, campaign completion summary, personal-best badges, and 15 Hz Ghost Drone recording/playback
- **Testing & Modularization:** Extracted `src/render/renderer3dHelpers.ts` and `src/editor/editorGeometry.ts`; added Vitest test suites verifying math, physics, consistent orbit locking, progression/ghosts, procedural arena validation, and editor geometry

## Phase 3 — Campaign Expansion & Community Sharing (Planned)
- **World 2 & 3 Arenas:** Expand beyond the opening 3 arenas using `arenaRules.ts` with progressive mechanics and split routes
- **Shareable Map Links & Codes:** Encode custom editor arenas into shareable URLs/codes alongside JSON import/export
- **Leaderboards & Challenge Ghosts:** Optional cloud-synced time/score leaderboards and downloadable target ghosts
- **Further Modularization:** Split remaining large render/editor modules (`renderer3d.ts` and `editor.ts`) into focused scene/tool submodules
- **Accessibility & Performance:** Reduced-motion / high-contrast options, WebGL chunk splitting (`manualChunks`), and automated browser smoke tests
