# Cloud Hauler — Technical Spec and Handoff Brief

Version 0.1 · Prototype handed off from a single file build
Target audience for the game: 10 year olds. Target audience for this doc: Claude Code.

---

## 1. What this is

A browser based 3D arcade game. The player lives on a small dieselpunk airship in the clouds of a gas giant. They take delivery contracts, craft goods from mined ore, and fly a rail style shooter leg between the home buoy and a floating dock while alien drifters attack in waves.

The prototype exists as one self contained HTML file, `cloudhauler.html`, using three.js r128 from CDN. It runs, it is playable, and it is the reference implementation. This spec covers what exists, what needs restructuring, and the save system that is the immediate priority.

### Design pillars

1. **Readable at a glance.** A ten year old should understand what to do without reading instructions. Big gauges, one clear objective, obvious feedback on every hit.
2. **Every leg is a full loop.** Mine, craft, deliver, upgrade. No leg is wasted, even a failed one banks ore.
3. **No hard fail.** Running out of hull aborts the run and costs half the ore, it never wipes progress or ends the game. Frustration is the enemy.
4. **The ship is home.** The deck screen is a place, not a menu. Future work should push further in this direction.

---

## 2. Current implementation

### 2.1 File layout

Single file, roughly 900 lines:

```
cloudhauler.html
├── <style>        CSS, riveted metal plate UI system
├── HUD markup     wave bar, hull and hold dials, manifest, reticle, toast
├── screens        #s_title, #s_dock, #s_arrival (HTML overlays over the canvas)
└── <script>       three.js scene, game loop, state, dock rendering, input
```

three.js is loaded from `https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js`. Fonts are Black Ops One (display) and Share Tech Mono (body) from Google Fonts, with Impact and Courier New fallbacks.

**r128 constraints that the code respects and any rewrite must keep, or else upgrade three.js properly:**

- `THREE.OrbitControls` is not bundled. Camera is driven manually.
- `THREE.CapsuleGeometry` does not exist in r128. Use cylinders and spheres.
- `THREE.MathUtils` is available and used for clamping.

If you upgrade to a modern three.js version with a bundler, that is fine and probably correct for the next stage, but do it as one deliberate step rather than drifting.

### 2.2 State model

Single global object `S`:

```js
S = {
  mode: 'title' | 'dock' | 'flight' | 'arrival',
  scrip: 0,                                     // currency
  ore:   { ferrite, cobalt, aetherite },        // raw materials
  goods: { valve, coil, ballast },              // crafted items
  hull: 30, hullMax: 30,                        // health, counted in plates
  hold: 24,                                     // ore capacity
  gunLevel: 1,                                  // 1 to 3, controls fire rate
  jobs: [],                                     // 3 offered contracts
  mission: null,                                // accepted contract or null
  runs: 0                                       // completed deliveries
}
```

Flight specific state lives in a separate `leg` object created on cast off and discarded on arrival. It is deliberately not part of `S` because it must never be saved.

```js
leg = {
  t, len,                    // elapsed and total seconds for the leg
  wave, maxWaves,            // wave counter
  countdown, gap,            // seconds to next wave, and the gap length
  active, alive, total,      // is a wave live, hostiles alive, wave size
  rockTimer                  // ore spawn timer
}
```

### 2.3 Core loop

**Deck (`#s_dock`)** — hold summary, workshop with three recipes, job board with three generated contracts, engineering upgrades, cast off button.

**Flight** — the world streams toward the player on the z axis at 62 units per second while the player steers within a box of ±15 x and ±8 y. The ship never actually translates in z, objects move past it. Leg length is 70 seconds.

- Ore chunks spawn every 0.45 to 0.85 seconds, random type, yield 2 to 4.
- Player slugs travel at 260 u/s, tested against rocks first then hostiles.
- Waves: 4 per leg, wave n has `2 + n` hostiles. First wave lands 9 seconds in, subsequent waves 9 seconds after the previous one is cleared.
- Hostile types: **stinger** (2 hp, fires homing-ish bolts, 1 plate on hit, 3 on ram) and **grabber** (7 hp closing, 2 once latched, steals up to 4 ore or one spare crate after a one second latch). Grabbers appear from wave 2 onward at 45 percent weight, climbing per wave.
- The hull is counted in **plates**, not points: 30 on a fresh ship, 50 fully plated, and every blow costs 1, 2 or 3 of them. See the note on `START` in `data.js` for why.
- Collision is a cheap 2D radial test in the z slab between -6 and +6.

**Arrival (`#s_arrival`)** — ledger screen. If the mission goods are in the hold, they are consumed, scrip is paid, and three fresh jobs are rolled.

**Abort** — hull reaching zero ends the leg, jettisons half of each ore type, restores hull to 40 percent of max, and keeps the contract open.

### 2.4 Crafting and economy

```
Pressure Valve   = 3 ferrite + 1 cobalt        base pay 42 per unit
Lamp Coil        = 2 cobalt  + 2 aetherite     base pay 55 per unit
Ballast Charge   = 4 ferrite + 2 aetherite     base pay 62 per unit
```

Contract pay is `base * qty + rand(0, 25)`. Quantities are 1 to 3.

Upgrades: patch hull (`max(5, missing * 5)` scrip), extend hold (140, +12 space, capped at 48), tune gun (300, faster fire, capped at level 3), bolt on plating (280, +10 max hull, capped at 50). Every rung has a ceiling, so there is such a thing as a finished ship.

The economy is unbalanced and untested beyond a few runs. See section 6.

---

## 3. Priority one: save system

### 3.1 Requirements

- Progress persists across reloads and browser restarts.
- Save happens automatically at every safe point. No save button, and no way for a child to lose an hour of play.
- A corrupt or outdated save must never white screen the game. It falls back to a fresh state and says so quietly.
- Wipe save is available but tucked away and confirmed twice.
- No account, no login, no network dependency for the base version.

### 3.2 Storage

`localStorage`, key `cloudhauler.save.v1`, single JSON blob.

Note for whoever is testing: `localStorage` throws or silently fails in some sandboxed iframe contexts, including Claude.ai artifact previews and Safari private browsing. All access must be wrapped in try and catch, and the game must remain fully playable with saving disabled. Detect once at boot and set a `saveAvailable` flag, then show a small "progress will not be saved" note on the deck if it is false.

### 3.3 Schema

```json
{
  "v": 1,
  "savedAt": 1755090000000,
  "scrip": 340,
  "ore": { "ferrite": 12, "cobalt": 4, "aetherite": 7 },
  "goods": { "valve": 1, "coil": 0, "ballast": 0 },
  "hull": 25,
  "hullMax": 40,
  "hold": 36,
  "gunLevel": 2,
  "jobs": [ { "good": "valve", "qty": 2, "station": "Vaneport", "pay": 96 } ],
  "mission": { "good": "coil", "qty": 1, "station": "Low Hollow", "pay": 71 },
  "runs": 5,
  "stats": { "oreMined": 210, "hostilesDowned": 44, "legsFlown": 7, "aborts": 2 }
}
```

`mode` and `leg` are never serialised. A save always restores the player to the deck.

A logbook written before the hull was rescaled to plates is recognised on load by a `hullMax` above the plating ceiling, and is converted rather than clipped: the plates the player actually bought are re-bought at the new prices and the hull is kept at the same fraction of its maximum. Clipping instead would hand a player who never bought a plate a fully plated ship and delete the upgrades of one who did.

### 3.4 Save points

Call `saveGame()` at:

- End of `renderDock()`, which covers craft, take job, and every upgrade purchase.
- End of `endLeg()`, both the delivered and the aborted path.
- `visibilitychange` when the document becomes hidden, so closing a tab mid flight banks the ore that was mined.

Do not save every frame. Debounce to at most once per second.

### 3.5 Reference implementation

```js
var SAVE_KEY = 'cloudhauler.save.v1';
var SAVE_VERSION = 1;
var saveAvailable = (function () {
  try {
    localStorage.setItem('__ch_probe', '1');
    localStorage.removeItem('__ch_probe');
    return true;
  } catch (e) { return false; }
})();

var saveTimer = null;
function saveGame() {
  if (!saveAvailable) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeSave, 400);
}

function writeSave() {
  if (!saveAvailable) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      v: SAVE_VERSION,
      savedAt: Date.now(),
      scrip: S.scrip, ore: S.ore, goods: S.goods,
      hull: S.hull, hullMax: S.hullMax, hold: S.hold,
      gunLevel: S.gunLevel, jobs: S.jobs, mission: S.mission,
      runs: S.runs, stats: S.stats
    }));
  } catch (e) { saveAvailable = false; }
}

function loadGame() {
  if (!saveAvailable) return false;
  var raw;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { return false; }
  if (!raw) return false;
  var d;
  try { d = JSON.parse(raw); } catch (e) { clearSave(); return false; }
  if (!d || d.v !== SAVE_VERSION) { clearSave(); return false; }

  // merge defensively, never trust the blob
  S.scrip    = num(d.scrip, 0);
  S.hull     = num(d.hull, 30);
  S.hullMax  = num(d.hullMax, 30);
  S.hold     = num(d.hold, 24);
  S.gunLevel = clamp(num(d.gunLevel, 1), 1, 3);
  S.runs     = num(d.runs, 0);
  ORE_KEYS.forEach(function (k) { S.ore[k] = num(d.ore && d.ore[k], 0); });
  Object.keys(S.goods).forEach(function (k) { S.goods[k] = num(d.goods && d.goods[k], 0); });
  S.jobs    = Array.isArray(d.jobs) ? d.jobs.filter(validJob) : [];
  S.mission = validJob(d.mission) ? d.mission : null;
  S.stats   = Object.assign({ oreMined:0, hostilesDowned:0, legsFlown:0, aborts:0 }, d.stats || {});
  if (!S.jobs.length) rollJobs();
  return true;
}
```

`num`, `clamp`, and `validJob` are small guards to write. `validJob` checks that `good` is a known recipe id, `qty` is 1 to 3, `pay` is a positive finite number, and `station` is in `STATIONS`.

### 3.6 UX around loading

On boot, if `loadGame()` returns true, skip the title hero copy and show a "resume" state: the deck, with a one line note reading something like "Logbook recovered. 5 runs flown." If it returns false, show the title screen as now.

Add to the deck, at the very bottom, small and quiet: **Start a new logbook**, which confirms twice before calling `clearSave()` and reloading.

### 3.7 Later: multi profile and cloud sync

Only if it is actually wanted. Kids share devices, so named slots are worth more than cloud sync. Design would be `cloudhauler.profiles` holding an array of `{ id, name, savedAt }` and per profile keys `cloudhauler.save.v1.<id>`. A server side sync against a small endpoint on the existing Hetzner Docker stack behind Caddy is a whole other ticket and needs an auth story first. Do not build it as part of this.

---

## 4. Refactor plan

The single file is right for a prototype and wrong for anything further. Split it, but do not over-engineer it into a framework.

```
/src
  main.js            boot, mode switching, animation loop
  state.js           S, defaults, derived helpers (oreTotal, holdFree)
  save.js            everything from section 3
  data.js            ORE, RECIPES, STATIONS, upgrade table, tuning constants
  /scene
    setup.js         renderer, camera, lights, resize
    sky.js           gas giant dome, cloud sprites
    ship.js          player airship model
    entities.js      rock, stinger, grabber, slug, bolt, particle factories
  /flight
    leg.js           leg lifecycle, wave scheduling
    update.js        per frame simulation and collision
    input.js         keyboard, pointer, touch
  /ui
    hud.js           gauges, wave bar, toast
    dock.js          deck screen rendering
    arrival.js       ledger screen
  style.css
index.html
```

Build with Vite, three.js as an npm dependency, plain ES modules, no framework. Keep it deployable as static files, since it will end up served from the existing Caddy stack.

**Hard rule during the refactor: extract every tuning number into `data.js` as a named constant.** Wave sizes, leg length, speeds, damage values, spawn rates, prices. Balancing is coming and it should be one file to edit.

---

## 5. Known bugs and rough edges

1. **Mouse steering hijack.** Once the mouse moves, `pointerAim` is set permanently and keyboard steering is effectively overridden. Should be: whichever input was used most recently wins, with pointer aim clearing after a keyboard press.
2. **Touch autofire is sticky.** `isTouch` latches true on the first touch and never resets, so a hybrid laptop autofires forever after one screen tap.
3. **Grabber contact is a guaranteed steal.** No counterplay beyond shooting it early. Should have a wind up: the grabber latches visibly for about a second before it takes anything, so shooting it off is possible and feels like a save.
4. **Enemy bolts are aimed at the ship's position at fire time and can be trivially dodged**, which is correct for the age group, but they also pass through the player if the frame step is large. Use swept collision or cap the delta.
5. **No audio at all.** See section 6.
6. **Arrival has no visual.** The player never sees the dock they flew to. This is the biggest missed beat in the loop.
7. **Ore chunk collision damage of 6 is not communicated.** Kids assume they can fly into ore because they are collecting it. Either drop the damage or make chunks visibly jagged and add a warning crunch.
8. **`renderDock()` rebuilds the entire deck with innerHTML on every interaction.** Fine at this size, but it kills any future animation or focus state. Worth targeted updates during the refactor.

---

## 6. Roadmap

Ordered. Each item is intended to be a single Claude Code session.

**P0 — Save system.** Section 3, exactly as specced.

**P1 — Refactor to modules.** Section 4. No behaviour changes. Ship it working identically before touching anything else.

**P2 — Fix input and grabber counterplay.** Bugs 1, 2, 3.

**P3 — Audio.** Diesel engine loop that pitches with steering input, gun thump, ore shatter with a pitch that varies by ore type, hostile screech, wave klaxon, docking bell. Use the Web Audio API directly, synthesised where possible so there are no asset files. Must have a mute control that persists in the save.

**P4 — The dock arrival.** Build a floating station model, fly the last 5 seconds of the leg toward it, and moor. Ledger screen appears over the moored view rather than over empty sky.

**P5 — Balance pass.** Instrument it: log ore per leg, scrip per leg, and legs to first upgrade. Target roughly 3 legs to a first meaningful upgrade and about 12 minutes to a fully kitted ship. Then tune `data.js` only.

**P6 — Progression and variety.** Longer routes that pay more and run more waves, a fourth ore type gated behind the tuned gun, a wave 4 boss hauler with a weak point, weather hazards such as lightning bands and downdrafts that push the ship.

**P7 — Ship customisation.** Envelope colour, fin decals, a name painted on the gondola. Cosmetic only, bought with scrip, saved. For this age group this is worth more than most mechanical depth.

---

## 7. Conventions

- Plain JavaScript, no TypeScript for now, but write JSDoc types on anything in `state.js` and `save.js`.
- No em dashes in any player facing copy. Commas and full stops.
- Player facing copy is short, concrete, and in the world's voice. "Drifter took 4 ferrite", not "Resource loss event".
- All UI text in sentence case or full caps for stencil labels. No title case.
- Respect `prefers-reduced-motion` for UI transitions.
- Keyboard focus must remain visible on every deck control.
- Target 60 fps on a mid range phone. Keep the draw call count low, reuse geometries and materials, and pool particles rather than allocating per explosion.

---

## 8. Acceptance criteria for P0

**These are automated. Run `npm run check`.** It exits 0 for pass and 1 for fail, prints a line per assertion, and needs no browser.

It runs the real `save.js`, `state.js`, `economy.js` and the real flight simulation against a controllable `localStorage`, with only the renderer stubbed, all sharing one `S`. A leg is genuinely flown, ore is genuinely mined by shooting chunks, and a contract is genuinely delivered before anything is asserted about what survives. Where a case is about something that happens at import time, such as the `saveAvailable` probe, or about state that cannot survive a page load, such as the leg, it loads a second copy of the module graph so the reload is real rather than simulated.

`npm run verify` runs that plus the gameplay trials and a 300 leg soak.

The list below is the source of truth for what those cases assert.

- Play a leg, collect ore, deliver, reload the browser, and the scrip, ore, goods, hull, hold, gun level, and accepted mission are all exactly as they were.
- Close the tab mid flight, reopen, and the ore mined so far is banked while the leg itself is gone.
- Manually corrupt the localStorage value to `{{{` and reload. The game boots into a fresh state without an error in the console.
- Change `SAVE_VERSION` to 2 and reload. The old save is discarded cleanly.
- Run the game in a context where localStorage throws. Everything is playable and the deck shows the not saving note.
- Start a new logbook, confirm twice, and everything resets.
