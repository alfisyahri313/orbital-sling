# ORBITAL SLING — Phase 1 Kinetic Toy

A modernized *StarDrone*-inspired orbital slingshot arcade prototype built with **TypeScript, Vite, and HTML5 Canvas**.

## Quick Start

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`).

## Controls

- **Launch / Tether & Orbit:** Hold `Left Click` or `Space`
- **Reel-In (while tethered):** Hold `Right Click` or `Shift` to shorten the tether and accelerate spin
- **Kinetic Pulse (while free-flying):** Tap `Right Click` or `Shift` for a shockwave that vacuums nearby shards and stabilizes speed
- **Switch Test Arenas:** `1`, `2`, `3`
- **Instant Restart:** `R`
- **Live Physics Tuning Panel:** `T`
- **Toggle Synth Audio:** `M`

## Architecture

- `src/core/math.ts` — 2D vector, segment collision, and raycast utilities
- `src/core/types.ts` — Strongly typed entities, tuning parameters, and arena schemas
- `src/core/simulation.ts` — Fixed-timestep (`120 Hz`) deterministic tether solver and physics loop
- `src/levels/arenas.ts` — Three Phase 1 Kinetic Toy arenas (Slingshot Park, Pinball Gauntlet, Star Loop)
- `src/render/renderer.ts` — Crisp Neon Cyber-Vector canvas renderer, bounce sightline, and minimap
- `src/audio/synth.ts` — Zero-asset procedural Web Audio API sound effects
