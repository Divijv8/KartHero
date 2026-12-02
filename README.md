# 🏎️ KartHero

An online multiplayer kart racing game for friends, with 2–3 tracks. You play it in a phone or laptop browser: no app and no signup. Create a room, share the code, and race.

**Status:** single player and online multiplayer are built. Multiplayer is waiting on a test between real devices. This file is also the plan: work through the [build order](#build-order) one step at a time, and tick steps off as they're done.

## Screenshots

![Start menu: pick a map, kart and flag](docs/screenshots/menu.png)

| | |
|---|---|
| ![Frostpeak Pass](docs/screenshots/frostpeak.png) | ![Skyline Ribbon](docs/screenshots/skyline.png) |
| **Frostpeak Pass:** snowy mountain climb | **Skyline Ribbon:** a road in the clouds |
| ![Redrock Canyon](docs/screenshots/redrock.png) | ![Neon City](docs/screenshots/neon.png) |
| **Redrock Canyon:** dips, crests and jumps | **Neon City:** tight corners at night |

## Run it

```
npm install
npm run dev     # then open the address it prints
npm test        # physics, track and lap tests
```

Arrows or WASD to drive, Space to use an item, E or Tab to swap between your two held items, Shift or X for the handbrake, Q to look back, R to reset, Esc for the menu, M to mute, T for live tuning sliders. Gamepads and touch work too.

| File | What it does |
|---|---|
| `public/js/shared/tracks.js`, `karts.js` | Every map's layout; every kart's stats |
| `public/js/themes.js` | How each map looks |
| `public/js/shared/` | Track geometry, kart physics, laps. No rendering, so the server and bots can reuse it. |
| `public/js/itemView.js` | Draws pods, rockets, mines, oil, shields and explosions |
| `public/js/hud.js` | Position, item, minimap, results |
| `public/js/world.js` | Draws the road, walls and scenery from the track data |
| `public/js/kartModel.js` | The kart and driver, built in code |
| `public/js/kartView.js` | Kart movement, sparks, smoke, skid marks, wind |
| `public/js/flags.js` | Mascots and the waving flag |
| `public/js/sound.js` | Engine, tyres, impacts and generated effects |
| `public/js/main.js` | Scene, camera, HUD, game loop |
| `public/js/input.js`, `tuning.js` | Controls; tuning panel |
| `scripts/vendor.js` | Rebundles Three.js (`npm run vendor`) |

---

## Starting point: reuse Go Fish

The game builds on [`../Go-Fish`](../Go-Fish), which already has a working multiplayer setup on Cloudflare's free plan.

| Reuse from Go Fish | How |
|---|---|
| Worker + one Durable Object per room ([`src/worker.js`](../Go-Fish/src/worker.js), [`src/room.js`](../Go-Fish/src/room.js)) | Same pattern; rename the class `GameRoom` → `RaceRoom` |
| 4-letter room codes and invite links | Copy as is |
| WebSocket reconnects, pings, waking up when the tab comes back ([`public/js/net.js`](../Go-Fish/public/js/net.js)) | Copy almost unchanged |
| Lobby: host starts, voting, quick chat, taking a seat back after a reconnect | Vote on the **track** instead of the win mode |
| Sound generated in the browser, animation/reduce-motion settings, results screen | Same approach |
| No framework, no build step | Keep it; load Three.js through an import map |
| `wrangler.jsonc`, `node --test` tests | Same setup |

## What's new compared with Go Fish

1. **Updates many times a second instead of once per move.** Each player sends position, speed and heading about **15–20 times a second**. The room stays awake during a race instead of sleeping between moves.
2. **3D rendering and kart physics:** Three.js with an arcade kart controller (custom; follows the road's height, slope and bank, with jumps; not realistic wheel physics). Making the driving feel good is the biggest job.
3. **Smoothing other players' movement:** draw other karts about 100 ms in the past and interpolate between their last two updates so they don't jitter.

## Tech choices

- **Rendering:** Three.js (MIT), loaded through an import map. About 180 KB gzipped, before the model loader.
- **Karts:** [Kenney Car Kit](https://kenney.nl/assets/car-kit) (CC0).
- **Tracks and scenery:** [Kenney Racing Kit](https://www.kenney.nl/assets/racing-kit) (CC0).
- **Extra models and sounds:** [Kenney Starter Kit Racing](https://github.com/KenneyNL/Starter-Kit-Racing) (assets CC0, code MIT). Its Godot code is not used.
- **Driving:** custom arcade controller first; Rapier or cannon-es only if needed.
- **Download budget:** aim for under 3 MB on first load. Ship only the models in use.
- **For now** the karts, tracks and scenery are our own, made in code. The engine, skid and impact sounds are Kenney's (CC0).
- **Still to do:** download the Car and Racing kits, check the license file in each, and check their sizes.

## Burnouts

Standing still, hold the handbrake and accelerate: the wheels spin and smoke, and steering makes donuts. Let go after 0.7 to 2.3 seconds to launch with a boost (best at 1.5). Hold it longer and the tyres overheat: no boost. It also works on the grid during the countdown. On the move the handbrake slows the kart and makes it slide, with no boost.

## Maps and karts

| Map | Character |
|---|---|
| Meadow Loop | Rolling hills, fast bends |
| Frostpeak Pass | Mountain climb with hairpins, tunnel, long descent, snow |
| Skyline Ribbon | Road in the clouds that crosses over itself; some edges have no wall |
| Redrock Canyon | Dips, crests and three jumps |
| Neon City | Night, tight corners that need the brakes |

| Kart | Top speed | 0–100 km/h | Handling | Boost | Other |
|---|---|---|---|---|---|
| Comet | 120 km/h | 1.5 s | Middle | Normal | All-rounder |
| Zipper | 109 km/h | 0.9 s | Best | Strongest | Light, gets shoved |
| Javelin | 131 km/h | 2.6 s | Lowest | Weakest | Slow on rough ground |
| Rhino | 124 km/h | 1.9 s | Lower | Slightly weak | Heavy, shorter spins, good off road |

Every kart flies a waving flag: one of eight mascots (`js/flags.js`), or the player's own one or two letters, numbers or emoji.

**Test Straight** is an extra map for trying things out: a flat, empty 3 km road that repeats, with the distance painted every 100 m. Solo only, no pads, pods or wind.

To add a map: a layout in `shared/tracks.js`, a look in `themes.js`. The tests check every map for corner sizes, crossings, a flat grid, and that every kart and bot can race it.

## Power-ups

Drive through a supply pod to get one. Drivers further back get more help; the leader gets more traps.

| Item | Effect |
|---|---|
| Nitro / Triple Nitro | One long boost, or three shorter ones |
| Homing Rocket | Chases the driver one place ahead |
| Land Mine | Dropped behind; explodes when driven over |
| Oil Slick | Dropped behind; spins out whoever slips on it |
| Shield | 8 seconds; blocks one hit |
| Shock Pulse | Spins out everyone close by and clears traps and rockets |

## How multiplayer is built

| File | What it does |
|---|---|
| `src/worker.js` | Serves the page, creates rooms, routes sockets to them |
| `src/room.js` | `RaceRoom` Durable Object: lobby, votes, host, reconnects, the race timer |
| `src/session.js` | One online race: checks players' reports, runs bots, items, hits, laps, results |
| `public/js/online.js`, `net.js` | Joining, reconnecting, swapping reports |
| `public/js/smoothing.js` | Draws other karts smoothly, 140 ms in the past |
| `public/js/shared/wire.js` | The compact message format |

Browsers simulate only their own kart and report it 20 times a second. The server refuses impossible moves and sends the kart back. A player who drops out is driven by a bot until they return. Votes pick the map; the host chooses bots and starts. It stops short of real anti-cheat: a modified browser could still drive perfectly.

## Network design

```
Browsers ── WebSocket ──>  Cloudflare Worker  ──>  RaceRoom Durable Object (one per room)
 each client simulates      serves the page,        relays kart states (batched ~20×/s),
 its OWN kart and sends     routes to the room      runs countdown, checkpoints, laps,
 its state ~15–20×/s                                finish order, and sanity checks
```

- **Each client controls its own kart.** The server does not run the physics.
- **The server is the referee for race events:** countdown, checkpoint and lap validation, finish order, and rejecting impossible jumps in position.
- **Kart-to-kart collisions:** none at first, then soft bumps handled on each client.
- **Messages stay small:** short arrays such as `[id, x, z, yaw, speed]` or binary, not verbose JSON.
- **Players per room:** 4–6.

### Free-tier estimate (rough; check Cloudflare's current pricing)

- Incoming WebSocket messages are billed at about **20 messages = 1 request**. 4 players × 20 msg/s over a 3-minute race ≈ **700 requests**, so roughly **100+ races a day** fit in the 100k free requests.
- A room awake for 3 minutes ≈ 20 GB-s, so the 13,000 GB-s/day covers many hours of racing.

## Build order

- [ ] **1. Single-player driving (built; needs a feel check):** one kart on one test track in Three.js, offline. Tune acceleration, steering and boost until driving is fun.
- [ ] **1b. Better single player (built; needs a feel check):** sound, 120 km/h base speed, stronger sense of speed, detailed kart, track and scenery.
- [ ] **1c. Something to race (built; needs a feel check):** countdown, 3 laps, 5 bots (Easy/Hard), positions, minimap, results, kart bumps, and 7 power-ups (moved up from steps 5 and 6).
- [ ] **1d. More to play (built; needs a feel check):** five maps, hills, jumps and falls, and four karts with different stats. Still open: a cup with points.
- [ ] **2. Multiplayer foundation (built; needs a test on real devices):** copy Go Fish's worker, room and net.js setup. Two players in a room can see each other move smoothly, with interpolation.
- [ ] **3. Race flow (built; needs a test on real devices):** lobby → track vote → countdown → laps and checkpoints (validated by the server) → positions → results screen.
- **4. More tracks:** done in 1d.
- **5. Bots:** done in 1c. Follow the track's racing line at Easy or Smart level, and fill empty seats.
- **6. Power-ups online:** done in 2. the rules in `shared/items.js` and `shared/race.js` have no rendering, so the server can run them.
- [ ] **7. Polish:** sounds (engine, boost), particles, minimap, phone touch controls, settings.

## Ways to keep it simple

- Arcade physics instead of realistic wheel physics.
- No kart-to-kart collisions at first.
- Room codes instead of matchmaking.
- Free low-poly assets: Kenney's kits (see Tech choices).
- It's an original game: its own name, karts, tracks and art.

## Time estimate

- Playable prototype (steps 1–3): **about 1–2 weeks**
- Polished, with 3 tracks, bots and polish (steps 1–7): **about 1–2 months**
