/**
 * Cloud Hauler tuning constants and static content.
 *
 * HARD RULE: every tuning number in the game lives here. No magic numbers in
 * gameplay code. Balancing is a matter of editing this file and nothing else.
 *
 * Values below are ported verbatim from the v0.1 prototype unless marked.
 */

/* ============================================================
   ORE AND GOODS
   ============================================================ */

/** @typedef {'ferrite'|'cobalt'|'aetherite'} OreKey */

export const ORE = {
  ferrite:   { name: 'Ferrite',   col: 0xe0603f, ui: '#e0603f' },
  cobalt:    { name: 'Cobalt',    col: 0x69a6e8, ui: '#69a6e8' },
  aetherite: { name: 'Aetherite', col: 0x7fd1a6, ui: '#7fd1a6' }
};

/** @type {OreKey[]} */
export const ORE_KEYS = ['ferrite', 'cobalt', 'aetherite'];

/** @typedef {'valve'|'coil'|'ballast'} GoodKey */

/**
 * `basePay` is what one unit fetches on a contract.
 *
 * Contract money is the same for every pilot, one contract a leg, so it is the
 * floor under a player who is still learning to shoot. Spot money below scales
 * with how much ore they can actually bring home. Raising basePay lifts the
 * weakest player, raising SPOT.fraction lifts the strongest, which is how the
 * two are meant to be used against each other.
 */
export const RECIPES = [
  { id: 'valve',   name: 'Pressure Valve', cost: { ferrite: 3, cobalt: 1 },    basePay: 60 },
  { id: 'coil',    name: 'Lamp Coil',      cost: { cobalt: 2, aetherite: 2 },  basePay: 82 },
  { id: 'ballast', name: 'Ballast Charge', cost: { ferrite: 4, aetherite: 2 }, basePay: 95 }
];

/** @type {GoodKey[]} */
export const GOOD_KEYS = RECIPES.map(r => r.id);

export const GOOD_NAME = RECIPES.reduce((acc, r) => { acc[r.id] = r.name; return acc; }, {});

export const STATIONS = [
  'Cinder Dock', 'Ochre Reach', 'Vaneport', 'Low Hollow',
  'Stormhook', 'Brass Pillar', 'Kettle Bay'
];

/* ============================================================
   STARTING STATE
   ============================================================ */

export const START = {
  scrip: 0,
  hull: 100,
  hullMax: 100,
  hold: 24,
  gunLevel: 1,
  /** Default camera. Cockpit is the headline view, chase is the alternative. */
  view: 'cockpit'
};

/* ============================================================
   THE FLIGHT LEG
   ============================================================ */

export const LEG = {
  /**
   * Seconds of flight from home buoy to dock.
   *
   * This has to be long enough to actually contain the wave schedule below.
   * A hostile needs about ten seconds to cross from its spawn to the player,
   * so four waves plus their gaps do not fit into seventy seconds and the leg
   * used to silently overrun its own progress bar.
   */
  length: 78,
  /**
   * How fast the world streams at the player, units per second.
   * This is an airship, not a jet. It should feel like a heavy thing
   * pushing through cloud, with time to look around and pick a target.
   */
  forwardSpeed: 34,
  /** waves per leg */
  maxWaves: 4,
  /** seconds of quiet before the first wave */
  firstWaveGap: 7,
  /** seconds between a clear and the next wave, before the ramp below */
  waveGap: 9,
  /** each cleared wave brings the next one this much sooner, so the leg builds */
  waveGapStep: 2,
  /** never less breathing room than this */
  waveGapMin: 4,
  /** seconds before a wave lands that the klaxon goes */
  waveWarnAt: 2.5,
  /** hostiles in wave n = base + n */
  waveSizeBase: 2,
  /**
   * Safety valve. Nothing may hang a leg forever, so once the clock is this
   * far past the end the run is called in regardless of what is still flying.
   */
  overrun: 12
};

/** The box the player may fly inside. */
export const BOUNDS = { x: 15, y: 8 };

export const SHIP = {
  /** steering acceleration, units per second squared */
  accelX: 90,
  accelY: 70,
  /** per frame velocity retention, applied as a 60fps-normalised damping */
  damping: 0.90,
  /** how hard the ship banks into a turn, visual only */
  bankPerVx: 0.012,
  pitchPerVy: 0.006,
  /** idle bob, slow and shallow so the ship feels heavy rather than bouncy */
  bobAmp: 0.055,
  bobRate: 1.15,

  /* ---------- pointer steering ---------- */

  /** screen to aim gain, so nobody has to drag to the very edge of the glass */
  pointerGainX: 1.35,
  pointerGainY: 1.6,
  /** how hard the ship chases the pointer's aim point */
  pointerSteerGain: 0.16,
  /**
   * Pixels the mouse must travel before it takes steering back off the keys.
   * Without this a one pixel jitter from a resting hand steals the ship back
   * the instant the player lets go of a key.
   */
  pointerClaimPx: 6,

  /* ---------- damage model ---------- */

  /** a hit worth this fraction of max hull or more reads as a heavy blow */
  heavyHitFraction: 0.10,
  /** under this fraction it is only a graze */
  grazeHitFraction: 0.045,
  /** only a hit of at least this fraction can knock a system out */
  systemHitFraction: 0.07,
  /** chance that a qualifying hit knocks something loose */
  systemChance: 0.4,
  /** seconds a knocked out system stays down before the crew patch it */
  systemDownSeconds: 6,
  /** seconds of immunity after a system comes back, so nobody is chain jammed */
  systemGraceSeconds: 5,
  /** of the two systems, the share of knocks that land on the engine */
  systemEngineShare: 0.5,
  /** steering thrust left while the engine is coughing */
  engineSteerFactor: 0.55
};

export const GUN = {
  /** seconds between shots at gun level 1 */
  baseCooldown: 0.22,
  /** cooldown reduction per level above 1 */
  cooldownPerLevel: 0.05,
  /** never faster than this */
  minCooldown: 0.08,
  maxLevel: 3,
  /** slug travel speed, units per second */
  slugSpeed: 190,
  /** how far a slug flies before it fizzles out, units */
  slugRange: 320,
  /** muzzle offset from the ship centre */
  muzzle: { x: 0, y: -0.35, z: -2.6 },
  /** slug hit radius against a rock, added to the rock radius */
  slugRockPad: 0.8,
  /** slug hit radius against a hostile */
  slugFoeRadius: 2.1,
  /** slug hit radius against a hauler's exposed weak point */
  slugWeakRadius: 1.9,
  /** cooldown multiplier while the gun is jammed */
  jamFactor: 1.9
};

export const ROCKS = {
  /**
   * Seconds between ore chunk spawns. Paced against forwardSpeed: at a
   * sedate cruise the chunks linger in view for longer, so they are seeded
   * further apart to keep the sky from turning into gravel.
   */
  spawnMin: 0.85,
  spawnMax: 1.5,
  /** geometry radius range */
  radiusMin: 0.9,
  radiusMax: 0.9 + 0.9,
  /** ore granted when shot */
  yieldMin: 2,
  yieldMax: 4,
  /** spawn spread */
  spreadX: 30,
  spreadY: 15,
  spawnZ: -260,
  spawnZJitter: 60,
  /**
   * Damage for flying into a chunk.
   *
   * Ore is the thing the player is deliberately aiming the ship at, so a
   * chunk that bites hard punishes exactly the behaviour the game asks for.
   * It is kept low and paired with a lit up hazard state and a grace window
   * below, so a strike teaches rather than grinds.
   */
  crashDamage: 4,
  /**
   * Seconds after a strike during which further chunks only clang off. Stops
   * a single drift through a cluster from taking a third of the hull.
   */
  crashGrace: 0.7,
  /** collision radius against the ship */
  shipHitRadius: 1.6,
  /** a chunk nearer than this starts checking whether it is on a collision line */
  warnZ: -80,
  /** how close in x and y a chunk must line up before it lights as a hazard */
  warnRadius: 4.2,
  /** hazard glow pulse, cycles per second */
  warnPulseRate: 6,
  /** despawn once past the player */
  despawnZ: 25
};

export const FOES = {
  stinger: {
    hp: 2,
    /** closing speed as a multiple of the world stream speed */
    closeSpeed: 0.72,
    /** how strongly it tracks the player, per second */
    track: 0.55,
    /** damage when it rams the ship */
    ramDamage: 12,
    /** seconds between shots */
    fireCoolMin: 1.4,
    fireCoolMax: 2.6,
    /** first shot delay */
    firstCoolMin: 1.2,
    firstCoolMax: 2.8,
    /** it will only fire while further out than this z */
    fireBeyondZ: -20,
    hitRadius: 2.2,
    colour: 0x4fd1c5
  },
  grabber: {
    hp: 3,
    closeSpeed: 1.45,
    track: 1.1,
    /** most ore it can take in one grab */
    stealMax: 4,
    /** damage if it latches on and finds the hold empty */
    emptyHandedDamage: 8,
    hitRadius: 2.2,
    colour: 0x9d4fd1,
    /** grabbers only appear from this wave onward */
    fromWave: 2,
    /** share of a wave that rolls as a grabber */
    weight: 0.45,
    /** and that share climbs by this much per wave, so the leg gets nastier */
    weightPerWave: 0.08,

    /* ---------- the latch, which is the counterplay ---------- */

    /**
     * Seconds a grabber clings to the hull before it takes anything. This is
     * the whole point: contact is no longer a guaranteed steal, it is a second
     * of "shoot it off me" that a child can win.
     */
    latchSeconds: 1.0,
    /**
     * Where it clings, as a radius around the nose. Kept under the slug's
     * hit radius so that firing straight ahead in chase view still connects,
     * while in the cockpit you can simply look at it.
     */
    latchRadius: 1.6,
    /** how far ahead of the ship it rides, well inside the near plane's view */
    latchZ: -4.2,
    /** how fast it thrashes about while latched, radians per second */
    latchSpin: 7,
    /** the claws glow this colour while it is latched and shootable */
    latchColour: 0xffd166
  },

  /**
   * The hauler. A slow armoured freight hulk that turns up as the last wave
   * once the player has a couple of runs behind them. It never rams and it
   * cannot end a run on its own: it holds station, lobs bolts, and breaks off
   * when the ship reaches the dock.
   *
   * The only thing that hurts it is the exposed drive pod glowing on its
   * flank. Shots anywhere else clang off, which is the whole lesson.
   */
  hauler: {
    /** hits on the weak point before the pod blows */
    weakHits: 6,
    /** it only shows up once the player has this many deliveries behind them */
    fromRun: 2,
    /** escorts that arrive with it */
    escorts: 2,
    /** where it parks, and how quickly it settles there */
    holdZ: -52,
    approachRate: 0.9,
    /** lateral drift, units and cycles per second, so it is never a still target */
    driftX: 9,
    driftRate: 0.22,
    /** seconds between salvos, slow because the fight runs a long time */
    fireCoolMin: 1.6,
    fireCoolMax: 2.8,
    /** bolts per salvo, fanned out */
    salvo: 2,
    /** how wide the fan scatters, in world units at the ship */
    salvoSpread: 7,
    /** body radius, for the clang test */
    hitRadius: 4.6,
    /** where the drive pod sits on the body */
    weakOffset: { x: 3.4, y: -0.6, z: 1.2 },
    colour: 0x6b4a7a,
    weakColour: 0xffb03a,
    /** ore chunks it sheds when the pod goes */
    dropRocks: 5,
    /** how far the cargo scatters from the wreck */
    dropSpreadX: 10,
    dropSpreadY: 6,
    dropSpreadZ: 6,
    /** particles in the wreck burst, bigger than anything else in the sky */
    dieBurst: 60
  },

  bolt: {
    speed: 62,
    damage: 9,
    hitRadius: 1.5,
    despawnZ: 25,
    maxRangeZ: -320
  },
  /** hostiles that fly past without being shot despawn here */
  despawnZ: 30,
  /** how a beaten or disengaging hostile clears out, units per second */
  fleeSpeed: 140,
  fleeRise: 20,
  /** spawn spread */
  spreadX: 24,
  spreadY: 12,
  spawnZ: -230,
  spawnZJitter: 70
};

/**
 * Collision is a cheap 2D radial test inside a z slab around the ship.
 * Anything outside the slab cannot touch the player.
 */
export const COLLISION = {
  slabNear: -6,
  slabFar: 6,
  /**
   * Scale on the squared radius of the hazard test.
   *
   * This used to be 1.9, which inflated every incoming hazard by forty per
   * cent and meant things hit the ship that had visibly missed it. That is
   * the one direction a ten year old will not forgive, so it now sits at one:
   * if it looked like a miss, it was a miss.
   */
  forgiveness: 1.0,
  /**
   * Ore chunks are tighter still, because the player is flying at them on
   * purpose and needs to be able to skim one.
   */
  rockForgiveness: 0.7
};

/** Hull left after an aborted run, and the floor under it. */
export const ABORT = {
  hullFraction: 0.4,
  hullFloor: 35,
  /** fraction of each ore type jettisoned */
  oreLossFraction: 0.5
};

/* ============================================================
   ECONOMY
   ============================================================ */

export const JOBS = {
  /** contracts offered on the board at once */
  count: 3,
  qtyMin: 1,
  qtyMax: 3,
  /** pay = basePay * qty + random(0, payJitter) */
  payJitter: 25
};

/**
 * Spare goods sold over the side at the home buoy.
 *
 * A contract only ever buys one to three units, so without a spot market a
 * bigger hold earns the player nothing and the hold upgrade is dead weight.
 * The spot price turns every extra ore into scrip, which is what makes the
 * hold, the gun and mid flight crafting all worth buying into.
 *
 * Held well under contract pay so running a contract is always the better
 * deal. This fraction is the main income dial for the whole game.
 */
export const SPOT = {
  /** price of the first crate sold in a visit = round(basePay * fraction) */
  fraction: 0.34,
  /**
   * The buoy fills up. Each further crate sold in the same visit fetches this
   * much of the last one's price.
   *
   * Without this the spot market is a flat price against an ore supply of
   * roughly 180 chunks a leg, so a pilot who works the workbench can sell
   * twenty crates a visit and buy the whole ship in two legs. A decay curve
   * pays a struggling pilot full price for their two spare crates and pays a
   * volume dumper almost nothing for their twentieth, which is what keeps the
   * skill spread inside one price ladder.
   */
  decay: 0.62,
  /** the buoy never pays less than this for a crate */
  floor: 2
};

export const UPGRADES = {
  repair: { cost: 40,  perMissingHull: 1.6, minCost: 10 },
  /**
   * The cheapest rung, and deliberately so.
   *
   * Measured, a bigger hold is worth about +100% a leg to a pilot who never
   * touches the workbench and only +6% to one who works it constantly, because
   * crating ore is itself a way of making room. It is the beginner's upgrade,
   * so it is priced for the beginner. The hold stops at `max`, which is what
   * makes a fully kitted ship a real end state.
   */
  hold:   { cost: 140, amount: 12, max: 48 },
  gun:    { cost: 300 },
  /** plating stops here, for the same reason */
  plate:  { cost: 280, amount: 25, maxHullMax: 150 }
};

/**
 * Work the pilot can do mid flight, at the crafting and maintenance stations
 * either side of the cockpit. The cockpit owns the geometry and the looking,
 * `economy.js` owns these rules.
 */
export const FLIGHT_WORK = {
  /**
   * Seconds between crafts at the workbench. A held action key must never be
   * able to empty the hold inside a single frame.
   */
  craftCooldown: 0.35,

  /**
   * Seconds before a refused craft will complain again. Matched to the toast
   * dwell, so holding the key at an empty bench says it once, not three times
   * a second.
   */
  denyCooldown: 1.2,

  /**
   * Free ore slots at or below which the bench will clear the hold even if
   * that means spending ore the contract still wants.
   *
   * Ore arrives in equal parts but the recipes do not want it in equal parts,
   * so a contract for lamp coils leaves ferrite with nowhere to go. Left alone
   * that ferrite fills the hold, mining stops dead because there is no room for
   * a chunk, and the contract can never be finished. A jammed hold is strictly
   * worse than a spent one, so at this much space left the bench crates
   * something, choosing whatever costs the contract least.
   */
  relieveHoldAt: 5,

  /**
   * Patching the hull mid flight is paid for in ore, not scrip.
   *
   * Ore is the whole point of the leg, so a patch is a plain trade of cargo
   * for survival that a child can read at a glance, and the manifest on the
   * HUD already shows the price going down.
   *
   * The rate is set against the deck refit, which costs 1.6 scrip per point of
   * hull. 6 ferrite for 10 hull is 0.6 ferrite a point, and a marginal ferrite
   * fetches about 4 scrip on the spot market, so a patch runs about 2.4 scrip a
   * point. Half again dearer than the refit, on purpose: patching must never be
   * the cheap way to keep a ship alive, or the refit stops being bought and the
   * game loses its one recurring scrip sink.
   *
   * `perLeg` is the harder limit. Ore is abundant enough that price alone
   * cannot stop a pilot standing at the bay between waves, so the bay simply
   * carries a fixed number of plates.
   */
  patch: {
    /** which ore the patch is beaten out of */
    ore: 'ferrite',
    cost: 6,
    /** hull restored per patch */
    hull: 10,
    /** seconds between patches, so the pilot is tied up while drifters close */
    cooldown: 1.2,
    /** plates carried per leg. Never enough to out-heal a bad run. */
    perLeg: 3
  }
};

/* ============================================================
   PRESENTATION
   ============================================================ */

/**
 * Renderer and lighting.
 *
 * three.js lights are physically based, so these intensities are sensitive.
 * Raise one and the whole picture blows out under the ACES tone curve. Change
 * them one at a time.
 */
export const RENDER = {
  /** tone mapping exposure */
  exposure: 0.82,
  /**
   * Device pixel ratio ceilings. A phone with a 3x screen has nine times the
   * pixels of a 1x one and the same little GPU, so the touch cap is the single
   * biggest thing keeping a mid range handset at sixty frames.
   */
  maxPixelRatio: 2,
  maxPixelRatioTouch: 1.6,
  /** warm sky above, hot gas below */
  hemisphere: 1.1,
  /** key light over the pilot's left shoulder */
  key: 1.25,
  /** glare off the visible sun ahead, which rims everything closing on you */
  glare: 0.6,
  /** bounce from the hot deep below */
  rim: 0.42
};

export const CAMERA = {
  /** Near plane is tight because the cockpit console sits under a metre away. */
  near: 0.08,
  far: 900,

  /**
   * Third person. The camera trails the ship and only partly follows it, so
   * that steering reads as movement across the screen rather than a locked box.
   */
  chase: {
    fov: 62,
    followX: 0.45,
    followY: 0.45,
    height: 3.2,
    distance: 14,
    /** look-at target, as a fraction of ship position, and how far ahead */
    aimX: 0.7,
    aimY: 0.7,
    aimZ: -30
  },

  /**
   * First person. The camera sits in the gondola cabin, behind the console.
   * Offsets are relative to the ship origin, in ship space.
   * A slightly wider fov sells the sense of speed through the canopy.
   */
  cockpit: {
    fov: 74,
    /**
     * The eye, in ship space. The gondola spans y -0.70 to 0.00, so the pilot
     * sits low, inside the hull, looking out over the console.
     */
    offset: { x: 0, y: -0.26, z: -1.05 },
    aimZ: -40,
    /**
     * The view leans with the ship, scaled well down from the hull's own roll.
     * A pilot's head is not bolted to the frame, and too much of this reads
     * as a wobbly camera rather than a heavy ship.
     */
    leanScale: 0.22,
    /** head sway under acceleration, units per unit of velocity */
    swayX: 0.004,
    swayY: 0.003,
    /** engine idle vibration, barely there on purpose */
    shakeAmp: 0.003,
    shakeRate: 14,
    /**
     * A hit rattles the whole cabin. Big enough that a child feels it, short
     * enough that it never fights the steering. Suppressed under
     * prefers-reduced-motion.
     */
    /** how far the cabin is thrown, units */
    damageKick: 0.055,
    /** seconds for the rattle to settle back to nothing */
    damageKickSettle: 0.3,
    /** how fast it shakes while it does, radians per second */
    damageKickRate: 46
  },

  /**
   * Free look. In the cockpit the mouse turns the pilot's head rather than
   * steering the ship, so you can watch a drifter come round the side while
   * still flying straight. WASD always flies.
   *
   * No pointer lock: the mouse position maps straight to an angle, so the edge
   * of the screen is the edge of the look range. A child can never get trapped
   * in a locked pointer, and there is nothing to explain.
   */
  look: {
    /** degrees either side of dead ahead, a full hemisphere is 90 */
    yawMax: 90,
    /** degrees up and down */
    pitchUpMax: 55,
    pitchDownMax: 62,
    /** how quickly the head catches up with the mouse, per second */
    smoothing: 12,
    /** the gun fires along the look direction, not along the hull */
    fireAlongLook: true
  },

  /** deck and title, slow drift around the moored ship */
  idle: {
    fov: 62,
    driftAmp: 3,
    driftRate: 0.15,
    height: 3.4,
    distance: 14
  },

  /** seconds to blend when the player switches view */
  switchBlend: 0.45
};

/**
 * The cockpit console. A real object in the world, not an overlay, so it
 * parallaxes with head sway and catches the light of whatever is outside.
 */
export const COCKPIT = {
  /**
   * The cabin is a glass capsule: a bubble of canopy held in a brass rib cage,
   * mounted on a deck plate. The pilot sees out in almost every direction,
   * which is the point, both for the look and because a ten year old needs to
   * see what is coming.
   */
  capsuleRadius: 0.78,
  /** vertical brass ribs around the bubble, kept sparse so the view stays open */
  ribCount: 4,
  ribThickness: 0.008,
  /** the deck plate the capsule sits on, below the eye */
  deckY: -0.40,
  /**
   * Curved console: panels arranged on an arc in front of the pilot.
   * Deliberately delicate. It has to read as a real instrument board without
   * eating the bottom of the screen, because the player needs to see ore and
   * drifters coming in low.
   */
  consoleRadius: 0.48,
  consoleY: -0.205,
  consolePanels: 5,
  consoleSpreadDeg: 21,
  panelWidth: 0.195,
  panelThickness: 0.034,
  panelDepth: 0.20,
  /**
   * How far the console leans back toward the pilot, radians from flat.
   * A board tilted away from the eye reads as a black edge, so this angle is
   * what makes the panels visible at all.
   */
  consoleTilt: 0.55,
  dialRadius: 0.072,

  /**
   * The projected head up display, floating just inside the canopy glass.
   * Shows where you are going and how far is left to run.
   */
  hud: {
    y: 0.175,
    z: -0.60,
    width: 0.62,
    height: 0.155,
    tilt: -0.12
  },

  /** glass canopy tint and how much it dims the world behind it */
  glassColour: 0x9fe8c6,
  glassOpacity: 0.055,
  /** brass frame around the canopy */
  frameColour: 0xc9a227,
  panelColour: 0x2a3238,
  /** gauge needle sweep, degrees either side of centre */
  needleSweep: 120,
  /** the console's own warning lamp thresholds, as a fraction of max */
  hullWarnAt: 0.35,
  hullCriticalAt: 0.15,
  holdWarnAt: 0.85,

  /**
   * The three stations.
   *
   * The cabin is a place, not a dashboard. The pilot flies looking dead ahead,
   * turns left to the workbench and right to the maintenance bay, using the
   * free look that is already on the mouse. Angles are head yaw in degrees,
   * positive to the left, matching CAMERA.look.
   */
  stations: {
    craftYaw: 60,
    repairYaw: -60,
    /**
     * A station is in focus inside this many degrees of its centre. Set so the
     * pilot window and the two side windows abut exactly and between them cover
     * the whole CAMERA.look.yawMax hemisphere, leaving no angle at which the
     * cabin is looking at nothing.
     */
    focusHalfDeg: 30,
    /** the pilot station owns everything inside this, so the console never dims */
    pilotHalfDeg: 30,

    /**
     * The bench top and the sign board above it, metres from the eye.
     *
     * ASPECT TRAP, read before moving these. The vertical fov is fixed at
     * CAMERA.cockpit.fov, so the HORIZONTAL fov grows without limit as the
     * window gets wider: half of it is atan(tan(37deg) * aspect), which is 45
     * degrees at 4:3, 53 at 16:9, 58 at 2.13:1 and over 65 on an ultrawide.
     * Nothing short of 90 degrees of yaw is reliably outside the forward view,
     * so a board's position can NEVER be what keeps it out of the pilot's way.
     * An unfocused board is therefore not drawn at all, see `boardShowAt`.
     *
     * The radius is set for reading rather than for framing: at 0.72 the board
     * subtends about 23 degrees across, roughly a fifth of the screen width at
     * 16:9, which is a sign on a wall rather than a billboard against the nose.
     */
    benchRadius: 0.50,
    boardRadius: 0.72,
    benchY: -0.25,
    boardY: 0.06,
    boardWidth: 0.30,
    boardHeight: 0.205,
    benchWidth: 0.36,
    benchDepth: 0.17,

    /** the three recipe moulds, offset sideways along the bench */
    slotOffsetX: 0.108,

    /**
     * A board is drawn only once its station has this much of the pilot's
     * attention, so looking dead ahead gives a clean forward view with nothing
     * in the periphery but the brass arrow signs.
     */
    boardShowAt: 0.03,

    /** emissive strength of a board and its trim, in focus and out */
    litEmissive: 1.05,
    dimEmissive: 0.16,

    /** the little brass signs at the edge of the console that point the way */
    signYaw: 31,
    signRadius: 0.50,
    signY: -0.055,
    signWidth: 0.15,
    signHeight: 0.05,

    /** colour of each recipe's mould, so a good has an identity in the world */
    goodColour: { valve: 0xe0603f, coil: 0x7fd1a6, ballast: 0xe8c27a }
  },

  /**
   * Battle damage. The hull is the one number a child has to track, so it is
   * written all over the cabin rather than only on a gauge.
   *
   * Everything here is driven from `S.hull / S.hullMax` and reset by recomputing
   * from that same fraction, so a repair cleans the cabin up with no bookkeeping.
   */
  damage: {
    /**
     * Hull fractions at which each new crack, scorch mark and dead lamp lands.
     * Four stages, so the cabin visibly worsens four times across a bad leg.
     */
    stages: [0.78, 0.55, 0.32, 0.15],
    /** canopy crack overlay, radius inside the glass and its peak opacity */
    crackRadius: 0.755,
    crackOpacity: 0.72,
    /** the warning lamp bank across the top of the console */
    lampCount: 5,
    lampSpreadDeg: 30,
    lampRadius: 0.505,
    lampY: -0.150,
    lampSize: 0.0155,
    /** how black the brass and the panels go at zero hull, 0 none, 1 charcoal */
    scorchMax: 0.72,
    /** sparks off the console */
    sparkCount: 26,
    sparkLife: 0.42,
    sparkSpeed: 0.55,
    sparkSize: 0.012,
    /** seconds between self starting sparks, from the last stage down */
    sparkIdleGap: 0.7,
    /** smoke blowing past the canopy */
    smokeCount: 9,
    smokeSpeed: 7.5,
    /**
     * Smoke is spawned in cockpit space, where the eye is the origin. The nose
     * and the harvest gun sit about 1.8 ahead of it, so smoke starts there and
     * blows back past the ear.
     */
    smokeStartZ: -1.7,
    smokeEndZ: 1.0,
    smokeSize: 0.5,
    /** smoke only starts once this many stages of damage are showing */
    smokeFromStage: 2
  }
};

/**
 * The floating dock at the far end of the leg.
 *
 * The player flies at this thing for a minute and, until now, never saw it.
 * It fades up out of the murk in the last stretch and the ledger reads over
 * the moored view.
 */
export const DOCK = {
  /** seconds before the end of the leg that the dock is put into the world */
  approachSeconds: 10,
  /**
   * Where it comes to rest, relative to the ship at the origin.
   *
   * Framed against the arrival camera, which sits at CAMERA.idle looking a
   * little down at the moored ship. From there the dock is 92 units out and
   * about 14 degrees above the view axis, so the ring fills the top of the
   * frame with the ship in the near foreground under it.
   */
  moor: { x: 0, y: 8, z: -78 },
  /** the mooring ring the ship flies into */
  ringRadius: 27,
  ringTube: 1.9,
  /** central drum */
  drumRadius: 8.5,
  drumHeight: 15,
  /** gas bags that hold the whole thing up */
  bagRadius: 9,
  bagY: 22,
  bagSpread: 12,
  /** lamps hung around the ring */
  lampCount: 12,
  lampSize: 1.1,
  /** the name board on the drum, facing the incoming ship */
  boardWidth: 26,
  boardHeight: 8,
  boardY: 1.5,
  /**
   * The warm halo that shows through the fog before the structure does.
   * It blooms across a band of distance: at `haloPeak` units out it is at full
   * strength, and it is gone `haloFalloff` either side of that. Tuned so the
   * glow appears out of the murk about halfway through the run in and has
   * faded by the time the dock itself is legible.
   */
  haloSize: 150,
  haloPeak: 210,
  haloFalloff: 130,
  haloOpacity: 0.85,
  /** how close the dock must be before the pilot is told it is in sight */
  hailDistance: 260,
  /** slow idle turn of the beacon, radians per second */
  beaconRate: 0.9,
  /** gentle drift while moored, amplitude and rate */
  driftAmp: 0.9,
  driftRate: 0.35
};

export const SKY = {
  fogColour: 0xb9793a,
  fogDensity: 0.0085,
  domeRadius: 600,
  spinRate: 0.006,
  cloudCount: 70,
  cloudScaleMin: 22,
  cloudScaleMax: 77,
  cloudSpreadX: 160,
  cloudSpreadY: 70,
  cloudDepth: 430,
  /** cloud stream speed in flight, and while on a menu */
  cloudSpeedFlight: 52,
  cloudSpeedIdle: 16,
  cloudRecycleZ: 40,

  /**
   * Speed streaks: thin bright scratches of vapour whipping past close to the
   * canopy. One LineSegments draw call for the lot. This is most of what makes
   * the ship feel fast, because the clouds themselves are far away and slow.
   * Suppressed under prefers-reduced-motion.
   */
  streakCount: 34,
  streakSpeed: 210,
  streakLength: 9,
  streakSpreadX: 26,
  streakSpreadY: 15,
  streakDepth: 90,
  streakRecycleZ: 24,
  streakColour: 0xffd9a8,
  streakOpacity: 0.34,

  /** the sun burning through the cloud deck, a single additive sprite */
  /**
   * Set high and well out to one side on purpose: dead ahead it would sit
   * behind the cockpit's destination projection and wash the words out.
   */
  sunSize: 240,
  sunPos: { x: -320, y: 250, z: -400 },
  sunColour: 0xffd9a0
};

export const FX = {
  /** particle burst sizes */
  puffLife: 0.7,
  puffSpeed: 22,
  puffSize: 0.55,
  puffRockMine: 22,
  puffRockCrash: 14,
  puffFoeDie: 26,
  puffFoeHit: 8,
  puffBolt: 10,
  puffRam: 20,
  /** how long the red damage vignette holds, milliseconds */
  hitFlashMs: 60,
  /** toast dwell, milliseconds */
  toastMs: 1100
};

/** Longest frame step the simulation will accept, seconds. */
export const MAX_DELTA = 0.05;

/* ============================================================
   TUTORIAL
   ============================================================ */

/**
 * Flight school pacing. One instruction at a time, in the moment it is needed,
 * and never a wait: every number here is a dwell on top of live play.
 */
export const TUTORIAL = {
  /** an instruction with nothing to press clears itself after this, seconds */
  dwellSec: 7,
  /** how long the well done line holds before the next instruction, seconds */
  rewardSec: 1.5,
  /** breath between one instruction clearing and the next arriving, seconds */
  gapSec: 0.5,
  /**
   * Mouse travel that counts as looking around, measured in screen widths
   * plus heights. High enough that reaching for a button does not count.
   */
  lookTravel: 0.5,
  /** the highlight ring re-measures its target this often, seconds */
  ringResyncSec: 0.5,
  /**
   * Hull fraction at or below which the training points out the repair bay.
   * Late enough that a patch is worth the ore, early enough to still help.
   */
  repairHintAt: 0.6,
  /**
   * A logbook already this deep does not need lesson one, whatever the flag
   * says. Guards against a save from before the tutorial existed.
   */
  maxTeachingLegs: 3
};

/* ============================================================
   PERSISTENCE
   ============================================================ */

export const SAVE_KEY = 'cloudhauler.save.v1';
export const SAVE_VERSION = 1;
/** Debounce window for writes, milliseconds. */
export const SAVE_DEBOUNCE_MS = 400;

/* ============================================================
   AUDIO
   ============================================================ */

/**
 * Every sound in the game is synthesised at runtime from these numbers.
 * There are no audio files and no network calls.
 *
 * Units: `hz` is hertz, anything named `dur`, `glide`, `delay`, `cooldown` or
 * `attack` is seconds, and every `gain` is a linear amplitude relative to
 * `master`.
 *
 * Mix discipline, because a parent has to sit next to this for an hour:
 *  - the engine is a bed, it sits low and never competes,
 *  - a normal one shot peaks around 0.2,
 *  - only the klaxon, the docking bell and a hull hit are allowed to be the
 *    loudest thing in the room, and they duck the engine to get there.
 */
export const AUDIO = {
  /** Master output trim. Everything else is relative to this. */
  master: 0.6,
  /** Seconds to fade the master when muting, long enough to avoid a click. */
  muteFade: 0.09,
  /** Length of the one shared noise buffer, seconds. Allocated once, ever. */
  noiseSeconds: 1.6,

  /**
   * Safety limiter across the whole mix. A wave can fire a dozen voices in a
   * single frame and a child is often wearing headphones.
   *
   * The threshold sits well above the engine bed on purpose. A limiter that is
   * working all the time would pump the engine in time with the gun, which is
   * a much worse sound than the peak it would be saving you from.
   */
  limiter: { threshold: -4, knee: 8, ratio: 14, attack: 0.004, release: 0.22 },

  /** Gentle top end roll off. Cheap insurance against a fatiguing mix. */
  tame: { hz: 6200, gainDb: -7 },

  /**
   * Simultaneous one shot voices. Low priority sounds are refused at `soft`,
   * important ones get through to `hard`. Nothing ever stacks past `hard`.
   */
  voices: { soft: 10, hard: 16 },

  /** Ducking the engine bed so an important sound reads over it. */
  duck: { attack: 0.03, release: 0.32 },

  /**
   * Stereo placement of world events, taken from the x of whatever happened.
   * Never hard panned: a sound stuck in one ear is disorienting on headphones,
   * and half of players are on a phone speaker that cannot do it anyway.
   */
  space: { divisor: 18, max: 0.7 },

  /**
   * The diesel engine loop.
   *
   * A diesel is not a drone, it is a train of firing impulses. The sound is
   * built as a harmonic stack that is then amplitude modulated by a sawtooth
   * at the firing rate, which gives the sharp attack and linear decay of a
   * cylinder going off. Pitch tracks the throttle, and steering effort adds
   * a little strain on top.
   */
  engine: {
    /**
     * Bed level. A sawtooth through a lowpass this low is almost all
     * fundamental, so this number is close to the actual peak amplitude of
     * the engine, and it has to stay under the limiter threshold above.
     */
    gain: 0.28,
    /** Cylinder firing frequency. Idle is moored, cruise is under way. */
    hzIdle: 27,
    hzCruise: 43,
    /** Extra hertz when the pilot is working the controls hard. */
    hzStrain: 8,
    /** Time constant for pitch changes. A heavy engine takes a moment. */
    glide: 0.42,
    /** Time constants for the throttle opening on cast off and closing after. */
    spoolUp: 1.6,
    spoolDown: 2.2,
    /** Bed level moored versus under way. */
    levelIdle: 0.42,
    levelCruise: 1,
    /** The chug. Base gain, modulation depth, and pulses per fundamental cycle. */
    chugBase: 0.6,
    chugDepth: 0.34,
    chugRatio: 0.5,
    /** Second harmonic. This is what a phone speaker actually reproduces. */
    bodyMul: 2,
    bodyGain: 0.22,
    bodyDetune: 9,
    /** Mechanical clatter higher up, kept quiet and narrow. */
    clatterMul: 5,
    clatterGain: 0.085,
    clatterQ: 2.4,
    /** Exhaust hiss. */
    hissHz: 380,
    hissQ: 0.9,
    hissGain: 0.07,
    /** Body filter. Keeping the top off is what makes it heavy rather than buzzy. */
    lowpassHz: 560,
    lowpassQ: 0.7,
    /** The filter opens as the engine works, which reads as effort. */
    lowpassStrainHz: 300,
    /** Stereo lean with the steering. */
    pan: 0.22,
    panGlide: 0.18,
    /** Model update rate, milliseconds. Deliberately not per frame. */
    updateMs: 60,
    /** Time constants for strain rising and falling. Fast on, slow off. */
    strainAttack: 0.12,
    strainRelease: 0.7,
    /**
     * Pointer travel, in normalised screen widths per second, that counts as
     * full steering effort. Pointer motion rather than pointer position, so a
     * ship parked at the edge of the box does not sit at full strain.
     */
    pointerFullDeflection: 2.2,
    /** The engine stumbles when the hull takes a hit. */
    stumbleDepth: 0.34,
    stumbleHold: 0.05,
    /**
     * While the drive is knocked out the engine misfires: it drops in pitch,
     * loses power and chugs much harder. You can hear that it is broken.
     */
    faultHzMul: 0.72,
    faultLevelMul: 0.6,
    faultChugMul: 1.5
  },

  /* ---------- one shots ---------- */

  sfx: {
    /** Player gun. A low thump with a bit of mechanism on top, never a laser. */
    gun: {
      bodyHz: 200, bodyDrop: 62, bodyDur: 0.11, bodyGain: 0.26,
      /** A tuned gun is tighter and brighter, so paying for it is audible. */
      levelHz: 20, levelDur: -0.012,
      clickHz: 1400, clickDrop: 700, clickQ: 1.2, clickDur: 0.045, clickGain: 0.12,
      cooldown: 0.055
    },

    /** Hostile shot. Thin and high so incoming never sounds like outgoing. */
    bolt: { hz: 820, drop: 300, dur: 0.13, gain: 0.09, bpHz: 1200, bpQ: 2, cooldown: 0.07 },

    /** Hostile took a hit but is still flying. Must not sound like a kill. */
    foeHit: {
      tickHz: 2600, tickQ: 3, tickDur: 0.05, tickGain: 0.11,
      pipHz: 900, pipDrop: 620, pipDur: 0.06, pipGain: 0.07,
      cooldown: 0.035
    },

    /** Hostile destroyed. Screech down plus a soft explosion. */
    foeDie: {
      screechHz: 1000, screechDrop: 130, screechDur: 0.3, screechQ: 5, screechGain: 0.13,
      /** A grabber goes down lower and dirtier than a stinger. */
      grabberScale: 0.7,
      boomHz: 900, boomDrop: 160, boomDur: 0.42, boomGain: 0.24,
      thumpHz: 120, thumpDrop: 45, thumpDur: 0.28, thumpGain: 0.2,
      cooldown: 0.045
    },

    /** Hostile arriving. Rising screech. */
    foeSpawn: {
      hz: 220, rise: 780, glide: 0.18, dur: 0.22, bpHz: 1500, bpQ: 6, gain: 0.075,
      /** A cluster climbs in pitch, so a wave reads as a swarm not a stutter. */
      streakStep: 1.12, streakMax: 4, streakResetAfter: 1.2,
      cooldown: 0.16
    },

    /** Hostile got past. Quiet, receding, no drama. */
    foeEscape: { hz: 1400, drop: 300, dur: 0.5, gain: 0.05, cooldown: 0.3 },

    /**
     * Ore shatter. Pitch is the ore's own note, so a child learns the three
     * by ear. Ferrite is a dull iron crunch, cobalt sits in the middle, and
     * aetherite is bright and rings on.
     */
    ore: {
      ferrite:   { hz: 190, ring: 0.16, noiseHz: 900,  noiseQ: 1.1, tone: 0.55 },
      cobalt:    { hz: 285, ring: 0.24, noiseHz: 1500, noiseQ: 1.4, tone: 0.75 },
      aetherite: { hz: 430, ring: 0.42, noiseHz: 2300, noiseQ: 1.8, tone: 0.95 },
      /** Fallback for an ore type that did not exist when this was written. */
      fallback:  { hz: 260, ring: 0.22, noiseHz: 1400, noiseQ: 1.3, tone: 0.7 },
      /** Inharmonic ratios. These are what make it a shard and not a note. */
      partials: [1, 1.58, 2.41],
      partialGains: [1, 0.5, 0.28],
      crackDur: 0.09,
      crackGain: 0.3,
      toneGain: 0.16,
      /** The little "got it" pip that follows a successful mine. */
      pipMul: 1.5, pipDelay: 0.055, pipDur: 0.1, pipGain: 0.1,
      /** Flying into a chunk shatters it too, but quieter. The hit carries it. */
      crashScale: 0.4,
      cooldown: 0.03
    },

    /** Hold full. The shatter happens, then the answer is no. */
    holdFull: {
      shatterScale: 0.5,
      hz: 210, drop: 150, dur: 0.11, gap: 0.1, lowpassHz: 900, gain: 0.13,
      cooldown: 0.45
    },

    /** Taking hull damage. A common thud, plus a layer that names the cause. */
    damage: {
      thudHz: 90, thudDrop: 38, thudDur: 0.3, thudGain: 0.3,
      bedHz: 500, bedDur: 0.2, bedGain: 0.12,
      /** Louder for a bigger hit, but only within these bounds. */
      refAmount: 10, gainMin: 0.7, gainMax: 1.25,
      duck: 0.3, duckHold: 0.1,
      cooldown: 0.05,
      rock:  { hz: 700, q: 0.8, dur: 0.28, gain: 0.16 },
      bolt:  { hz: 620, drop: 180, dur: 0.12, gain: 0.1, bpHz: 900, bpQ: 4 },
      ram:   { hz: 340, ratio: 2.76, index: 4, dur: 0.7, gain: 0.12 },
      grab:  { hz: 160, drop: 120, dur: 0.09, gain: 0.12, lowpassHz: 800 }
    },

    /** Hull is getting low. Fires once per leg, on the way down only. */
    hullAlarm: { at: 0.25, hz: 720, dur: 0.16, gap: 0.2, reps: 3, gain: 0.09 },

    /** Repairs. Warm, and quiet enough to be a nice surprise. */
    heal: { notes: [440, 554, 659], dur: 0.18, gap: 0.09, gain: 0.07 },

    /**
     * Run aborted. There is no hard fail in this game, so this is a heavy
     * sigh and a turn for home, not a death.
     */
    abort: {
      groanHz: 200, groanDrop: 42, groanDur: 1.2, groanLowpassHz: 500, groanGain: 0.2,
      boomHz: 400, boomDur: 0.9, boomGain: 0.22,
      bellHz: 180, bellDur: 1.6, bellDelay: 0.9, bellGain: 0.1,
      duck: 0.6, duckHold: 1
    },

    /**
     * Wave klaxon. Two alternating tones, the shape every child already reads
     * as an alarm. Lowpassed hard so it is urgent without being piercing.
     */
    klaxon: {
      hzHigh: 415, hzLow: 293,
      /** Which tone each blast uses. */
      pattern: [1, 0, 1],
      blast: 0.34, gap: 0.07,
      /** Each blast droops at the end, like real air running out. */
      droop: 0.97,
      lowpassHz: 1250, lowpassQ: 3,
      gain: 0.2, subGain: 0.4,
      duck: 0.45,
      cooldown: 2,
      /** How long a warn keeps the klaxon from firing again on wave:start. */
      warnWindow: 3
    },

    /** Wave landing, when the klaxon already sounded the warning. */
    waveStart: { hz: 55, dur: 0.7, gain: 0.16, noiseHz: 200, noiseDur: 0.8, noiseGain: 0.1 },

    /** Wave cleared. Rising bells, longer and fuller for the last one. */
    waveClear: {
      notes: [523, 659, 784], lastNote: 1046,
      ratio: 1.41, index: 3, dur: 0.9, lastDur: 1.4, gap: 0.11, gain: 0.11
    },

    /** Cast off. A ship's horn: low, warm, and nothing like the klaxon. */
    legStart: { hz: 98, fifthMul: 1.5, fifthGain: 0.45, dur: 0.7, lowpassHz: 600, gain: 0.22 },

    /** The dock is in sight. A bell heard across open sky. */
    dockApproach: { hz: 392, ratio: 1.41, index: 2, dur: 2.2, lowpassHz: 2000, gain: 0.08 },

    /**
     * Moored. The payoff sound of the whole loop, so it gets a real bell:
     * an FM pair on an inharmonic ratio, struck twice, over a low body.
     */
    dockMoor: {
      hz: 587, ratio: 1.41, index: 6, indexDecay: 0.35, dur: 2.6, gain: 0.2,
      strike2Delay: 0.42, strike2Index: 4, strike2Gain: 0.14,
      bodyHz: 147, bodyDur: 2, bodyGain: 0.08,
      clankHz: 1800, clankQ: 2, clankDur: 0.12, clankDelay: 0.05, clankGain: 0.1,
      duck: 0.4, duckHold: 0.5,
      /** If nothing moored us, leg:end rings it anyway after this long. */
      fallbackWindow: 4
    },

    /** Paid. Two bright bells, a shimmer of coin, and the stamp of the ledger. */
    deliver: {
      notes: [784, 1046], ratio: 3.5, index: 3,
      durs: [0.6, 0.9], gains: [0.16, 0.14], gap: 0.1,
      shimmerHz: 3800, shimmerQ: 2.5, shimmerDur: 0.25, shimmerGain: 0.06,
      stampHz: 110, stampDrop: 55, stampDur: 0.3, stampGain: 0.14,
      duck: 0.35, duckHold: 0.3
    },

    /* ---------- deck and menus ---------- */

    click:  { hz: 520, dur: 0.05, gain: 0.05, tickHz: 2000, tickQ: 2, tickDur: 0.02, tickGain: 0.05, cooldown: 0.03 },
    deny:   { hz: 150, dur: 0.08, gap: 0.1, lowpassHz: 700, gain: 0.12, cooldown: 0.2 },
    craft:  {
      clankHz: 1200, clankQ: 1.5, clankDur: 0.1, clankGain: 0.12,
      steamHz: 2600, steamDrop: 900, steamDur: 0.5, steamGain: 0.07,
      pipHz: 440, pipRise: 660, pipDur: 0.2, pipDelay: 0.1, pipGain: 0.08
    },
    job:    {
      thunkHz: 160, thunkDrop: 80, thunkDur: 0.14, thunkGain: 0.18,
      bedHz: 900, bedDur: 0.09, bedGain: 0.1,
      pipHz: 660, pipRatio: 1.41, pipIndex: 2, pipDur: 0.5, pipDelay: 0.08, pipGain: 0.1
    },
    buy:    {
      pips: [400, 500, 620], pipDur: 0.05, pipGap: 0.05, pipGain: 0.07,
      bellHz: 880, bellRatio: 3.5, bellIndex: 3, bellDur: 0.5, bellDelay: 0.16, bellGain: 0.12
    },
    /** Swapping the camera. A physical clunk, because it is a real lever. */
    view:   { hz: 220, drop: 140, dur: 0.08, gain: 0.1, bedHz: 1400, bedDur: 0.05, bedGain: 0.06 },

    /* ---------- the grabber ---------- */

    /** Wind up. A rising servo whir that says "shoot me, quickly". */
    latch: {
      clankHz: 900, clankQ: 1.5, clankDur: 0.09, clankGain: 0.13,
      hz: 110, rise: 300, windup: 0.9, lowpassHz: 1400, lowpassQ: 2,
      tremoloHz: 24, tremoloDepth: 0.5, gain: 0.15,
      /** Hard stop, in case nothing ever tells us the wind up finished. */
      maxHold: 4
    },

    /** It got something. Nasty, downward, unmistakably a loss. */
    steal: {
      slurpHz: 420, slurpDrop: 90, slurpDur: 0.35, slurpLowpassHz: 900, slurpGain: 0.16,
      clunkHz: 140, clunkDrop: 60, clunkDur: 0.25, clunkGain: 0.2,
      duck: 0.35, duckHold: 0.2
    },

    /** Shot off in time. Bright, rising, a save. */
    shakeoff: {
      clangHz: 700, clangRatio: 2.76, clangIndex: 5, clangDur: 0.7, clangGain: 0.16,
      pipHz: 520, pipRise: 880, pipDur: 0.18, pipDelay: 0.06, pipGain: 0.1
    },

    /**
     * The hauler. Everything about it is bigger, lower and slower than a
     * drifter, including the sound of shooting its armour and missing.
     */
    hauler: {
      spawnHz: 70, spawnDrop: 46, spawnDur: 1.4, spawnLowpassHz: 500, spawnGain: 0.22,
      /** An octave under the horn, for the weight a phone speaker cannot do. */
      spawnSubMul: 0.5, spawnSubGain: 0.5,
      /** Armour. A dead clang that says plainly that nothing happened. */
      blockHz: 260, blockQ: 2.5, blockDur: 0.12, blockGain: 0.14,
      blockPipHz: 300, blockPipDrop: 220, blockPipDur: 0.09, blockPipGain: 0.09,
      /** The drive pod. A real hit, and it rings. */
      weakHz: 520, weakRatio: 1.41, weakIndex: 4, weakDur: 0.5, weakGain: 0.15,
      /** Going down. Long, low and worth the trouble. */
      dieHz: 700, dieDrop: 80, dieDur: 1.6, dieGain: 0.3,
      groanHz: 260, groanDrop: 34, groanDur: 1.5, groanLowpassHz: 600, groanGain: 0.2,
      /** The thing hitting the cloud deck somewhere a long way below. */
      subHz: 90, subDrop: 34, subDur: 0.8, subGain: 0.22,
      /** Its shells are heavier than a stinger bolt. */
      shellHz: 420, shellDrop: 150, shellDur: 0.24, shellGain: 0.13,
      duck: 0.4, duckHold: 0.6
    },

    /** A system knocked out, and the moment the crew get it back. */
    system: {
      downHz: 420, downDrop: 90, downDur: 0.7, downLowpassHz: 900, downGain: 0.16,
      grindHz: 300, grindQ: 1.2, grindDur: 0.6, grindGain: 0.12,
      upHz: 330, upRise: 660, upDur: 0.28, upGain: 0.1
    },

    /** Repairs made in flight. Steam, a spanner, and the hull coming back. */
    patch: {
      hissHz: 1800, hissDrop: 500, hissDur: 0.45, hissGain: 0.09,
      clankHz: 800, clankQ: 1.5, clankDur: 0.09, clankGain: 0.1
    },

    /** Ore lined up to hit us. Said once a leg, so it teaches and then stops. */
    rockNear: { hz: 640, dur: 0.1, gap: 0.13, reps: 2, gain: 0.1 },

    /** Sold on the deck. Coin, and no ceremony. */
    sell: {
      notes: [660, 880], ratio: 3.5, index: 3, dur: 0.45, gap: 0.08, gain: 0.12,
      shimmerHz: 3400, shimmerQ: 2.5, shimmerDur: 0.2, shimmerGain: 0.05
    },

    /** Tutorial beats. Warm, small, and easy to stop noticing. */
    tutorial: {
      stepHz: 587, stepRatio: 1.41, stepIndex: 2, stepDur: 0.6, stepGain: 0.09,
      rewardNotes: [659, 880], rewardDur: 0.7, rewardGap: 0.1, rewardGain: 0.11,
      doneNotes: [523, 659, 784, 1046], doneDur: 1.1, doneGap: 0.12, doneGain: 0.12
    }
  }
};
