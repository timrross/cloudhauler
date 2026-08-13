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

export const RECIPES = [
  { id: 'valve',   name: 'Pressure Valve', cost: { ferrite: 3, cobalt: 1 },    basePay: 42 },
  { id: 'coil',    name: 'Lamp Coil',      cost: { cobalt: 2, aetherite: 2 },  basePay: 55 },
  { id: 'ballast', name: 'Ballast Charge', cost: { ferrite: 4, aetherite: 2 }, basePay: 62 }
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
  /** seconds of flight from home buoy to dock */
  length: 70,
  /**
   * How fast the world streams at the player, units per second.
   * This is an airship, not a jet. It should feel like a heavy thing
   * pushing through cloud, with time to look around and pick a target.
   */
  forwardSpeed: 34,
  /** waves per leg */
  maxWaves: 4,
  /** seconds before the first wave, and between a clear and the next wave */
  waveGap: 9,
  /** hostiles in wave n = base + n */
  waveSizeBase: 2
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
  bobRate: 1.15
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
  slugFoeRadius: 2.1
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
  /** damage for flying into a chunk */
  crashDamage: 6,
  /** collision radius against the ship */
  shipHitRadius: 1.6,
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
    weight: 0.45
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
  /** the radial test is padded by this factor, generous on purpose */
  forgiveness: 1.9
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

export const UPGRADES = {
  repair: { cost: 40,  perMissingHull: 1.6, minCost: 10 },
  hold:   { cost: 150, amount: 12 },
  gun:    { cost: 220 },
  plate:  { cost: 200, amount: 25 }
};

/* ============================================================
   PRESENTATION
   ============================================================ */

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
    shakeRate: 14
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
  dialRadius: 0.058,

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
  holdWarnAt: 0.85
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
  cloudRecycleZ: 40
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
   PERSISTENCE
   ============================================================ */

export const SAVE_KEY = 'cloudhauler.save.v1';
export const SAVE_VERSION = 1;
/** Debounce window for writes, milliseconds. */
export const SAVE_DEBOUNCE_MS = 400;
