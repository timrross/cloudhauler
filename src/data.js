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

/** A dock that pays this much over the rate for a crate is said to want it. */
export const WANTS = 1.3;

/**
 * WHERE THE STATIONS ARE, on the planet, in units. x is east, z is SOUTH (north
 * is -z), y is height above the altimeter's datum.
 *
 * Laid out so that from anywhere there are two or three docks within about a
 * minute and a half at full ahead, in different directions, and a couple that
 * are a proper journey of three minutes. Full ahead is LEG.forwardSpeed.
 *
 * HEIGHTS ARE WHOLE STEPS OF SKY.cloudLayerGap, give or take a few units. That
 * puts every berth at the same place between two decks of cloud, which is
 * clear air. Half a step would moor her inside one.
 *
 * `ore` is what the sky round a station is made of, as weights in the order of
 * ORE_KEYS. Between two docks it is a blend, so a pilot who wants aetherite
 * flies where the aetherite is. `pays` is what a dock gives for a spare crate,
 * against the going rate: above WANTS it says so on the chart. Kept so that no
 * station both sits on an ore and pays most for what is made of it, or there
 * would be no reason to leave. `known` is the line a pilot would say about it.
 */
export const PLACES = {
  'Cinder Dock':  { x: 0,     y: 0,    z: 0,     ore: [5, 3, 2], pays: { valve: 1.0, coil: 1.0, ballast: 1.0 }, known: 'Where every pilot starts. Buys a bit of everything.' },
  'Kettle Bay':   { x: -1500, y: 10,   z: -1250, ore: [2, 6, 2], pays: { valve: 1.7, coil: 0.6, ballast: 1.0 }, known: 'Steam and pipework. Always short of valves.' },
  'Vaneport':     { x: 400,   y: 300,  z: -2500, ore: [2, 3, 5], pays: { valve: 1.0, coil: 0.7, ballast: 1.6 }, known: 'High and windy. Pays well for ballast.' },
  'Low Hollow':   { x: 2100,  y: -300, z: 500,   ore: [6, 2, 2], pays: { valve: 0.7, coil: 1.7, ballast: 0.8 }, known: 'Deep and dark. Pays well for lamp coils.' },
  'Ochre Reach':  { x: -2000, y: -10,  z: 1300,  ore: [8, 1, 1], pays: { valve: 0.6, coil: 1.4, ballast: 1.3 }, known: 'Miners. Red rock as far as you can see.' },
  'Brass Pillar': { x: 3200,  y: 5,    z: -2300, ore: [2, 7, 1], pays: { valve: 1.5, coil: 1.3, ballast: 0.6 }, known: 'A rich old dock with a lot of engines.' },
  'Stormhook':    { x: -1100, y: 600,  z: -4400, ore: [1, 2, 7], pays: { valve: 1.4, coil: 1.6, ballast: 1.4 }, known: 'The far edge. Pays more, because few go.' }
};

/**
 * DRIFTER COUNTRY. Danger is a place, not a clock.
 *
 * Each is a round patch of sky, by its middle and its radius over the ground,
 * at any height. Drifters come often and in numbers inside, and seldom
 * outside. It is on the chart, so going through is a pilot's own decision, and
 * there is a reason to: the ore there has not been picked over, and the
 * contracts for docks beyond it pay for the trouble.
 *
 * Placed across the long hauls and the Long Wind, and never on the four short
 * runs out of Cinder Dock, which are where a new pilot learns.
 */
export const COUNTRY = [
  { name: 'The Teeth',     x: -1350, z: -2850, r: 780 },
  { name: 'The Long Dark', x: -330,  z: -3450, r: 560 },
  { name: 'Rust Shoals',   x: 2650,  z: -950,  r: 760 }
];

/**
 * THE WINDS. Rivers of fast air that a pilot can get into and ride.
 *
 * Each is a line of planet positions it flows along, in order. `loop` joins
 * the end to the start. In the middle she is carried at `push` on top of her
 * own way, which nearly doubles it; it fades to nothing between `core` and
 * `edge` units from the line. `hold` draws her gently to the middle while she
 * is flying along it, so staying in takes a light hand. It only carries a ship
 * under way: one that has stopped to mine is not blown off her rock.
 *
 * They go ONE WAY, which is the point: the fast way to a dock is often not
 * the short way. They pass every station at a distance, never through a berth.
 */
export const WIND = {
  push: 30,
  core: 62,
  edge: 120,
  hold: 0.12,
  /** how much of her way has to be along the wind, as a cosine, for it to take her at all, and wholly */
  across: 0.45,
  along: 0.8,
  /** and none of it takes her this near a dock, which stands out of the wind */
  shelter: 380,
  /** units between the points the line is worked out at */
  step: 90,
  rivers: [
    { name: 'The Long Wind', loop: true, path: [
      [-2290, 40, 1420], [-2280, 60, 900], [-1980, 90, -200], [-1760, 90, -1300], [-1600, 260, -2700], [-1440, 540, -4250],
      [-1180, 610, -4740], [-720, 600, -4600], [-300, 520, -3900], [620, 380, -2700], [1900, 200, -2620], [3300, 90, -2540],
      [3480, 60, -2000], [2900, -120, -700], [2540, -230, 420], [2180, -240, 840], [1600, -190, 760], [700, -60, 330],
      [-900, 40, 1080], [-1720, 40, 1600]
    ] },
    { name: 'The Drop', loop: false, path: [
      [190, 330, -2560], [150, 260, -1900], [210, 130, -1000], [200, 60, -150]
    ] }
  ]
};

/**
 * THE DEEP. Below the lowest deck the ore is as thick as it ever was, because
 * nobody stays long: past `from` the pressure starts taking plates off her, a
 * plate every `slow` seconds at first and every `fast` by `full`. All heights
 * are planet heights. The altimeter reads NAV.altitudeDatum more.
 */
export const DEEP = {
  /** the ore gets thick from here down */
  ore: -390,
  /** she starts to creak, and is told so, before anything is lost */
  warn: -430,
  from: -480,
  full: -760,
  slow: 9,
  fast: 2.5
};

/**
 * TELLING HER ABOUT ALL THREE. See flight/air.js, which picks the words.
 */
export const AIR = {
  /** where on the speed dial full ahead stands, as a share of its sweep. The
      rest of it is the wind's, and COCKPIT.dialFaces.speed is painted to match. */
  dialFull: 0.7,
  /** where on the pressure bar plates start to go. Under it she is only creaking. */
  barBites: 0.35,
  /** a line that has waited this long for its turn is not worth saying, seconds */
  newsKeeps: 5,
  /** and going in and out of one wind is only remarked on this often, seconds */
  windAgain: 15,

  /**
   * Whether a wind is worth telling her about for a trip. She is taken to make
   * `share` of what the wind could give her, with `settle` seconds lost getting
   * into it, and it has to save this many seconds and this much of the trip.
   */
  share: 0.85,
  settle: 5,
  worthSeconds: 12,
  worthShare: 0.12,

  /**
   * BEING SHOWN THE WAY BY A WIND. Until she is within `join` of where to get
   * in she is pointed at that place, and after that at the river `lead` points
   * further on, so that the mark leads her round the bends. Further off it than
   * `lost` and the way is worked out again from where she is.
   */
  join: 240,
  lead: 4,
  lost: 650,
  /** and seconds out of a wind's hold before it is said to have let go */
  slack: 2,

  /** a dock lower than this has the deep near enough under it to be worth a word */
  deepNear: -200,

  /** what the pressure does to the cabin: how far it shakes at its worst, units, and how fast */
  shake: 0.0035,
  shakeRate: 31
};

/* ============================================================
   STARTING STATE
   ============================================================ */

/**
 * Hull is counted in PLATES, not in a hundred abstract points.
 *
 * A hundred point hull with nine point bolts is a number a child cannot hold
 * in their head and cannot do arithmetic on: "seventy three" tells them
 * nothing about how many more hits they have in them. Thirty plates and a
 * bolt that costs one of them does, and the same rescale is what stops a leg
 * ending as fast as it did. Bolts were the killer, roughly fifteen a leg at
 * nine points each, which is more than a whole hull. At one plate each they
 * are half of one.
 *
 * Every threshold in the game that reads the hull does so as a FRACTION of
 * the maximum, so this scale can move again without chasing constants around.
 * The two that are not fractions, the abort floor and the refit price, sit
 * next to their own comments below.
 */
export const START = {
  scrip: 0,
  hull: 30,
  hullMax: 30,
  hold: 24,
  gunLevel: 1,
  beamLevel: 1,
  /** Default camera. Cockpit is the headline view, chase is the alternative. */
  view: 'cockpit',
  /** where a new pilot is moored, and an old logbook that never said */
  at: 'Cinder Dock'
};

/* ============================================================
   THE FLIGHT LEG
   ============================================================ */

export const LEG = {
  /**
   * Top speed, units per second, reached only at full throttle.
   *
   * This is an airship, not a jet. It should feel like a heavy thing pushing
   * through cloud, with time to look around and pick a target.
   */
  forwardSpeed: 34,

  /**
   * What one world unit is worth to the player, for anything that shows a
   * speed or a distance. The waypoint already calls a unit a metre and reads
   * the run out in kilometres, so a unit per second is a metre per second and
   * the speedo reads in km/h off the same assumption. Full ahead is 122 km/h,
   * which is a believable number for a freight airship and, more to the
   * point, a number a ten year old has a feel for.
   */
  kmhPerUnit: 3.6,

  /* ---------- throttle ----------
   *
   * The ship does not move until the pilot asks it to. Holding forward winds
   * the engines up, releasing lets her coast down to a stop. A gas bag the
   * size of a house does not change its mind quickly, so both take a while,
   * and that weight is the whole point of flying a hauler.
   *
   * Because speed is now the player's business, a leg is measured in
   * DISTANCE rather than in seconds. Sitting still costs you nothing but time,
   * and the dock never gets any closer. There is no clock on it at all: a
   * pilot who has had enough calls for a tow (`callTow`, flight/update.js).
   */

  /**
   * How near the berth counts as arriving, in units.
   *
   * The run is no longer "cover this much ground", it is "get to that place".
   * She flies where she likes now, so ground covered says nothing about
   * whether she is any closer. Generous, because a ten year old should not
   * have to thread a needle to finish a run.
   */
  arriveWithin: 34,
  /**
   * Seconds between touching the berth and the ledger going up.
   *
   * Long enough that arriving reads as mooring rather than as the screen
   * changing under you, short enough that she has not sailed out the far side
   * before anything happens.
   */
  moorSettle: 1.1,
  /**
   * How far she has to get from the berth she left before coming near a berth
   * counts as arriving at it. She casts off from the middle of one.
   */
  leaveBeyond: 110,
  /** seconds of held forward to go from a standstill to full speed */
  spoolUpSeconds: 4.5,
  /** seconds to coast from full speed back to a standstill */
  spoolDownSeconds: 6.0,
  /** braking is faster than coasting, but only just */
  brakeSeconds: 3.0,
  /** below this fraction of top speed she is treated as stopped */
  stoppedBelow: 0.02,
  /**
   * THE RUN IS A HAUL, NOT A GAUNTLET.
   *
   * It used to be four waves a leg, the first after seven seconds and the
   * rest four to seven seconds apart, three hostiles rising to six: eighteen
   * things to shoot in an eighty second run, with never ten seconds together
   * in which nothing was coming. That is a shooting game with some ore in it.
   * The game this is meant to be is the other way up: she mines, she builds
   * cargo on the way, and now and then something turns up that has to be seen
   * off. So in open sky the visits are small ones, with most of a minute
   * of clear sky around them, and the sky says CLEAR while it is.
   *
   * Everything about a wave is still here to be turned back up.
   * `firstWaveGap` is the quiet before the first and `waveGap` the quiet after
   * one is cleared, both by a clock that runs at a rate set by where she is. `waveGapStep` shortens that gap
   * with each wave cleared, and is nought now, so the run does not wind
   * itself up. `waveSizeBase` plus the wave's number is how many arrive.
   *
   * `firstWaveGap` must stay above about seven seconds: the chunk warning
   * trial flies for that long and counts every blow as a chunk.
   */
  /**
   * How fast that clock runs, which is where danger being a place comes in:
   * `quiet` in open sky, `wild` in the middle of drifter country, and stopped
   * altogether within `noWavesWithin` of a dock, whose guns see to it.
   */
  quietRate: 0.55,
  wildRate: 1.35,
  /** seconds of quiet before the first wave */
  firstWaveGap: 24,
  /** seconds between a clear and the next wave, before the ramp below */
  waveGap: 26,
  /** each cleared wave brings the next one this much sooner. Nought: it does not build. */
  waveGapStep: 0,
  /** never less breathing room than this */
  waveGapMin: 18,
  /** seconds before a wave lands that the klaxon goes */
  waveWarnAt: 4,
  /**
   * How long before a wave the bar at the top stops saying the sky is clear
   * and starts counting it in. Most of a leg is quiet now, and a clock
   * running down to the next fight for the whole of that quiet tells a pilot
   * the mining is only the wait between fights.
   */
  waveAlertAt: 9,
  /**
   * How many come: one, or two half the time, in open sky, and up to
   * `waveSizeWild` more in the middle of drifter country.
   */
  waveSizeBase: 1,
  waveSizeWild: 2,

  /**
   * Waves stop being launched once she is this near the dock, so a run cannot
   * be held open by something that only just arrived.
   */
  noWavesWithin: 260
};

/**
 * Heading, height and climb, as the instruments show them.
 *
 * The world has no ground, so there is no true zero to measure a height from,
 * and the buoy sits at y = 0. Reading that as nought would have a pilot who
 * dipped under the buoy flying at a negative height, which is a thing no
 * altimeter has ever said. So the buoy is given a height of its own and
 * everything is read off that.
 */
export const NAV = {
  /** what the altimeter reads at the home buoy, units */
  altitudeDatum: 2000,
  /** the height readout moves in steps of this, so it is not a blur of digits */
  altitudeStep: 10,
  /** rate of climb that puts the needle hard over, units per second */
  climbFull: 14,
  /** below this she is called level, so the arrow does not flicker in a cruise */
  climbDeadband: 1.2,
  /**
   * How much of her nose has to be over the ground, as a squared length,
   * before she is said to have a heading at all. Standing on her tail she has
   * none, and the compass holds its last reading.
   */
  headingFloor: 0.0004,
  /** how much of the compass card the strip shows at once, degrees */
  compassSpan: 120
};

/** The chart, on the deck and in the air. See ui/chart.js. */
export const CHART = {
  /** times are said to the nearest this many seconds, because nobody flies to the second */
  timeStep: 5,
  /** a dock within this much of her height is called level with her, units */
  sameHeight: 40,
  /** how many rings are drawn round her, one for each minute at full ahead */
  rings: 2,
  /** squares of the grid, units */
  grid: 1000,
  /** room left round the outermost docks for their names, pixels */
  pad: { side: 48, top: 46, bottom: 60 },
  /** a map narrower than this is a phone's, and its names are set smaller, pixels */
  smallBelow: 400,
  /** and one shorter than this has room for names and nothing else */
  terseBelow: 320,
  padTerse: { side: 48, top: 36, bottom: 34 },
  /** how far apart the lumps of rock are strewn in drifter country, units. Each is the ore she would find there. */
  rockGap: 230,
  /** how far apart the arrow heads are along a wind, units */
  arrowGap: 1100,
  /** how far the dark spreads round a dock that stands just over the deep, units */
  deepReach: 900,
  /** how far a dock's own ore colours the sky round it, units, and how strongly at the most */
  tintReach: 1700,
  tint: 0.85
};

/** The box the player may fly inside. */
export const BOUNDS = { x: 15, y: 8 };

export const SHIP = {
  /**
   * How high the gas bag rides above the gondola.
   *
   * The cab is UNDERSLUNG: it hangs off the envelope on cables rather than
   * being buried in it. This number is the gap, and it is why looking up from
   * the pilot's seat shows a deckhead and then a bag, never open sky.
   */
  envelopeY: 2.05,

  /**
   * How hard she answers the helm, in radians per second squared.
   *
   * SHE TURNS, she does not slide. A and D swing the nose left and right, W
   * and S bring it up and down, and the throttle sends her wherever it is
   * pointing. Steering is an angular acceleration now rather than a sideways
   * shove, and these decide whether a heavy ship feels heavy or feels stuck.
   *
   * With the damping below, yaw settles at about fifty degrees a second held
   * hard over: brisk enough to come round onto a new bearing, not so brisk
   * that she pirouettes. Pitch is deliberately lazier, because a gas bag does
   * not stand on its nose.
   */
  yawAccel: 5.2,
  pitchAccel: 3.4,
  /**
   * Per frame retention on the turn rates, 60fps normalised, exactly as
   * `damping` is for speed. Lower is heavier. She has to carry a turn a
   * little past the key coming up, or the helm feels like a switch rather
   * than a rudder.
   */
  turnDamping: 0.88,
  /**
   * SHE RIGHTS HERSELF. See `levelShip` in flight/pose.js.
   *
   * `levelRoll` is how fast any roll comes off, per second, and it is always
   * on: at 3 a ship on her ear is upright again in about a second. There is
   * no roll control, so roll is only ever left over from pitching and yawing
   * together, and it used to stay for the rest of the leg.
   *
   * `levelPitch` is how fast her nose comes back to the horizon, per second,
   * once the pilot lets go of climb and dive. Slower, so a climb eases out
   * and does not snap. `levelPitchBelow` is how little helm counts as having
   * let go, for a pointer that is resting near the middle and not quite on
   * it. Set either rate to nought to switch that half off.
   */
  levelRoll: 3,
  levelPitch: 1.1,
  levelPitchBelow: 0.12,
  /**
   * SHE IS TRIMMED FOR THE DOCK. With a course set, and her nose within
   * `trimAhead` of it, what she settles back to is not the horizon but the
   * line to the berth, as much as `trimMost` up or down. Docks stand at
   * different heights, and without this a climb of a few degrees had to be
   * tapped in by hand all the way there: 68 presses to the furthest one. The
   * pilot still points her at it, and still flies her anywhere else.
   */
  trimAhead: 0.9,
  trimMost: 0.46,
  /**
   * As far up or down as the helm will take her nose, and how much short of
   * that it starts to go heavy. An airship does not loop.
   */
  noseMost: 0.96,
  noseHeavy: 0.3,
  /**
   * Seconds she goes on holding her nose where it is after the mining beam
   * was last held or last had hold of a chunk. A chunk is a few seconds of
   * holding the beam on it, and the helm sets a RATE of climb, not an angle:
   * with her nose drifting back to the horizon the moment the keys were let
   * go, a chunk above or below her could not be lined up, let alone held.
   * While the pilot has the beam button down, and while she is cutting, she
   * stays where she is pointed.
   */
  levelPitchBeamHold: 1.2,
  /** per frame velocity retention, applied as a 60fps-normalised damping */
  damping: 0.90,
  /**
   * How far she leans into it. From inside a cockpit with no horizon to speak
   * of, the lean is most of what makes a turn read as a turn at all.
   */
  bankPerYaw: 0.42,
  /**
   * SHE LEANS HARDER THE FASTER SHE IS GOING.
   *
   * The lean into a turn was the same at a crawl as at full ahead, which is
   * not how anything that flies behaves: a ship barely under way swings her
   * nose round almost upright, and one at full ahead has to lay over to make
   * the same turn. So the lean above is multiplied by `bankAtRest` when she
   * is stopped, rising to `bankAtFull` at full ahead. Under one is less lean
   * than there used to be and over one is more.
   *
   * This is the lean drawn on the hull and felt in the cabin. It is not the
   * roll that `levelRoll` takes off, which was only ever an accident.
   */
  bankAtRest: 0.2,
  bankAtFull: 1.7,
  /**
   * How fast the propellers turn, radians a second, moored and at full
   * ahead. They used to turn at one rate whatever she was doing.
   */
  propIdle: 7,
  propFull: 34,
  /*
   * HER SHAPE, from here to `thruster`.
   *
   * She is modelled in Blender by models/airship.py, which reads these
   * numbers. The game reads some of them too, for where the propellers, the
   * flames and the beam go. So a change here wants `npm run models` after it,
   * or she will not match herself.
   */
  /**
   * THE GAS BAG. `length` nose to tail and `radius` at her fullest, which is
   * `fullest` of the way aft: well forward of the middle, as on anything
   * built to go through air. `squash` is her height as a share of her beam.
   * `tail` is how fine she draws out aft, higher for a longer, sharper tail.
   */
  envelope: {
    length: 7.5,
    radius: 1.5,
    squash: 0.78,
    fullest: 0.38,
    tail: 0.72
  },
  /**
   * THE TAIL FINS, four in a cross.
   *
   * Each starts `rootZ` astern of her middle and `rootIn` out from her
   * centreline, which is inside the bag, and is `rootChord` long there. Its
   * leading edge rakes back by `sweep` on the way out to `span`, where it is
   * `tipChord` long. `hinge` is how far back the rudder's hinge line is.
   */
  fin: {
    rootZ: 2.05,
    rootIn: 0.1,
    rootChord: 1.5,
    tipChord: 0.6,
    sweep: 0.8,
    span: 1.22,
    hinge: 0.98
  },
  /**
   * WHAT STEERS HER: the rudders and elevators on the tail, the ailerons on
   * the wings and a small rudder on each winglet. They follow the helm, not
   * the turn, so they go over the moment a key is down and she comes round
   * after them.
   *
   * The first four are how far each goes at full helm, in degrees. `quick` is
   * how fast they get there: they are most of the way over in one part in
   * `quick` of a second. `at` and `along` are where a hinge starts and which
   * way it runs, on her starboard side; models/airship.py checks them against
   * the wing and says what they should be if she is changed.
   */
  flaps: {
    rudderDeg: 26,
    elevatorDeg: 24,
    aileronDeg: 20,
    wingletDeg: 20,
    quick: 9,
    aileron: { at: [0.675, -0.162, 1.274], along: [0.999, 0.044, -0.01] },
    winglet: { at: [1.85, -0.265, 1.121], along: [0.087, 0.907, 0.412] }
  },
  /**
   * The gondola's paint: the topsides, the red lead on her bottom and the
   * frames that stand proud of her plating. The cabin pod's outer
   * skin takes the same topsides and bottom, so the two are one vessel.
   */
  paint: {
    /*
     * CREAM, not steel. Everything on her that faces away from the sun is
     * lit only by what comes up off the deep, which is dim and red, and a
     * steel grey hull in that light is a black one: her whole side was a
     * silhouette from three quarters of the places she is looked at from.
     * A pale hull still has a colour in shadow.
     */
    side: 0xd9cdb0,
    belly: 0xa8472f,
    rib: 0xb9ad92
  },
  /** THE ENGINE PODS. `x` out from her centreline, `y` below it, and `front` where the propeller's boss is. */
  nacelle: { x: 1.3, y: -0.2, front: 0.27 },
  /**
   * THE PROPELLERS. `blades` of them, reaching `radius` from the middle,
   * `chord` across at their widest and `tip` of that at the end. `hub` is
   * the size of the boss and `spinner` how long its point is. `blur` is how strongly the disc of
   * a propeller at full revs shows.
   */
  prop: {
    blades: 3,
    radius: 0.62,
    chord: 0.2,
    tip: 0.45,
    hub: 0.1,
    spinner: 0.3,
    blur: 0.13,
    colour: 0xaab2b8
  },
  /**
   * THE GUN MOUNTING under the cabin's chin: where it hangs, the size of the
   * gun's barrel and how long it is, how far above the mounting's middle the
   * barrel sits, and the size of the beam's tube. Where the tube's lit mouth
   * is comes from BEAM.emitter, so the beam is drawn out of it.
   */
  gun: {
    y: -1.13,
    z: -1.75,
    barrel: 0.042,
    barrelLength: 1.3,
    barrelY: 0.07,
    emitter: 0.085
  },
  /**
   * THE GONDOLA'S HULL.
   *
   * `stations` are slices across her from bow to stern, each
   * [z, half width, top, keel]. She meets the cabin at the first, is fullest
   * at the second and third, and draws in and up to a blunt stern at the
   * last. Every slice has the same section: `deck` is how much of her width
   * the flat top takes, `shoulder` how far down the side the chamfer under it
   * ends, `chine` how far up from the keel the side turns under, and `keel`
   * how wide the flat bottom is, each as a share.
   *
   * `ports` are where the portholes are, `portRadius` their size and `portGlow`
   * the colour of the light in them.
   */
  hull: {
    stations: [
      [-0.5, 0.56, 0.02, -0.74],
      [0.0, 0.66, 0.02, -0.82],
      [0.7, 0.66, 0.0, -0.8],
      [1.3, 0.52, -0.04, -0.66],
      [1.75, 0.3, -0.1, -0.5],
      [2.0, 0.1, -0.18, -0.38]
    ],
    deck: 0.78,
    shoulder: 0.2,
    chine: 0.4,
    keel: 0.42,
    ports: [0.1, 0.55, 1.0],
    portRadius: 0.09,
    portGlow: 0xffb65a,
    /** where a frame stands proud of the plating, between the portholes */
    ribs: [-0.14, 0.32, 0.78, 1.22],
    /**
     * The landing skids: `x` out from the keel, running from `from` to `to`,
     * hung `drop` under the keel on a leg at each of `legs`.
     */
    skid: { x: 0.3, from: -0.05, to: 1.4, drop: 0.2, legs: [0.2, 1.1] }
  },
  /**
   * THE WINGS AND THE BURNERS on them. See `buildShip` in scene/ship.js.
   *
   * A short wing each side of the gondola carries the engine pod, `wingSpan`
   * out from the gondola's shoulder and `wingChord` fore and aft, centred
   * `wingZ` astern of her middle. On the back of each is a nozzle, and out of
   * it a flame: `flameIdle` units long when she is stopped and `flameFull` at
   * full ahead, trembling by `flicker` of its length. What it is like, and the
   * smoke after it, is in `exhaust` below.
   */
  thruster: {
    wingSpan: 1.25,
    wingChord: 1.15,
    /** how far the leading edge rakes back by the tip, and the chord there */
    wingSweep: 0.32,
    wingTipChord: 0.7,
    wingZ: 1.0,
    nozzleRadius: 0.24,
    nozzleLength: 0.5,
    flameIdle: 0.28,
    flameFull: 1.4,
    flicker: 0.16,
    flickerRate: 31,
    throatColour: 0xc8642a
  },
  /**
   * WHAT THE ENGINES LEAVE BEHIND THEM. See scene/exhaust.js.
   *
   * `puffs` of smoke to an engine, each let out, blown `reach` astern and
   * worn away, over and over, `rate` times a second: `Idle` is stopped and
   * `Full` full ahead. They start `sizeFrom` across and grow. Each begins as
   * `soot` with fire still in it, which `cools`, and ends as `steam`. How
   * `solid` it is, is what keeps the way ahead in sight from the chase camera.
   * `valve` is where on each pod a little steam gets out as well, from the
   * mouth of its nozzle. `swing` is how far the end of it is thrown in a turn.
   */
  exhaust: {
    puffs: 46, rateIdle: 0.5, rateFull: 1.3,
    reachIdle: 1.1, reachFull: 8.5,
    sizeFrom: 0.17, sizeIdle: 0.42, sizeFull: 1.0,
    solidIdle: 0.4, solidFull: 0.62,
    soot: 0x46301f, steam: 0xe8d4ba, cools: 10,
    valve: [0, 0.3, -0.95], valvePuffs: 7, valveRate: 0.75,
    swing: 2.4
  },
  tiltPerPitch: 0.3,
  /** idle bob, slow and shallow so the ship feels heavy rather than bouncy */
  bobAmp: 0.055,
  bobRate: 1.15,

  /**
   * The ship's own collision radius.
   *
   * Measured off the model rather than guessed: the gas bag is 1.5 at her
   * fullest and the propeller tips reach x = 1.92, so 1.6 sits just outside
   * the hull and just inside the props. Every hazard radius in the game is
   * this plus the hazard's own size.
   */
  hitRadius: 1.6,

  /* ---------- pointer steering ---------- */

  /** screen to aim gain, so nobody has to drag to the very edge of the glass */
  pointerGainX: 1.35,
  pointerGainY: 1.6,
  /**
   * How a finger turns into helm: by how far it has been dragged from where it
   * came down, so a thumb may rest anywhere. `reach` is the drag that is full
   * helm, as a share of the shorter side of the glass and never outside
   * `reachMin` and `reachMax` pixels. The first `dead` of it is nothing, `curve`
   * keeps the middle soft, for lining up on a rock, and `most` is the helm at
   * the end of it, where 1 is a key held down. It was a flat 0.16, and a finger
   * could not bring her round to a dock she had missed.
   */
  finger: { reach: 0.34, reachMin: 100, reachMax: 160, dead: 0.1, curve: 1.4, mostX: 1, mostY: 0.8 },

  /* ---------- damage model ---------- */

  /**
   * How hard a blow reads, in PLATES rather than as a share of the hull.
   *
   * A share was right when the hull was a hundred abstract points and the
   * damage numbers were large. On the plate scale it breaks the moment you
   * bolt armour on: a ram is a tenth of a fresh hull and reads as heavy, then
   * you buy one plate and the same ram is 7.5 per cent and nothing in the
   * game is ever heavy again. What a blow feels like is a fact about the
   * blow, not about how much armour happens to be behind it.
   */
  heavyHitPlates: 3,
  grazeHitPlates: 1,
  /**
   * Plates a blow must cost before it can knock a system out.
   *
   * In plates for the same reason as the two above: as a share of the hull it
   * meant a fully plated ship was immune to battle damage and a fresh one was
   * not, which is backwards and was never intended. One plate means any real
   * hit can cost you the engine, which is what a nine point bolt against a
   * hundred point hull did before the rescale. What makes a knockout rare is
   * the grace window below, not this.
   */
  systemHitPlates: 1,
  /**
   * Chance that a qualifying hit knocks something loose.
   *
   * Down from 0.4, and the reason is worth writing down because the number
   * looks arbitrary. Every blow now clears the bar above, chunk strikes
   * included, where before a chunk was too light to count and a bolt against
   * a plated hull was too. So the same 0.4 landed a failure roughly twice as
   * often as the old game did, on exactly the pilot this rescale was meant to
   * be kinder to. Measured over 120 legs a side, this lands about a third of
   * a failure a leg for a good pilot and two thirds for a poor one, against
   * the old game's half and two thirds.
   */
  systemChance: 0.15,
  /**
   * Seconds after a bolt or a ram lands during which another cannot.
   *
   * Chunks have always had this. Bolts and rams did not, so a barge's two
   * bolt salvo was two plates every time and a stinger could ram her in the
   * same instant its last shot arrived. One blow, a moment to get the ship
   * moving, then the next. Anything that would have hit inside it is spent
   * harmlessly, with its puff, so it is plain that it was let off.
   */
  hitGrace: 0.9,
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
  /** how her own shots are drawn. See the projectiles in scene/entities.js. */
  laser: { core: 0.05, glow: 0.2, length: 3.2, coreColour: 0xf2fff8, colour: 0x6fffb4 },
  /** slug travel speed, units per second */
  slugSpeed: 190,
  /** the shove a slug gives whatever it hits, in units a second for something of mass 1 */
  slugPush: 9,
  /** and how far over it knocks it, radians, for the same */
  slugRoll: 0.7,
  /** how far a slug flies before it fizzles out, units */
  slugRange: 320,
  /**
   * The mouth of the barrel, in her own frame: ahead of and below her centre.
   * Worked out from the mounting, the way models/airship.py builds it.
   */
  muzzle: {
    ahead: SHIP.gun.barrelLength - 0.15 - SHIP.gun.z,
    below: -SHIP.gun.y - SHIP.gun.barrelY
  },
  /** how far along the line of sight a slug starts, so it cannot hit what is inside her */
  muzzleStandoff: 2.4,
  /**
   * How far a slug has flown by the time it is on the line of sight. It is
   * drawn from the mouth of the barrel, a unit below that line, and closes on
   * it over this distance.
   */
  joinSight: 30,
  /**
   * A slug against a chunk of ore.
   *
   * The gun BREAKS ore and wastes it. It is the tool for clearing a chunk out
   * of the way, or for losing your temper with one, and nothing it breaks
   * comes aboard: only the mining beam gathers. A slug hits a chunk when it
   * passes within the chunk's own scale times `slugRockGrip`, plus
   * `slugRockPad` for the slug itself. That is the stone as it is drawn. It
   * used to be two and a half units of slack plus a tenth of a unit for every
   * unit flown, which at a hundred units took any chunk within thirteen of
   * the slug's path, and is why a pilot never had to aim at one.
   */
  slugRockGrip: 1.0,
  slugRockPad: 0.35,
  /** slug hit radius against a hostile */
  slugFoeRadius: 2.1,
  /** slug hit radius against a barge's exposed weak point */
  slugWeakRadius: 1.9,
  /** cooldown multiplier while the gun is jammed */
  jamFactor: 1.9
};

/**
 * THE MINING BEAM.
 *
 * She used to mine with the gun. To make that possible on a ship aimed by
 * swinging a heavy nose, a slug's bite on a chunk had to be made enormous and
 * then made to GROW with range: two and a half units of slack plus a tenth of
 * a unit for every unit flown, so at a hundred units a slug took any chunk
 * within thirteen of where it passed. A pilot could hold the trigger, point
 * roughly at the sky, and the ore came in. Nothing was being aimed at, so
 * nothing was being done.
 *
 * So there are two tools now, and each is honest. The GUN is for hostiles.
 * It will break a chunk of ore that is in the way, but it has to hit the
 * stone to do it and nothing it breaks comes aboard. The BEAM is for ore: it
 * breaks a chunk up AND gathers it in, and does nothing to a hostile. It has no scatter and no slack to speak of: it has to
 * be ON the chunk, and held there while the chunk comes apart.
 *
 * IT IS A STRAIGHT LINE, the way she is looking. From the cabin that is where
 * the pilot's eye is turned; from outside it is down the hull. It does not
 * bend toward a chunk and it has no scatter. A chunk is in the beam when that
 * line passes within the chunk's own scale times `grip`, plus `pad`, which is
 * the stone as drawn and the width of the beam itself. `range` is how far it
 * reaches.
 *
 * AND IT TAKES A WHILE. A chunk does not pop. `mineSeconds` is how long the
 * beam has to be held on an ordinary chunk before it gives, by beam level:
 * three seconds to begin with, coming down as the beam is tuned at the dock,
 * which makes the beam a thing worth spending scrip on. A small chunk takes
 * `sizeSpan[0]` of that and the biggest `sizeSpan[1]`. Work done on a chunk
 * stays done if the beam slips off it. `shrink` is how much of its size a
 * chunk has lost by the time it gives way, and `chipEvery` how often it
 * throws off a puff of grit while it is being cut.
 *
 * The rest is how it is drawn: see scene/beam.js.
 */
export const BEAM = {
  maxLevel: 3,
  range: 85,
  grip: 1.0,
  pad: 0.5,
  mineSeconds: [3.0, 2.0, 1.2],
  sizeSpan: [0.75, 1.25],
  shrink: 0.3,
  chipEvery: 0.16,
  /**
   * BY FINGER. A finger is the helm and the engines at once, and at full ahead
   * she was past a rock before the beam was through it. So with a rock on the
   * beam she eases to this share of full ahead, and the beam takes hold this
   * much wider of it, because a finger covers what it is pointing at.
   */
  fingerWay: 0.15,
  fingerPad: 1.2,
  /**
   * And her nose is drawn to a rock that is nearly under the cross: within
   * `cone` radians of it and `range` units, by `pull` of helm for each radian
   * and never more than `most`, which any real drag of the finger beats.
   */
  fingerHelp: { cone: 0.12, range: 130, pull: 5, most: 0.4 },
  /**
   * The gun runs by itself under a finger, and it broke up every rock the beam
   * was on before any of it came aboard. So it holds its fire with a rock
   * under the cross, unless a drifter is within this many radians of the cross
   * and this many units of her.
   */
  fingerFoe: { cone: 0.3, range: 260 },
  /**
   * None of that while the finger is holding her within this many radians of
   * her mark, or she is riding a wind: then she is going somewhere, and she
   * used to stop for every rock on the way. Turned off to a rock, or with the
   * finger lifted, she is mining.
   */
  fingerCourse: 0.06,
  /**
   * Where it leaves the hull, in her own frame: ahead of and below her
   * centre, units. Under the cabin's chin at the mouth of the gun slung
   * there, which from the pilot's seat is below the deck and behind the
   * console, so the beginning of the beam is never in view.
   */
  emitter: { ahead: 2.36, below: 1.24 },
  coreWidth: 0.07,
  glowWidth: 0.34,
  /** how wide the near end of the beam is, as a share of the far end */
  taper: 0.12,
  colour: 0x8ff0bd,
  /** the colour it goes when the hold is full and it can take no more */
  fullColour: 0xff8a3c,
  opacity: 0.7,
  /** how dim it runs when it is on but touching nothing */
  idleOpacity: 0.22,
  flickerRate: 38,
  /** the flare where it meets the stone, units across at the start and at the end of a cut */
  flare: [1.6, 3.4]
};

export const ROCKS = {
  /**
   * Seconds between ore chunk spawns. Paced against forwardSpeed: at a
   * sedate cruise the chunks linger in view for longer, so they are seeded
   * further apart to keep the sky from turning into gravel.
   */
  /** most chunks allowed in the sky at once, so hovering cannot pile them up */
  /**
   * ORE IS SCARCE ENOUGH TO GO LOOKING FOR. There were twenty-six chunks in
   * the sky at once, a new one every second or so, and with the beam bringing
   * in a good load from each the hold was full before she had left the buoy
   * behind. A hold ought to be several stops' work. So there are a third as
   * many, and each is marked on the glass (THREATS.ore) because a thing that
   * is rare has to be findable.
   *
   * `spawnMin` and `spawnMax` are the seconds between one POCKET and the
   * next, each pocket being a few chunks of one ore laid down together. At
   * full ahead that is a pocket every couple of hundred units.
   */
  maxLive: 9,
  /** where the ore is thick, in drifter country and the deep: more of it at once, in bigger pockets, sooner */
  rich: { maxLive: 15, pocketMin: 4, pocketMax: 6, hurry: 1.8 },
  spawnMin: 5,
  spawnMax: 8,
  /** geometry radius range */
  radiusMin: 0.9,
  radiusMax: 1.8,
  /**
   * THE CHUNKS, AS MODELS. Built by models/ore.py, so run `npm run models`
   * after changing any of these, or the bands in `looks`.
   *
   * There are `variants` shapes of each ore, grown from `seed`, of about
   * `faces` triangles of stone and the crystals on top of that, and `bits`
   * small pieces of about `bitFaces` for it to break up into.
   *
   * `extent` is how far the furthest point of a chunk sits from its centre,
   * in units of the chunk's own scale. What collides is a ball of exactly
   * that scale, so this is how far stone may be seen beyond what hits.
   */
  shape: {
    seed: 41077,
    variants: 4,
    faces: 1500,
    bits: 3,
    bitFaces: 170,
    extent: 1.22
  },
  /**
   * WHAT EACH IS MADE OF, close to. See scene/ore.js.
   *
   * `bands` is a pattern laid through the stone, `span` units deep: up the
   * beds of ferrite, over and over, and inward from the hide in aetherite.
   * Cobalt's is outward from a vein. Each band is [where it ends, 0 to 1, its
   * colour, how much of it is ore, how far it stands proud]. The last is only
   * used by ferrite, and by Blender: a hard bed sticks out of the rock.
   *
   * `rag` is how rough the edge of a band is, `bump` how deep the grain cuts,
   * `metal` how far the ore is metal and not glass, `oreRough` how dull the
   * ore in the stone is, and `crease` the bend in degrees past which an edge
   * of the stone is sharp.
   *
   * `glow` is how strongly the stone shines in its ore's colour, which is
   * only enough to carry through the murk: any more and it drowns the stone.
   * `gemGlow` is the same for the crystals, and `gemSky` how much of the
   * amber sky they mirror, which is what turns a blue one lilac.
   */
  looks: {
    /*
     * Banded ironstone is GREY AND RED. Two fifths of it is hematite, which
     * is blue grey and hard. When the grey was left out and the whole thing
     * was one red with bright ochre lines, it was a jam sponge.
     */
    ferrite: {
      span: 1.05, repeat: true, rag: 0.022, bump: 0.6, metal: 0.92, oreRough: 0.56, crease: 28,
      glow: 0.02, gemRough: 0.36, gemGlow: 0.04, gemSky: 1.25,
      bands: [
        [0.075, 0x74483a, 0, 0.4], [0.084, 0x4c4a4c, 0.5, 0.45], [0.13, 0x663c30, 0, 0.35], [0.137, 0x8a5c48, 0, 0.35], [0.17, 0x663c30, 0, 0.3],
        [0.235, 0x5c6066, 0.8, 1.0], [0.243, 0x34373c, 0.8, 0.95], [0.30, 0x666b72, 0.8, 1.0], [0.308, 0x3c3f45, 0.8, 0.95], [0.34, 0x5c6066, 0.8, 0.95],
        [0.355, 0x7a5a40, 0, 0.0], [0.41, 0x74483a, 0, 0.4], [0.418, 0x42302a, 0, 0.35], [0.47, 0x683e32, 0, 0.4], [0.479, 0x55575c, 0.6, 0.5], [0.54, 0x784c3c, 0, 0.45],
        [0.60, 0x5a5e64, 0.8, 0.9], [0.608, 0x34373c, 0.8, 0.85], [0.68, 0x646970, 0.8, 0.9], [0.69, 0x7e5444, 0, 0.3], [0.75, 0x623a2e, 0, 0.35],
        [0.757, 0x474043, 0.4, 0.4], [0.82, 0x74483a, 0, 0.45], [0.87, 0x62666c, 0.8, 1.0], [0.877, 0x3a3d42, 0.8, 0.95], [0.94, 0x5c6066, 0.8, 1.0], [1, 0x663c30, 0, 0.2]
      ]
    },
    cobalt: {
      span: 0.25, rag: 0, bump: 0.6, metal: 0.1, oreRough: 0.3, crease: 42,
      glow: 0.05, gemRough: 0.12, gemGlow: 0.6, gemSky: 0.6,
      bands: [[0.036, 0x8cc0ff, 1, 0], [0.070, 0x3f7fd8, 0.8, 0], [0.095, 0x3a5c94, 0.4, 0], [0.13, 0x38435c, 0.1, 0], [0.18, 0x454b58, 0, 0], [1, 0x4d5058, 0, 0]]
    },
    /* Agate is a great many thin bands in greys that are nearly the same. */
    aetherite: {
      span: 0.32, rag: 0.035, bump: 0.55, metal: 0, oreRough: 0.34, crease: 42,
      glow: 0.05, gemRough: 0.12, gemGlow: 0.5, gemSky: 0.9,
      bands: [
        [0.13, 0x7a6e5a, 0, 0], [0.155, 0x3e3a30, 0, 0], [0.24, 0x7d8a7a, 0.1, 0], [0.26, 0x66796c, 0.1, 0], [0.31, 0x88a494, 0.2, 0], [0.33, 0xd6dccb, 0.1, 0],
        [0.39, 0x6f8f80, 0.2, 0], [0.42, 0x557a6a, 0.3, 0], [0.44, 0x7fa08f, 0.3, 0], [0.50, 0x5f8a77, 0.3, 0], [0.53, 0x2f5447, 0.3, 0], [0.59, 0x6d9c88, 0.4, 0],
        [0.61, 0x88a494, 0.4, 0], [0.66, 0x4f8570, 0.5, 0], [0.68, 0xc8d8c8, 0.3, 0], [0.75, 0x5a9a80, 0.6, 0], [0.78, 0x74b096, 0.7, 0], [0.84, 0x4c967a, 0.8, 0], [1, 0x5fae90, 1, 0]
      ]
    }
  },
  /** ore granted when shot */
  /**
   * Slugs it takes to break a chunk with the gun, which gets nothing out of
   * it. A few, so that clearing ore out of the way is a burst of fire and not
   * a single stray shot, and so a slug meant for a drifter does not cost her
   * the chunk behind it. Each hit knocks `shards.perBreak` pieces off.
   */
  gunHits: 3,
  /**
   * THE PIECES A CHUNK BREAKS INTO under the beam. See `spawnShards`.
   *
   * It sheds `perBreak` of them each time the cut passes one of `breakAt`
   * (shares of the way through), and `atEnd` when it gives. Of that last
   * burst `collect` is the share that is ore and flies back to the ship; the
   * rest is rubble. A piece is `size` of the chunk across, leaves at `speed`
   * units a second, and rubble lasts `ttl` seconds, shrinking away as it
   * goes and slowed by `drag` each second. Ore hangs for `homeAfter` seconds
   * so the break can be seen, then closes on the ship at `homeRate`, and is
   * aboard when it comes within `homeWithin` units.
   *
   * Every pair is a [least, most].
   */
  shards: {
    perBreak: 3,
    breakAt: [0.34, 0.68],
    atEnd: 10,
    collect: 0.6,
    size: [0.16, 0.36],
    speed: [5, 13],
    ttl: [0.8, 1.3],
    drag: 0.35,
    homeAfter: 0.22,
    homeRate: 7,
    homeWithin: 2.6
  },
  /**
   * Two or three to a chunk. The starting hold is twenty-four, so filling it
   * is about ten chunks: several pockets, a few seconds of beam on each. At
   * four to seven it was full in four, which is no time at all.
   */
  yieldMin: 2,
  yieldMax: 3,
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
  crashDamage: 1,
  /**
   * Seconds after a strike during which further chunks only clang off. Stops
   * a single drift through a cluster from costing several plates at once.
   */
  crashGrace: 0.7,
  /**
   * A chunk's collision radius is SHIP.hitRadius plus its own scale, computed
   * per chunk at spawn. It used to be one flat number smaller than the ship's
   * own envelope, so a big spiked chunk covered more than twice its own hit
   * radius and the ship sailed through things it had visibly struck.
   */
  /** a chunk nearer than this starts checking whether it is on a collision line */
  warnRange: 80,
  /**
   * The ore field she flies through.
   *
   * Chunks are laid down all round her out to `fieldRadius` and dropped once
   * they fall outside `cullRadius`, so the atmosphere is stocked in every
   * direction and a detour finds ore rather than nothing. `aheadShare` is how
   * much of it is seeded in front, because flying straight should still meet
   * plenty without the sides being bare.
   */
  /*
   * Pockets are laid down CLOSE, because aiming is done by swinging a nose.
   *
   * They were seeded out at a hundred and up to three hundred units, which
   * looked right on paper and was unplayable: at that range holding the
   * heading to within a chunk's width means flying to a degree or two while
   * the ship is still coming round, and measured, a good pilot fired two
   * hundred and sixty shots at ore and hit nothing whatever. Close in, the
   * same angular error is worth a couple of units instead of ten, and
   * lining a chunk up is a nudge of the helm rather than a feat.
   */
  fieldNear: 55,
  fieldRadius: 155,
  cullRadius: 260,
  aheadShare: 0.72,
  /** chunks laid down before the field moves on to another pocket */
  pocketMin: 2,
  pocketMax: 4,
  /** seconds a pocket takes to come up out of the haze, so four chunks do not appear from nothing */
  growIn: 1.4,
  /** how tightly a pocket clumps, units either side of its centre */
  pocketSpread: 26,
  /**
   * How far off the nose a pocket may sit, radians.
   *
   * A pocket has to be far enough off the straight line that going for it is
   * a decision, and near enough that it is a nudge of the helm rather than an
   * expedition. About twenty five degrees either side.
   */
  pocketSpreadAngle: 0.3,
  /**
   * The hazard glow radius, as a multiple of the chunk's own collision radius.
   *
   * This must sit only just outside the real hit radius. A wide warning disc
   * means most lit chunks miss, and a red alarm that is wrong nine times out
   * of ten teaches a child to ignore red alarms. At 1.15 the lit disc is 32
   * per cent larger in area than the hit disc, so roughly three quarters of
   * everything that glows really is on course to hit.
   */
  warnScale: 1.15,
  /** hazard glow pulse, cycles per second, and its intensity floor and range */
  warnPulseRate: 6,
  warnGlowMin: 0.55,
  warnGlowRange: 0.75,
  /**
   * Seconds before HOLD FULL is worth saying again.
   *
   * It is said at once the moment the hold fills, then only occasionally. Once
   * full, every single chunk mined reports it, which without this is a toast
   * every second or two for the rest of the leg.
   */
  holdFullQuiet: 6,
  /** despawn once past the player */
  despawnZ: 25
};

/**
 * THE DRIFTERS. How each flies is `wing`, for src/flight/wing.js, and what it
 * does about her is the rest, for src/flight/tactics.js.
 *
 * A PAIR IS [open sky, the worst of the bad country], and what lies between is
 * between. In open sky a fight should cost her about what it always did. What
 * makes a shot fair (`fireFromRange`, `aimSeconds`, `seenFrom`, `spread`) is
 * never a pair.
 *
 *   wing.push     what the engine gives, units a second each second, flat out
 *   wing.along    what the air takes off its speed along its nose, per second.
 *                 `push / along` is as fast as it goes without the boost
 *   wing.across   and off any way it has on sideways. The less, the wider it swings
 *   wing.turn     how fast it can turn, radians a second, and `turnEase` how
 *                 quickly it gets going and stops
 *   wing.brake    how much more the air takes with the brakes right out
 *   wing.bank     how far over it goes for each radian a second of turn, to `bankMost`
 *   mass          what it weighs, against a slug's shove: see GUN.slugPush
 *   boost         how much more than flat out it can burn, for `boostFor` seconds
 *   passes, stay  how many goes it has at her and how long it stays about, seconds
 */
export const FOES = {
  stinger: {
    hp: 2,
    /** 29 flat out and 61 with the boost in, against her 34. Slower than her on the run in, faster than her to get round. */
    wing: { push: 26, along: 0.9, across: 1.35, turn: 1.45, turnEase: 6, brake: 1.6, bank: 0.85, bankMost: 1.2 },
    mass: 1,
    boost: 2.1,
    boostFor: [11, 18],
    passes: [2, 4],
    stay: [38, 75],
    /**
     * Damage when it rams the ship.
     *
     * It used to be three, the heaviest single blow in the game, from a thing
     * whose whole way of flying was to steer straight at her: inside its own
     * firing range a stinger held its fire and simply closed. Being rammed was
     * not a mistake a pilot made, it was what stingers did. They break off
     * now (see `breakRange`), so a ram is the rare one that left it too late,
     * and it costs what a clumsy pass should.
     */
    ramDamage: 2,
    /**
     * BREAKING OFF. This near her, or this few seconds from her at the rate
     * they are closing, a stinger that is not in the middle of a shot stops
     * coming at her and swings away for `breakSeconds`, turning `breakHard`
     * times harder than it does when it is hunting. A pass is something to
     * watch go by. A ram was something that happened to you.
     *
     * `breaks` are the ways out, one by dice: how much of each is on toward
     * her, out to the side and up. The last goes round its own nose as it goes.
     */
    breakRange: 38,
    breakTime: 1.5,
    breakSeconds: 1.6,
    breakHard: 2.2,
    breaks: [
      { on: 0.3, side: 1, up: 0.45 },
      { on: 0.35, side: 0.45, up: 1 },
      { on: 0.35, side: 0.7, up: -0.9 },
      { on: 0.4, side: 1, up: 0.2, roll: true }
    ],
    /**
     * AND THEN IT GETS BACK IN FRONT OF HER, for it may only shoot from there:
     * to a spot this far ahead, this far out to its own side and this much
     * over or under, going along with her. It turns in
     * when, in the `aboutFor` seconds that takes, she will still be `runFrom`
     * off and it further round than `runBearing` (a cosine, 0 is abeam),
     * turning `aboutHard` times harder than usual. On the way round it passes
     * her at `resetClear` of the distance it would break off at. It goes in slowly, at `runBurn` of flat out, to have time to line it up,
     * and gives a run up after `runMost` seconds.
     */
    resetAhead: 165,
    resetAside: 56,
    resetClear: 0.55,
    aboutFor: 1.6,
    aboutHard: 1.7,
    aboutBurn: 0.3,
    resetAbove: 14,
    resetMost: [17, 25],
    closeRange: 170,
    runFrom: 98,
    runBearing: 0.35,
    runBurn: 0.5,
    runMost: 9,
    /** in the worst country, how much it aims off for the way she is going, 0 not at all */
    leads: 0.9,
    /** how many may have an eye lit at once */
    guns: [1, 2],
    /** how much longer than `fireCoolMin` to `fireCoolMax` it takes between shots */
    reload: [1.7, 1.1],
    /**
     * Having made a pass, a stinger this far astern of her has been outrun
     * and turns for home, so a wave is not held open by something that can
     * no longer reach her. See tactics.js.
     */
    giveUpRange: 190,
    /**
     * Seconds between shots.
     *
     * Only a little slower than it was. The fix for "they kill you too easily"
     * is that a shot can now be SEEN COMING and got out of the way of, not
     * that there are hardly any: a sky where nothing is shooting at you is not
     * a kinder game, it is a duller one. The wind up below already adds most
     * of a second to every cycle.
     */
    fireCoolMin: 1.8,
    fireCoolMax: 3.0,
    /**
     * First shot delay.
     *
     * Short, now. It was 1.8 to 3.4 seconds so a wave would not open with a
     * volley, but a stinger may only start a shot from beyond `fireFromRange`
     * and she is closing at nearly sixty units a second: by the time that
     * delay had run, most of them were already inside it and never fired at
     * all, they just arrived. A stinger that shoots from a long way off, with
     * its eye lit and a mark round it, is the fair version of this enemy. One
     * that saves it up until it is on top of her is not.
     */
    firstCoolMin: 0.6,
    firstCoolMax: 1.6,
    /**
     * It will only fire while further out than this z.
     *
     * A SHOOTING DISTANCE, and the single most important number for whether a
     * child can dodge. At -20 a stinger could fire from almost on top of the
     * ship: the bolt had a third of a second to cross, which is less than it
     * takes to see it, decide, and get the ship moving. Out here the shot has
     * well over a second in the air, which is time to do something about it.
     *
     * Pushed out again, from 48. That figure was only ever checked when the
     * wind up BEGAN, and she is closing the whole time the eye is lit: at full
     * ahead a shot started at 48 left the barrel at about 13, with a fifth of
     * a second to fly. From here the same shot leaves at 30 or more. It has to
     * stay inside SKY.puff.clearRange, where cloud thins, or a stinger could
     * wind up behind a wall of it.
     */
    fireFromRange: 80,
    /**
     * A SHOT CAN MISS. Scatter on the heading of every bolt, in radians.
     *
     * There was none. A bolt went exactly where the nose pointed, the nose
     * steers for the ship, and enemies arrive from dead ahead, so a pilot
     * holding her course was hit by every shot that was ever fired at her. The
     * only way to be missed was to dodge, and a ten year old flying toward a
     * dock does not always dodge. With this, about two in three go wide of a
     * ship that does nothing at all, more from further out and fewer from
     * close in, and dodging is still what makes the rest miss. Much wider and
     * nothing lands at all, which is not a kinder game, only a duller one.
     */
    spread: 0.07,
    /**
     * THEY ONLY SHOOT FROM WHERE SHE CAN SEE THEM. A stinger may start a shot
     * only while it is forward of her beam by this much, as the cosine of the
     * angle off her nose: -0.2 is a little abaft the beam. One she has flown
     * past has to get back in front of her before it is a threat again. A bolt
     * from dead astern cannot be seen coming, so it cannot be anybody's fault.
     */
    seenFrom: -0.2,
    /**
     * How far off its own nose a stinger can still shoot, in radians.
     *
     * A GUN IS SOMETHING YOU BRING TO BEAR. It is bolted to the ship pointing
     * forward, so it fires where the ship is flying and nowhere else. Fly past
     * one and it cannot simply swivel a turret after you: it has to come about
     * first, and coming about takes it time you can use.
     *
     * About twelve degrees, which is tight enough that crossing its bow is a
     * real evasion and loose enough that it does not have to be perfect.
     */
    aimCone: 0.21,
    /**
     * Seconds a stinger holds its aim before the shot, with its eye lit.
     *
     * The telegraph. A bolt that simply appears is not dodgeable no matter how
     * slowly it travels, because the first thing the player knows about it is
     * already in flight. This is the beat where the ship says "I am about to
     * shoot you", and it is what turns getting hit into a mistake rather than
     * bad luck.
     */
    aimSeconds: 0.8,
    /** its own body radius. The collision radius is this plus SHIP.hitRadius */
    hitRadius: 1.5,
    colour: 0x4fd1c5,
    /**
     * The colour of the eye while it is winding up a shot.
     *
     * Nothing else in the game is this colour. Ore is amber, blue and green,
     * the player's gun is pale green and a hazard chunk glows red.
     *
     * It was white hot, which was the right answer against a brown sky and
     * the wrong one against this: the cloud tops are now that exact cream, so
     * the one warning that makes a bolt dodgeable had the sky's own colour.
     * Magenta is the colour furthest from everything amber and cream, and
     * everything that means "this is about to hurt you" is now some shade of
     * it: this eye, the bolts, and the mark round a hostile.
     */
    aimColour: 0xff3df2
  },
  grabber: {
    /**
     * Hull plate.
     *
     * A grabber's whole job is to reach the ship, and at three hit points it
     * never did: it closes straight down the barrel, so a player holding the
     * trigger killed every one of them on approach and the latch never
     * happened. It is armoured on the way in and soft once it opens up.
     */
    hp: 7,
    /** hit points once it has latched on and opened its claws, see latchSeconds */
    latchHp: 2,
    /** 33 flat out, which is about hers, and 53 for as long as the boost lasts. Heavier, and slower about. */
    wing: { push: 30, along: 0.9, across: 1.3, turn: 1.25, turnEase: 5, brake: 1.8, bank: 0.7, bankMost: 1 },
    mass: 1.8,
    boost: 1.6,
    boostFor: [6, 9],
    passes: [2, 4],
    stay: [40, 65],
    /**
     * IT STALKS HER FIRST: out on her bow, this far ahead and this far aside,
     * keeping pace, swaying by `weave`. When it has been within `stalkNear` of
     * that for `stalkFor` seconds, or has tried for `stalkMost`, it goes for
     * her with everything it has, or gives up if it is still not within `lungeFrom`. It is too heavy to follow a hard turn: once
     * it is `missedBy` further off than it was it has missed, and it brakes
     * and comes about for `roundFor` before it can try again.
     */
    stalkAhead: 62,
    stalkAside: 44,
    stalkNear: 26,
    stalkFor: [2.2, 1.1],
    stalkMost: 12,
    lungeFrom: 90,
    /** and it does not burn the last of its boost, in seconds, on getting there */
    keeps: 2.5,
    weave: 11,
    weaveRate: 1.1,
    lungeHard: 1.2,
    lungeMost: 5,
    missedBy: 9,
    roundFor: 1.6,
    /** how far out on her flank it comes in */
    entryInsetX: 6,
    /** and the shove it lets go of her with, units a second */
    pushOff: 16,
    /** most ore it can take in one grab */
    stealMax: 4,
    /** damage if it latches on and finds nothing it can carry off */
    emptyHandedDamage: 2,
    /** its own body radius. The collision radius is this plus SHIP.hitRadius */
    hitRadius: 1.5,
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
    latchSeconds: 1.5,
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
    latchColour: 0xd4ff3a,
    /**
     * Claws and eye. They were cream and amber, which is the cloud and the
     * fog. Acid green is nowhere in this sky and nowhere on a stinger.
     */
    clawColour: 0xa6f04a,
    eyeColour: 0x8dff3a
  },

  /**
   * THE BARGE. Where the ore goes.
   *
   * The drifters' ore barge: a long open hopper heaped with ore, slung under
   * two gas bags, with an engine on each quarter and one at the stern. It is
   * the one thing in the sky that is worth more shot at than avoided, and in
   * a game about ore that is what a boss is for.
   *
   * WHAT IT REPLACED, and why. The boss used to be a box under a ball that
   * parked itself fifty units off her nose and stayed there whichever way she
   * turned, so it was not a thing in the sky at all, it was a thing on the
   * windscreen. It lobbed two bolts every three seconds and then left after
   * twelve whether anybody had shot at it or not. Nothing was lost by
   * ignoring it and not much was won by beating it, and it had the same name
   * as the ship the player flies.
   *
   * So, four rules:
   *
   *   IT IS A PLACE. It comes out of the murk off one bow and holds a course
   *   of its own across her route. She can fly round it, under it and away
   *   from it. Leave it far enough behind and it is gone.
   *
   *   IT IS A PRIZE. The cargo is on show in the hopper, and every chunk in
   *   that heap is a chunk that comes out. Shoot out an engine and some of it
   *   goes over the side. Shoot out all three and she breaks up and the rest
   *   follows: about a hold's worth, in a sky where ore is scarce.
   *
   *   IT IS WHERE THE ESCORT COMES FROM. The stingers of its wave cast off
   *   from the barge itself, not from nowhere.
   *
   *   IT ONLY FIGHTS WHAT COMES FOR IT. The gun under its bow has a reach,
   *   and a pilot who would rather keep mining can stay outside it.
   *
   * Everything here is in the barge's own frame: x to starboard, y up, and z
   * ASTERN, because like every hostile its nose is at minus z.
   */
  barge: {
    /**
     * The engines, which are the only part of it that can be hurt, and how
     * many slugs each takes. One low on each quarter, hung beneath the line
     * of the hull so the far one can be seen (and hit) under it, and the main
     * drive on a boom at the stern.
     */
    pods: [
      { x: -4.6, y: -3.9, z: 2.6 },
      { x: 4.6, y: -3.9, z: 2.6 },
      { x: 0, y: -0.5, z: 9.6 }
    ],
    podHits: 5,
    /**
     * Everything else, as far as a slug or her own hull is concerned: balls
     * of plate down the length of it. A slug that finds one clangs and dies,
     * and a ship that finds one has rammed a barge.
     *
     * The hopper's stop short of the height the quarter engines hang at, so
     * a shot along the underside reaches the engine on the far quarter.
     */
    armour: [
      { x: 0, y: 3.7, z: -4.4, r: 3.5 },
      { x: 0, y: 3.7, z: 0, r: 3.7 },
      { x: 0, y: 3.7, z: 4.4, r: 3.3 },
      { x: 0, y: -1.0, z: -6.4, r: 1.6 },
      { x: 0, y: -0.9, z: -3.6, r: 2.1 },
      { x: 0, y: -0.9, z: -0.6, r: 2.1 },
      { x: 0, y: -0.9, z: 2.4, r: 2.1 },
      { x: 0, y: -1.0, z: 5.6, r: 2.0 }
    ],
    /** what flying into it costs her, in plates, no more often than SHIP.hitGrace */
    ramDamage: 2,
    /** it only shows up once the player has this many deliveries behind them */
    fromRun: 2,
    /**
     * A BARGE ON ITS OWN ROAD IS SEEN THROUGH THE HAZE.
     *
     * It comes into the world SIGHTS.barge.meet (300) units off. At
     * SKY.fogDensity the air has taken all but a hundredth of its colour by
     * 260, so it was tan on tan: its smoke and the brackets round it said
     * where it was, and there was nothing in them to look at. A drifter is
     * meant to come out of the murk at the last moment. A barge about its own
     * business is meant to be found.
     *
     * So that one keeps `keeps` of what the haze would take: none of it at
     * `gone`, which is the 300, so that it does not jump into sight, and all
     * of it from `from` inward. That is 45% of its own colour at 260 units and
     * half at 250, against 1%. The barge that comes at her out of a wave is
     * left as it was.
     */
    haze: { keeps: 0.5, from: 250, gone: 300 },
    /**
     * How often a visit in drifter country is a barge, once they have started
     * turning up at all. At most one a trip, and not every time: a thing that happens every run is
     * not an event. Commoner than the old boss was, because this one can be
     * left alone and is good news to a pilot with room in the hold.
     */
    chance: 0.4,
    /** stingers that cast off from it as it arrives */
    escorts: 2,
    /** and how far off its own deck they start, so they are not one blob */
    escortSpread: 9,
    /**
     * Where it comes out of the murk: this far ahead of her, this far off
     * one bow or the other, and this far above her line. All measured on the
     * level, whatever she is doing with her nose.
     *
     * Inside the fog's reach, so it is a shape from the first frame. Above
     * her line because a pilot flying straight for the dock should pass under
     * it with a good look at the engines, not into it.
     */
    spawnAhead: 150,
    spawnAside: 62,
    spawnUp: 11,
    /**
     * The course it holds, as shares of her heading and of the way across
     * her bow. Mostly along, so going after it does not take her far off her
     * road to the dock.
     */
    courseAlong: 0.78,
    courseAcross: 0.62,
    /** units per second with all engines, well under her own full ahead */
    speed: 9,
    /** and the share of that it still makes with none, as it loses them */
    crippled: 0.4,
    /** how fast it loses way when an engine goes, per second, and how fast the wreck does */
    slowing: 2.5,
    wreckDrag: 0.12,
    /** it heels this far, radians, toward the side that has lost its engine */
    list: 0.14,
    /** how fast it takes up a list, per second */
    listRate: 0.8,
    /** the slow heave it flies with: units, and radians per second */
    heave: 1.2,
    heaveRate: 0.5,
    /** it is not sent at all with less run than this left to the dock, units */
    minRunway: 330,
    /** inside this it is close enough to see, and the bar at the top names it */
    sightRange: 170,
    /** left this far behind, it has got away */
    giveUpRange: 340,

    /* ---------- its gun ---------- */

    /** where the gun hangs, under the bow */
    turret: { x: 0, y: -3.5, z: -6.3 },
    /** it will not start a shot at anything further off than this */
    gunRange: 150,
    /**
     * Or nearer than this. The same rule the stingers keep: a shot started
     * closer has no time in the air to be dodged. It also means that tucked
     * in under the barge is the one place its gun cannot reach, which is a
     * thing worth a pilot finding out.
     */
    fireFromRange: 44,
    /** only at a ship that can see it coming. See FOES.stinger.seenFrom. */
    seenFrom: -0.2,
    /** seconds between salvos, and before the first */
    fireCoolMin: 2.4,
    fireCoolMax: 3.6,
    /** seconds its gun is lit before a salvo goes */
    aimSeconds: 0.8,
    /** bolts per salvo */
    salvo: 2,
    /**
     * How wide the pair scatters, as a jitter on the heading. Wide enough to
     * miss by: at 0.06 both bolts landed on anyone who was not already
     * turning.
     */
    salvoSpread: 0.16,

    /* ---------- its cargo ---------- */

    /**
     * Chunks that go over the side with each of the first two engines, and
     * the rest that come out when it breaks up. Together they are the heap
     * in the hopper, chunk for chunk.
     */
    cargoPerPod: 2,
    cargoAtEnd: 4,
    /** how far the cargo scatters, and how far below and astern it starts */
    dropSpread: 9,
    dropBelow: 6,
    dropAstern: 7,

    /* ---------- how it looks ---------- */

    colour: 0x6b4a7a,
    /** the bags, darker and bluer than the hull so they read as cloth */
    bagColour: 0x4b3a66,
    /** iron: keel, frames, engine cages when the engine is dead */
    ironColour: 0x2a2233,
    /** the rim of the hopper and its teeth, the one bright trim it has */
    trimColour: 0xe0a21c,
    /** The engines to shoot at. Was amber once, the colour of the fog. */
    weakColour: 0xff4fa8,
    /**
     * The wreck. With no engines it goes down into the cloud: `sinkGravity`
     * is how fast its fall gathers, units per second each second, and it
     * rolls and drops its nose at these rates, radians per second. It is
     * cleared away once it has fallen `wreckDrop` units.
     */
    sinkGravity: 7,
    wreckRoll: 0.35,
    wreckPitch: 0.16,
    wreckDrop: 170
  },

  bolt: {
    /**
     * Slow, on purpose, and slower than the gun the player has.
     *
     * A bolt is a thing to be got out of the way of, not a hitscan. At 62 it
     * crossed the gap faster than a ten year old can react; at 40 it is a
     * visible object travelling toward you that you have time to answer. It
     * must also stay well under GUN.slugSpeed so the player's own fire always
     * reads as the faster thing on screen.
     */
    speed: 40,
    /**
     * One plate. Bolts are far and away the commonest thing that hits the
     * ship, about fifteen a leg, so this number more than any other decides
     * whether a run ends at the dock or in the cloud.
     */
    damage: 1,
    /** its own radius. The collision radius is this plus SHIP.hitRadius */
    hitRadius: 0.25,
    /**
     * How big it is DRAWN, which is nothing to do with how big it hits. A
     * bolt has to be seen to be dodged, so it is drawn at twice the size it
     * collides at, in the one colour that means danger, and it does not fade
     * into the fog: a bolt she cannot see is not a fair one.
     */
    drawRadius: 0.5,
    colour: 0xff2e8a,
    /**
     * How a bolt is drawn: a white hot core `core` across and `length` long,
     * lying along its flight, in a sheath of the bolt's colour `glow` across
     * that tapers to the tail and adds to what is behind it at `glowOpacity`.
     * Long and thin, because it is a slow shot and has to be seen as a thing
     * coming AT her rather than as a dot.
     */
    laser: { core: 0.075, glow: 0.3, length: 3.4, coreColour: 0xfff0f8, glowOpacity: 0.55 },
    despawnZ: 25,
    /** how far a bolt flies before it fizzles, units */
    range: 320
  },
  /** hostiles that fly past without being shot despawn here */
  despawnZ: 30,
  /** and anything this far from her has genuinely lost her */
  cullRadius: 420,
  /**
   * Clearing out: round and away from her, and up by `rise` of that. It has to
   * get there from whatever it was doing, so this is a wing and not a speed.
   */
  flee: { push: 78, along: 0.6, across: 1.6, turn: 2.6, turnEase: 6, brake: 0, bank: 0.5, bankMost: 1.2, rise: 0.25 },
  /** a barge gets away as a barge does */
  fleeBarge: { push: 11, along: 0.18, across: 0.6, turn: 0.25, turnEase: 1.5, brake: 0, bank: 0.4, bankMost: 0.2 },
  /** the boost comes back at this many seconds of it a second */
  boostBack: 0.8,
  /** and one that has burnt it all waits for this much of a tank before it uses any */
  boostAgain: 0.45,
  /**
   * SLIPPING HER SIGHTS. One that has been within `sights` (a cosine) of the
   * line she is pointing for `after` seconds may slip sideways off it, by
   * `chance`, with a shove of `push` for `lasts` seconds. Never while its eye is lit,
   * and not again for `rest`.
   */
  dodge: { sights: 0.992, after: 0.45, chance: [0.25, 0.7], push: 46, lasts: 0.45, rest: 3 },
  /** how far they keep from her when they are not coming at her, from each other, from the barge, and from the face of a rock, and how many seconds ahead they look for one */
  clearOfHer: 26,
  clearOfEachOther: 20,
  clearOfBarge: 24,
  clearOfRock: 5,
  looksAhead: 1.6,
  /** over how many seconds they judge which way she is making for */
  roadOver: 3,
  /** how fast one goes round its own nose, radians a second */
  rollRate: 7,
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
   * This was 1.9, and every hazard radius in the game was authored under it.
   * A hostile at hitRadius 2.2 was really colliding at 2.2 * sqrt(1.9) = 3.03,
   * which is almost exactly SHIP.hitRadius plus a hostile's own body, so the
   * padding was not padding at all, it was covering for radii written too
   * small. Dropping it to 1.9 -> 1.0 alone was a blanket 27 per cent cut to
   * every hazard in the game.
   *
   * So it is now honestly one, and every radius is stated as the object's own
   * size, added to SHIP.hitRadius at the point of the test. Same feel for
   * bolts and hostiles, and chunks finally scale with how big they look.
   */
  forgiveness: 1.0
};

/** Hull left after an aborted run, and the floor under it. */
export const ABORT = {
  hullFraction: 0.4,
  /**
   * Plates, not a fraction, so it has to move with the scale above. It must
   * also stay under START.hullMax or a limping ship would come home with more
   * hull than it can hold.
   */
  hullFloor: 10,
  /** fraction of each ore type jettisoned */
  oreLossFraction: 0.5
};

/* ============================================================
   ECONOMY
   ============================================================ */

/**
 * What a contract pays is part CRATES and part JOURNEY:
 *
 *   pay = basePay * qty * crateShare + perSecond * seconds at full ahead + jitter
 *         + risk, if there is drifter country in the way
 *
 * so a long haul is worth the time it takes, and no dock is the one that a
 * pilot who only wants the money should always fly to. The harness holds every
 * route to within a quarter of the average, scrip for minutes.
 */
export const JOBS = {
  /** contracts offered on the board at once */
  count: 4,
  /** and how many she may have open at once. Two for the same way round is a plan. */
  carry: 3,
  qtyMin: 1,
  qtyMax: 3,
  /**
   * Until she has signed for this many, every job is for a single crate, and
   * the first on the board is the easiest one there is: the nearest dock, and
   * the crate that wants least of the ore that is scarce round here.
   */
  easyUntil: 1,
  crateShare: 0.6,
  perSecond: 0.9,
  /** and this much more when the straight way there crosses drifter country */
  risk: 12,
  payJitter: 20
};

/**
 * A DOCK THAT KNOWS HER. Every contract signed for at a dock is counted, and at
 * these counts it gives her a star. Each star lifts what that dock pays, for
 * contracts bound there and for spares sold there, by `pays` of the price.
 *
 * Kept small on purpose. All three stars must not make any one route worth more
 * than a quarter over the average, or the best trip would be the same trip
 * every time. The trials hold it to that.
 */
export const STARS = {
  /** contracts signed for at one dock, for the first star, the second and the third */
  at: [1, 3, 6],
  /** what each one adds, as a share of the price */
  pays: 0.03
};

/** When the deck says that a job fits the trip she is already making. */
export const TRIP = {
  /** a job is on the way if it adds less than this share of flying there and nowhere else */
  fits: 0.6
};

/**
 * Spare goods sold at whatever dock she is moored at. What each dock gives for
 * each crate is its `pays` (PLACES), as a share of the going rate below.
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
  floor: 2,
  /** another dock is worth pointing out when it gives this many times the price here */
  tellAt: 1.4
};

export const UPGRADES = {
  /**
   * `perMissingHull` is scrip per PLATE, so it moved with the hull scale. A
   * full refit of a thirty plate hull costs 150, near enough the 160 the same
   * hull cost when it was a hundred points at 1.6 apiece. The refit is the
   * game's one recurring scrip sink and it has to stay worth caring about.
   *
   * `minCost` is one plate's price, so the floor does not quietly charge
   * double for the first plate the way a leftover 10 did.
   */
  repair: { perMissingHull: 5, minCost: 5 },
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
  /**
   * The mining beam. Each level cuts a chunk loose sooner (BEAM.mineSeconds).
   * Priced a little under the gun, because in a game that is mostly mining it
   * is the one a pilot feels on every chunk of every leg and should be within
   * reach first.
   */
  beam:   { cost: 260 },
  /** plating stops here, for the same reason. Plates, on the hull scale. */
  plate:  { cost: 280, amount: 10, maxHullMax: 50 }
};

/**
 * Work the pilot can do mid flight, from the workshop panel: crate ore into
 * cargo, and beat ore into the hull. `ui/workshop.js` draws the panel and takes
 * the keys, `workshop-rows.js` says what each row can do, and `economy.js`
 * owns these rules.
 *
 * There is no number here for which recipe to build any more. The bench used
 * to choose for the pilot, and needed a threshold for when a jammed hold
 * outranked the contract. The pilot chooses now, from a row for each recipe,
 * and a row that would spend the contract's ore says so instead.
 */
export const FLIGHT_WORK = {
  /**
   * Seconds between crafts. A mashed number key must never be able to empty
   * the hold inside a single frame.
   */
  craftCooldown: 0.35,

  /**
   * Seconds before a refused craft will complain again. Matched to the toast
   * dwell, so hammering a row that is not ready says it once, not three times
   * a second.
   */
  denyCooldown: 1.2,

  /**
   * Patching the hull mid flight is paid for in ore, not scrip.
   *
   * Ore is the whole point of the leg, so a patch is a plain trade of cargo
   * for survival that a child can read at a glance, and the manifest on the
   * HUD already shows the price going down.
   *
   * The rate is set against the deck refit, which costs 5 scrip per plate.
   * 4 ferrite for 2 plates is 2 ferrite a plate, and a marginal ferrite
   * fetches about 4 scrip on the spot market, so a patch runs about 8 scrip a
   * plate. Half again dearer than the refit, on purpose: patching must never be
   * the cheap way to keep a ship alive, or the refit stops being bought and the
   * game loses its one recurring scrip sink.
   *
   * `perLeg` is the harder limit, and it has to be re-checked every time the
   * hostiles are retuned. Ore is abundant enough that price alone cannot stop
   * a pilot standing at the bay between waves, so the bay carries a fixed
   * number of kits, and that number only means anything against how much
   * damage a leg actually does.
   *
   * Measured now that bolts can be dodged: about two plates a leg for a good
   * pilot and three for a poor one. One kit of two plates is therefore most
   * of a good leg and well under a bad one, which is where this is supposed
   * to sit. Two kits was four plates against three of damage, and a bay that
   * more than undoes the whole leg is a bay that retires the refit, which is
   * the game's only recurring reason to want scrip.
   */
  patch: {
    /** which ore the kit is beaten out of */
    ore: 'ferrite',
    cost: 4,
    /** plates restored per kit */
    hull: 2,
    /** seconds between patches, so a mashed key can never spend two kits at once */
    cooldown: 1.2,
    /** patch kits carried per leg. Never enough to out-heal a bad run. */
    perLeg: 1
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
   * Drawing budget, in pixels.
   *
   * Capping the device pixel ratio is the single biggest thing keeping a mid
   * range handset at sixty frames, but capping it by input type was wrong: it
   * throttled every iPad and let a 4K desktop through untouched. The budget is
   * on the actual framebuffer instead, so the ratio falls only on the devices
   * that would really be pushing too many fragments, whatever they are.
   */
  maxPixels: 2400000,
  maxPixelRatio: 2,
  /** warm sky above, hot gas below */
  hemisphere: 1.1,
  /** key light over the pilot's left shoulder */
  key: 1.25,
  /** glare off the visible sun ahead, which rims everything closing on you */
  glare: 0.6,
  /** bounce from the hot deep below */
  rim: 0.42,
  /** and what is left of it in the cabin, where the deck is in its way */
  rimInside: 0.20
};

/**
 * The light the ships are seen by, over and above the lamps in RENDER. See
 * scene/surface.js for the reflected sky and scene/setup.js for the shadow.
 */
export const SURFACE = {
  /** how much of the reflected sky a dressed material takes */
  strength: 0.75,
  /** the colours of that sky, and how hot the sun in it burns */
  sky: {
    zenith: 0xd99a52,
    cloud: 0xffe2b4,
    haze: 0xb8713a,
    deep: 0x4a2413,
    sun: 0xffe9c4,
    sunStrength: 26,
    glow: 1.1
  },
  /**
   * The ship's shadow on herself. `reach` is half the width of the box it is
   * worked out in, which has to hold all of her from nose spike to rudder,
   * `size` the picture it is drawn into, and `strength` how much of the key
   * light it takes away. Full tier only: it draws her a second time.
   */
  shadow: { reach: 5.6, size: 2048, strength: 0.8, bias: -0.0004, normalBias: 0.018 }
};

export const CAMERA = {
  /** Near plane is tight because the cockpit console sits under a metre away. */
  near: 0.08,
  /**
   * Far enough to hold the cloud decks, which run out to SKY.deck.radius to
   * make a flat horizon. It was 900 when nothing in the sky was more than a few
   * hundred units away. Depth precision is set almost entirely by the NEAR
   * plane, so pushing this out costs the cabin and the dock nothing.
   */
  far: 45000,

  /**
   * Third person. The camera trails the ship and only partly follows it, so
   * that steering reads as movement across the screen rather than a locked box.
   */
  chase: {
    fov: 62,
    followX: 0.45,
    followY: 0.45,
    /**
     * Set against the raised gas bag, whose crown now reaches about y 3.2.
     * The old 3.2 by 14 put the lens level with the top of the envelope and
     * close enough that the ship filled the frame.
     * And up again from 5.4: whatever she was flying straight at, a wreck or a
     * dock, was behind her own bag. From here it stands clear over the top.
     */
    height: 7.4,
    distance: 21,
    /** look-at target, as a fraction of ship position, and how far ahead */
    aimX: 0.7,
    aimY: 0.7,
    aimZ: -44
  },

  /**
   * THE CLOSE VIEW. Third person again, but alongside: the lens rides off
   * her starboard quarter, a little above the gondola and near enough that
   * she fills a third of the picture. It is the view for looking AT her, the
   * hull, the pod, the burners and the bag all in one frame.
   *
   * Off to one `side`, because close in and dead astern she would stand
   * square in front of where she is going and hide it. From her quarter she
   * sits to the left of the picture and the way ahead is clear in the middle
   * of it. The reticle is drawn on the place the tools point at, so it needs
   * nothing done to it for this view or any other.
   *
   * The camera slides between this and the long view above when the view is
   * changed, taking CAMERA.switchBlend seconds.
   */
  close: {
    fov: 56,
    height: 1.2,
    distance: 7.6,
    side: 3.3,
    aimZ: -45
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
     * as a wobbly camera rather than a heavy ship. Too little, though, and the
     * cabin was seen to tip over against a horizon that stayed where it was.
     */
    leanScale: 0.5,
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
    /**
     * How fast the chair swings when the pilot switches to a station.
     * Slower than free look on purpose: it should read as turning to face
     * a workbench, not as the camera cutting.
     */
    swingSpeed: 6,
    /** the gun fires along the look direction, not along the hull */
    fireAlongLook: true
  },

  /**
   * LOOKING ROUND HER FROM OUTSIDE. In the close and far views the mouse
   * carries the camera round the ship, all the way and as often as you like,
   * and over and under her. It stays where it is put, so she can be flown and
   * watched from the side at once. R swings it back astern.
   *
   * The gun and the beam still point down the hull from out here. They only
   * follow the eye in the cabin, where there is one.
   */
  orbit: {
    /** degrees round for a pixel of mouse: a window's width is about once round */
    perPixel: 0.25,
    /** degrees over and under. Short of 90, where up stops meaning anything. */
    pitchMax: 84,
    /** the middle of her, bag and gondola together, in ship space */
    pivotY: 1.1,
    /** how quickly the camera catches up with the mouse, per second */
    smoothing: 10,
    /** degrees round by which she has come to the middle of the picture */
    centreBy: 50,
    /** degrees round before the way back is written on the glass */
    awayDeg: 40,
    /** a mouse this near the edge of the window goes on turning, degrees a second */
    edgePx: 3,
    edgeRate: 110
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
  switchBlend: 0.45,

  /**
   * Field of view adapts to the window, and this is the trap it exists to
   * avoid. The `fov` values above are VERTICAL, so the horizontal field is
   * whatever the aspect makes it: half of it is atan(tan(fov/2) * aspect),
   * which is 50 degrees on a 1440x900 desktop, 58 on a phone in landscape and
   * only 19 on a phone held upright. Everything in the cabin is placed by yaw,
   * so on a narrow window the instruments walk off the sides of the screen.
   *
   * So the vertical field is opened up until the horizontal one reaches
   * `minHalfHFovDeg`, capped at `maxVFovDeg` before it turns into a fish eye.
   * Portrait on a phone cannot be rescued this way and gets an orientation
   * prompt instead.
   */
  minHalfHFovDeg: 40,
  maxVFovDeg: 100,

  /**
   * THE LENS OPENS WITH SPEED.
   *
   * A wider field pushes everything near the edge of the frame outward faster
   * than it was going, which the eye reads as going faster, and it is the
   * oldest speed cue there is. A few degrees is all it wants: enough that
   * opening the throttle is felt in the picture, not so much that the cabin
   * visibly stretches. Less in the cockpit than astern, because in there the
   * instruments are in shot and they shrink as the lens opens.
   *
   * Degrees of vertical field added at full ahead, and how fast the lens
   * follows the airspeed, per second. Switched off under reduced motion.
   */
  speedFov: { chase: 8, cockpit: 5, smoothing: 2.2 }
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

  /**
   * How the cabin is glazed.
   *
   * The cab hangs under the gas bag, so there is no glass overhead. Angles are
   * polar, measured from straight up, which is how SphereGeometry wants them.
   * roofAngle is where the deckhead stops and the window starts: 62 degrees
   * puts the header a comfortable way above the eye line without turning the
   * cabin into a letterbox. The sweep carries the glass down past the floor,
   * because a hauler pilot needs to see what is below them.
   */
  /**
   * The cabin's outer skin, for when it is seen from outside. See
   * `buildOuterSkin` in scene/cockpit.js. Every piece is drawn on its outside
   * face only, so none of it shows from the pilot's seat.
   *
   * `standoff` is how far outside the capsule the skin sits, as a share of
   * its radius, so it clears the brass frames. `backHalfDeg` is how far
   * either side of dead astern the solid back runs; the rest of the way round
   * is window. `glassOpacity` is how much the windows hide of what is inside
   * them, far more than the five in a hundred the pilot looks out through.
   */
  outer: {
    standoff: 1.012,
    plateColour: SHIP.paint.side,
    bellyColour: SHIP.paint.belly,
    /** the back wall as seen past the pilot, through the glass */
    liningColour: 0x5a4632,
    backHalfDeg: 62,
    glassColour: 0x9fd8c2,
    glassOpacity: 0.34
  },

  glazing: {
    roofAngle: 62 * Math.PI / 180,
    sweep: 96 * Math.PI / 180
  },
  /**
   * The brass cage around the glazed bubble.
   *
   * ONE evenly spaced ring of meridians, offset by half a step so that none
   * of them runs down the middle of the forward view. The two nearest dead
   * ahead are drawn thick, and those are the windscreen's mullions: the pane
   * the pilot flies through is a window in a frame rather than an unbroken
   * bubble. Every other member is a hair thin rib you are not meant to notice.
   *
   * Making them one ring rather than two independent sets is what stops the
   * mullions being a coincidence that has to be maintained by hand. Change
   * `meridians` and the frames simply move with the cage, still symmetric,
   * still half a step off centre, with no member hidden inside another.
   *
   * At 8 the members sit every 45 degrees and the mullions land 22.5 either
   * side of dead ahead, which frames the view without crowding the nose.
   */
  meridians: 8,
  ribThickness: 0.008,
  /**
   * The shell the battle damage cracks are drawn on sits just inside this, at
   * COCKPIT.damage.crackRadius, and the cracks are clipped clear of every
   * frame member by an angle worked out from this thickness. Fatten the
   * frames and `damage.paneMarginDeg` has to grow with them.
   */
  mullionThickness: 0.023,
  /** the deck plate the capsule sits on, below the eye */
  deckY: -0.40,
  /**
   * THE BOARD. A curved console in front of the pilot, modelled with the rest
   * of the cabin in models/cabin.py. Run `npm run models` after changing it.
   *
   * It has to read as a real instrument board without eating the bottom of
   * the screen, because the player needs to see ore and drifters coming in
   * low: nothing on it stands higher in front of her than the dials do.
   *
   * `top`, `foot` and `edge` are a slice through it, each [out from the eye,
   * up]: the fascia runs from `top` down to `foot`, leaning back to face her,
   * and the shelf from there to `edge`, under her hands. It runs `sweepDeg`
   * either side of dead ahead. The rest say how high on the fascia each row
   * of lamps sits and how big a lamp is.
   */
  board: {
    top: [0.520, -0.158],
    foot: [0.455, -0.262],
    edge: [0.405, -0.275],
    sweepDeg: 52,
    oreY: -0.1985,
    oreLamp: 0.0105,
    barY: -0.227,
    barWidth: 0.15,
    /** the hull's red lamp to port and the hold's amber to starboard */
    sideLampDeg: 36,
    sideLampY: -0.224,
    sideLamp: 0.013
  },
  /** how much bigger than life the cabin is modelled. See models/cabin.py. */
  modelScale: 4,
  /** the arc the dials stand on, how far apart they are, and how far back they lean */
  consoleRadius: 0.48,
  consoleY: -0.205,
  consoleSpreadDeg: 21,
  consoleTilt: 0.55,
  dialRadius: 0.072,

  /**
   * The projected head up display, floating just inside the canopy glass.
   * Shows where you are going and how far is left to run.
   */
  /**
   * The projected head up display, floating just inside the canopy glass.
   *
   * Narrow enough to sit INSIDE the two window mullions. At 0.62 it was wider
   * than the frames, so the brass crossed both ends of it and the destination
   * and the distance were read over lit metal. The projection does not depth
   * test, so it is not occluded, it just loses its contrast on the one
   * instrument that says where the ship is going.
   *
   * The bound is width/2 < tan(mullion yaw) * |z|, which at 22.5 degrees and
   * this z is 0.497.
   */
  hud: {
    /** right up under the header, so a dock that is higher than her has its
        mark in clear glass below the plate and not behind it */
    y: 0.214,
    z: -0.60,
    width: 0.46,
    height: 0.155,
    tilt: -0.12,
    /** how bright the writing on the glass is. At 1 it starts to bloom. */
    glow: 0.85
  },

  /** glass canopy tint and how much it dims the world behind it */
  glassColour: 0x9fe8c6,
  glassOpacity: 0.055,
  /** gauge needle sweep, degrees either side of centre */
  needleSweep: 120,
  /** the console's own warning lamp thresholds, as a fraction of max */
  hullWarnAt: 0.35,
  hullCriticalAt: 0.15,
  holdWarnAt: 0.85,

  /**
   * The speedo.
   *
   * She has a throttle now, so how fast she is actually going is a real
   * number the pilot is steering by, and until this there was no instrument
   * anywhere that showed it. It sits outboard of the hold gauge, on the
   * console's own arc, which keeps the order the same as the flat dials in
   * the corner: hull, hold, speed.
   *
   * `angleScale` is in units of consoleSpreadDeg, so the dial lands on the
   * outer panel rather than floating between two of them.
   */
  speedDial: {
    angleScale: -1.92,
    /**
     * Smaller than the hull and hold gauges, and lifted up the console face.
     *
     * Smaller because hull and hold are the two numbers a run is lost on and
     * this one is not, so the board should not give all three the same weight.
     * Lifted because out at the edge of a wide field of view the console falls
     * away below the frame, and at full size the bottom of the face and its
     * top numeral were cut off by the edge of the screen.
     */
    radiusScale: 0.78,
    lift: 0.052,
    colour: 0xe8c27a
  },

  /**
   * The climb gauge.
   *
   * The speedo's opposite number, outboard of the hull gauge on the port side,
   * the same size and at the same height so the console stays symmetrical.
   * Straight up is level flight; it leans the way she is going.
   */
  climbDial: {
    angleScale: 1.92,
    radiusScale: 0.78,
    lift: 0.052,
    colour: 0x8ff0bd
  },

  /**
   * The compass on the glass.
   *
   * A strip of the card sliding beneath a fixed line as she turns, with a pip
   * for where the dock lies and her height printed under it.
   *
   * Set LOW, along the foot of the windscreen just above the console, and not
   * tucked under the destination projection where it was first tried. Under
   * the projection is the dead centre of the canopy: the reticle is there, and
   * so is every drifter she is trying to shoot. Down by the coaming it is one
   * glance below the fight, which is where a ship keeps its compass.
   *
   * The card is painted ONCE, all the way round, and moved by sliding the
   * texture. Repainting a canvas for every degree of a turn is the upload a
   * frame that the projection above goes out of its way to avoid.
   */
  compass: {
    width: 0.36,
    /** keeps the card's pixels square: width * card.h / (card.w * span / 360) */
    height: 0.0506,
    /** height of the strip's centre, in the cabin's own frame */
    y: -0.082,
    /** the fixed line she reads the heading against */
    lubberWidth: 0.004,
    /** the dock pip, across its base */
    pipSize: 0.016,
    /** the height readout under the card */
    readWidth: 0.19,
    readHeight: 0.0285,
    card: { w: 2048, h: 96 },
    read: { w: 320, h: 48 }
  },

  /**
   * Dial faces.
   *
   * Each face is drawn from this rather than from a flag, so a new instrument
   * is a table entry and not another branch in the painter. `bands` are
   * [from, to, colour] along the scale, 0 empty to 1 full. `marks` are the
   * numerals, [value, label], where a null label is filled in by the caller
   * for a scale that depends on a tuning number.
   */
  dialFaces: {
    /**
     * Read as a proportion, not in plates. The needle is a fraction of
     * whatever the hull maximum happens to be, and plating moves that
     * maximum, so a face painted with numbers would start lying the moment
     * the first plate was bolted on. The exact plate count is on the flat
     * gauge in the corner, which can afford to be rewritten every frame.
     */
    hull: {
      bands: [[0, 0.32, '#7d1d16'], [0.32, 0.55, '#8a6f1c'], [0.55, 1, '#2f5c46']],
      marks: [[0, '0'], [0.5, 'HALF'], [1, 'FULL']]
    },
    hold: {
      bands: [[0, 0.85, '#2f5c46'], [0.85, 1, '#7d1d16']],
      marks: [[0, '0'], [0.5, 'HALF'], [1, 'FULL']]
    },
    /**
     * No red on the speedo. Full ahead is where a hauler pilot wants to be,
     * and a red band at the top would teach exactly the wrong lesson. The
     * dark band at the bottom is the standing start she has to work out of.
     *
     * Full ahead is not the end of it. The pale band past it is speed she can
     * only be GIVEN, by a wind, and a pilot who has never found one can see
     * that there is something to find. It starts at AIR.dialFull.
     */
    speed: {
      bands: [[0, 0.08, '#3a3a3a'], [0.08, 0.7, '#2f5c46'], [0.7, 1, '#7fb4cf']],
      marks: [[0, '0'], [0.7, null], [1, null]]
    },
    /**
     * Neither end is a danger, so neither is red. Diving is amber only so the
     * two halves can be told apart at a glance, and the dark band in the
     * middle is level flight, which is where the needle spends a run.
     */
    climb: {
      bands: [[0, 0.42, '#8a6f1c'], [0.42, 0.58, '#3a3a3a'], [0.58, 1, '#2f5c46']],
      marks: [[0, 'DOWN'], [0.5, 'LEVEL'], [1, 'UP']]
    }
  },

  /**
   * The workbench and the repair rig.
   *
   * These two benches either side of the pilot used to be where the work was
   * done: Q and E swung the chair round to face one, a lit board hung over it
   * and a second key did the job. All of that went to the workshop panel, see
   * `ui/workshop.js` for why. What is left is the furniture, and it earns its
   * place: the moulds and the hopper light when the panel has something
   * ready, so the cabin and the panel say the same thing in the same moment,
   * and the cabin is a workshop you fly from rather than a glass box.
   *
   * Angles are yaw in degrees, positive to the left, matching CAMERA.look.
   */
  benches: {
    craftYaw: 60,
    repairYaw: -60,

    /**
     * The bench top, metres from the eye.
     *
     * The radius is not free. The outermost console panel reaches radius
     * 0.574 at yaw 42, and the canopy is only 0.739 across at bench height,
     * so the bench top has to thread between them: at 0.64 with a 0.30 by
     * 0.13 top its corners run 0.594 to 0.721, which clears the panel by
     * 20 mm and the glass by 18 mm.
     */
    benchRadius: 0.64,
    benchY: -0.25,
    benchWidth: 0.30,
    benchDepth: 0.13,
    /** bench top thickness, and the drop from its underside to the deck plate */
    benchThickness: 0.026,
    benchLegDrop: 0.112,

    /** the three recipe moulds, offset sideways along the bench */
    slotOffsetX: 0.095,
    mouldRadius: 0.032,
    mouldRingRadius: 0.046,
    /** how far a mould that can be built stands proud, and how it breathes */
    mouldLift: 0.008,
    mouldBobAmp: 0.003,
    mouldBobRate: 3,
    /**
     * How brightly a mould burns when its recipe can be built, and when it
     * cannot. Banked down hard on purpose: a bright ember low in the
     * periphery competes with the drifters for attention, and the workshop
     * chip is already carrying that job.
     */
    mouldGlow: 0.15,
    mouldRingGlow: 0.25,
    mouldIdle: 0.04,
    /** the patch hopper, lit when a patch would work, and not */
    hopperGlow: 0.15,
    hopperIdle: 0.05,
    /** how hard a mould or the hopper flares in the moment its job is done */
    flashGain: 2,
    /** where the hopper and the valve wheel stand on the repair bench, from its middle */
    hopperAt: [0.062, 0.046, -0.020],
    valveAt: [0.105, 0.044, 0.034],
    /** how fast the valve wheel unwinds after a patch, radians per second */
    wheelSpinRate: 9,

    /** colour of each recipe's mould, so a good has an identity in the world */
    goodColour: { valve: 0xe0603f, coil: 0x7fd1a6, ballast: 0xe8c27a }
  },

  /**
   * Rates for everything in the cabin that moves or breathes, per second.
   * Anything in here that is decoration rather than information is stilled
   * under prefers-reduced-motion.
   */
  motion: {
    /** the flare on a mould or the hopper after a craft or a patch */
    flashDecay: 1.6,
    /** warning lamp blink */
    lampBlinkRate: 12
  },

  /** the three ore lamps on the centre panel, degrees apart */
  oreLampSpreadDeg: 5.2,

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
     *
     * The stage is worked out from the hull and nothing else, so it comes back
     * DOWN when the hull does: a patch that lifts her over a threshold takes
     * the newest fracture off the glass again. That is not how glass behaves
     * and it is the right call anyway, because the canopy is a gauge first,
     * and a gauge that only ever read worse than the truth would be one more
     * thing telling a child the leg is lost when it is not.
     */
    stages: [0.78, 0.55, 0.32, 0.15],

    /**
     * THE CRACKED CANOPY.
     *
     * A shell just inside the glass, with the fractures painted on a canvas.
     * It used to be a web of thick chalk lines scrawled across the side
     * windows and straight over the brass frames, and the complaint was that
     * it looked terrible, which it did. Three things were wrong and each has
     * a number below.
     *
     * It was drawn too coarse. A 1024 canvas over half the cabin is under six
     * texels to a degree, and the screen has fifteen, so every line came out
     * three times its width and soft. The shell now covers only the glass a
     * crack can be on, `crackSpanDeg` across and down from the roof line, and
     * the canvas is twice the size, which makes a texel very nearly a pixel.
     * The band is as tall as the canvas makes it at the same scale both ways,
     * so a line is the same width whichever way it runs.
     *
     * It ignored the frames. A crack belongs to the pane it is in: it runs to
     * the edge of the glass and stops, because the next pane is a different
     * piece of glass. Each site is clipped to its own pane, `paneMarginDeg`
     * inside the centre line of the frame member either side, which clears
     * the widest of them (the mullions, 1.7 degrees to the edge) with a
     * little glass to spare, and `headerMarginDeg` under the roof line for
     * the same reason. `crackFloorDeg` is how far below eye level anything is
     * drawn at all: under that it is behind the console and the benches.
     *
     * And it sat on the sky like paint. See `crackInk`.
     */
    crackRadius: 0.755,
    crackCanvas: { w: 2048, h: 1024 },
    crackSpanDeg: 140,
    paneMarginDeg: 2.6,
    headerMarginDeg: 3.2,
    crackFloorDeg: -14,

    /**
     * How solid the fractures are, at the first stage and at the last.
     *
     * Lower than it was at the top, and no longer nothing at the bottom. The
     * old web faded up from a seventh of its strength, which a chalk line can
     * survive and a hairline cannot: at that strength the first crack was not
     * there at all. What gets worse with the hull now is how MUCH glass is
     * cracked, more sites and each one run further, and the strength of the
     * line moves only a little.
     */
    crackOpacityFirst: 0.42,
    crackOpacity: 0.5,

    /**
     * How far a fracture has run when it first appears, as a share of its
     * full reach. It then grows to the whole of it by the last stage, so the
     * same cracks lengthen as the hull goes rather than being swapped for
     * different ones.
     */
    crackFirstReach: 0.62,

    /**
     * A cone around dead ahead that cracks, and only cracks, are erased from.
     *
     * The brief says no death spiral. A fracture across the aiming point
     * means the more hull you have lost the harder it is to avoid losing
     * more. No site below is in the forward pane, and a crack cannot leave
     * its pane, so today this erases nothing: it is here so that it stays
     * true if a site is ever moved. Sixteen degrees and its fade reach the
     * mullions at eye level, which is the whole of the glass she aims through.
     */
    clearConeDeg: 16,
    /** how soft the edge of that cone is, in degrees */
    clearConeFadeDeg: 5,

    /**
     * Where the glass is struck: yaw and pitch of each impact in degrees, yaw
     * positive to the left and pitch positive up, and how far its longest
     * crack runs. One per stage, in order.
     *
     * Fixed, and grown from a fixed seed, so a stage is always the same
     * picture and a refit always clears the same glass. All four are in the
     * side windows, the first two wide and the later two further in, and all
     * of them above the dials so that what is drawn can
     * be seen. The side panes run from 22.5 to 67.5 degrees either side.
     */
    crackSites: [
      { yaw: -46, pitch: 13, reach: 11 },
      { yaw: 44, pitch: 6, reach: 12 },
      { yaw: -32, pitch: 4, reach: 9 },
      { yaw: 31, pitch: 17, reach: 10 }
    ],
    /** the dice the fractures are grown with. Change it for different cracks. */
    crackSeed: 1907,

    /**
     * How a fracture grows. Angles in radians unless they say degrees, lengths
     * as a share of the site's reach, widths in canvas pixels.
     *
     * A strike throws `spokes` cracks outward. Each one wanders a little every
     * step and now and then kinks, which is what keeps it from looking ruled.
     * Along the way it forks into children that are thinner and shorter and
     * leave at a real angle, to `depth` generations. Glass also breaks ACROSS
     * between neighbouring cracks close to the strike, which is what the two
     * `linkRings` are: [nearest, furthest, chance] for each.
     *
     * The strike itself is small and tight: a few short broken arcs round a
     * chipped core a third of a degree across. Not a milky dot.
     */
    fracture: {
      spokes: [5, 7],
      spokeJitter: 0.7,
      spokeLength: [0.5, 1],
      stepDeg: 0.75,
      wander: 0.12,
      kinkChance: 0.18,
      kink: [0.25, 0.6],
      branchChance: 0.17,
      branchAngle: [0.3, 0.8],
      branchLength: [0.35, 0.7],
      branchWidth: 0.72,
      depth: 3,
      /** at the root, and how it thins over each third of its length */
      width: 1.5,
      taper: [1, 0.72, 0.45],
      linkRings: [[0.12, 0.26, 0.85], [0.3, 0.5, 0.4]],
      linkWidth: 0.8,
      arcs: [5, 8],
      arcRadiusDeg: [0.5, 2.1],
      arcSweepDeg: [25, 80],
      arcWidth: 0.9,
      chipRadiusDeg: [0.22, 0.38],
      chipPoints: 7
    },

    /**
     * What a fracture is drawn in.
     *
     * NOT ADDITIVE, and that was looked at. Light added to a sky that is
     * already bright cream has nowhere to go: the pixel is at white before the
     * crack gets there, and the fracture vanishes exactly where the pilot is
     * most likely to be looking. Added over the dark deep it would blaze. A
     * crack in real glass against a bright sky reads mostly as a fine DARK
     * line, where the break turns the light away, with a bright one beside it
     * where the edge catches. So each crack is those two: a pale body, and a
     * hair of shadow down one side of it only. The shadow carries it over
     * cream and amber, the body carries it over cloud shadow and the deep.
     * The old web had a seven pixel bruise under every line; this is a
     * glint, under one pixel off to the lower right as the pilot sees it
     * (the canvas is mirrored on the inside of a sphere, hence the sign).
     *
     * `glint` is laid over the stretches of crack that happen to lie near
     * one angle, as if the sun were catching those and not the rest.
     */
    crackInk: {
      edge: 'rgba(28,20,12,0.62)',
      edgeOffset: [-0.9, 0.9],
      body: 'rgba(232,243,250,0.82)',
      glint: 'rgba(255,255,255,1)',
      glintAngleDeg: 52,
      glintSpreadDeg: 18,
      glintGain: 0.35,
      chip: 'rgba(236,245,252,0.42)'
    },

    /** the warning lamp bank in the top of the fascia, all of it between the two big dials */
    lampCount: 5,
    lampSpreadDeg: 17,
    lampY: -0.172,
    lampSize: 0.0095,
    /** how black the brass and the panels go at zero hull, 0 none, 1 charcoal */
    scorchMax: 0.72,
    /** sparks off the console */
    sparkCount: 26,
    sparkLife: 0.42,
    sparkSpeed: 0.55,
    sparkSize: 0.012,
    /** how fast a spark falls back onto the panel, units per second squared */
    sparkGravity: 1.6,
    /** seconds between self starting sparks, from the last stage down */
    sparkIdleGap: 0.7,
    /**
     * Smoke blowing past the canopy. Kept out to the sides and kept small:
     * a puff subtending fifty degrees a metre from the eye is not atmosphere,
     * it is a blindfold, and the same clear cone argument applies as to cracks.
     */
    smokeCount: 9,
    smokeSpeed: 7.5,
    /** seconds between puffs, and how far out to the side they are born */
    smokeGapMin: 0.22,
    smokeGapJitter: 0.16,
    smokeSideMin: 0.34,
    smokeSideMax: 0.72,
    smokeLowY: -0.62,
    smokeHighY: -0.16,
    /**
     * Smoke is spawned in cockpit space, where the eye is the origin. The nose
     * and the harvest gun sit about 1.8 ahead of it, so smoke starts there and
     * blows back past the ear.
     */
    smokeStartZ: -1.7,
    smokeEndZ: 1.0,
    smokeSize: 0.34,
    /** smoke only starts once this many stages of damage are showing */
    smokeFromStage: 2
  }
};

/**
 * The floating dock: whichever of the stations she is nearest.
 *
 * It is a pale shape on the sky from more than a thousand units off, comes up
 * out of the haze as she nears it, falls away into it behind her as she leaves,
 * and the deck and the ledger read over the moored view. What sets the seven
 * apart is in STATION_LOOKS, below this.
 */
export const DOCK = {
  /**
   * How near a berth she must be for its dock to be in the world, in units.
   * Further off than this it is the far shape of it that she sees: see `haze`.
   *
   * A DISTANCE, not a countdown. The leg has been measured in distance since
   * she got a throttle, and this was the last thing still reading the clock:
   * a pilot who dawdled ran the clock down while the dock was still a long
   * way off by distance, so it appeared and parked at the berth while the
   * waypoint was still calling it a kilometre out.
   *
   * Because it is a distance, and the dock closes it as she covers it, the
   * dock now holds still against the clouds at ANY throttle, which is what
   * the run in was always supposed to look like. About ten seconds at full
   * ahead.
   */
  approachDistance: 340,
  /**
   * How far beyond the berth the structure stands, seen from the side she
   * comes from. The berth is the clear air in front of the pier.
   *
   * The pier she comes in to reaches `front` out from the middle, and she is
   * moored once she is within LEG.arriveWithin (34) of the berth. Much less
   * than this and those two overlap: she could be moored with her nose through
   * the pier, and at cast off the far camera, 21 astern of her, was sat in it.
   */
  holdOff: 64,
  /**
   * The dock always faces her while it is far off, and once she is in range it
   * holds still. If she goes right round behind it, further round than
   * `turnBeyond` (the cosine of the angle from its face), it is turned again,
   * but only while she is looking elsewhere: more than `unseen` (a cosine) off
   * the way the camera points, and not nearer than `turnClear`. The straight
   * line in to the berth would otherwise go through the tower.
   */
  turnBeyond: -0.5,
  unseen: 0.17,
  turnClear: 130,
  /** seconds for the last of the flight to melt into the view of the mooring */
  dissolve: 0.9,
  /**
   * A DOCK IS SOLID. See flight/solid.js.
   *
   * Each is measured into a shell: `sectors` bearings round by bands `band`
   * units high, and how far out it reaches in each, from corners no more than
   * `grain` apart on any face (and no face cut finer than `finest` to a side).
   * She is kept `pad` outside that, with `tall` of room above and below for her
   * own height. Put out sideways as a rule, but over or under if that is
   * nearer, looked for every `step` units as far as `climb`. Nothing is asked
   * at all further than `farthest` from the middle of it.
   *
   * A bump is told (a clang, a thud and a word) when she meets it going in at
   * more than `bumpAbove` of full ahead, and not again for `grace` seconds.
   */
  solid: { band: 2.5, sectors: 32, grain: 1.2, finest: 40, pad: 2.6, tall: 2.2, step: 0.5, climb: 7, farthest: 80, bumpAbove: 0.2, grace: 1.5 },
  /**
   * Where it comes to rest, relative to the ship at the origin.
   *
   * Framed against the arrival camera, which sits at CAMERA.idle looking a
   * little down at the moored ship. From there the dock is 92 units out and
   * about 14 degrees above the view axis, so the ring fills the top of the
   * frame with the ship in the near foreground under it.
   */
  moor: { x: 0, y: 7.5, z: -92 },
  /**
   * And where it stands behind the deck screen, which is all cards but for a
   * strip across the top: how far off, and where on the glass its name board
   * goes, from the middle, 1 being the edge. Not drawn on a window narrower
   * than it is tall, where there is no strip to see it in.
   */
  deck: { away: 92, x: -0.68, y: 0.76 },
  /** how far out in front the head of the berth's pier reaches, fenders and all */
  front: 29,
  /**
   * THE GAS BALLOONS, as models/station.py builds one: this big, of so many
   * strips of cloth, sewn in rows that end at these angles down from the
   * crown. The three narrow rows are where a band goes. `bagHoops` are the
   * rows with a rope round their top edge, and the net hangs from row `bagNet`.
   */
  bagRadius: 9,
  bagGores: 16,
  bagRows: [5, 22, 38, 44, 58, 67, 80, 92, 98, 114, 132, 160],
  bagHoops: [2, 4, 5, 7, 9],
  bagNet: 5,
  /** the hoop its load hangs on: how wide, and how far below the balloon's middle */
  hoopRadius: 2.3,
  hoopDrop: 16.5,
  /** the piers, and the shorter ones */
  pierLong: 15,
  jettyLong: 11,
  /** the chimneys of one bank: where each stands and how tall, and how far up a mast its lamp is */
  stackTops: [[-1.6, 8.5], [0, 10.5], [1.6, 7.2]],
  mastLamp: 11,
  /**
   * WHERE THE LAMPS ARE on each part that has them, in the part's own space.
   * Above the walk they are on posts, and below it they hang. The model is
   * built from these and so is the glow round each. See `layLights` in scene/yard.js.
   */
  lampsOn: {
    pier: [[-1.6, 2.5, 2.4], [1.6, 2.5, 6.2], [-1.6, 2.5, 10], [1.6, 2.5, 14.4], [-1.6, 2.5, 14.4], [0, -2.6, 14.2]],
    jetty: [[1.35, 2.5, 3], [-1.35, 2.5, 7], [1.35, 2.5, 10.5], [0, -2.5, 10.2]],
    deck: [[-15.3, 2.6, 4.6], [15.3, 2.6, 4.6], [-15.3, 2.6, -4.6], [15.3, 2.6, -4.6], [-8.2, 2.6, 11.8], [8.2, 2.6, 11.8], [-8.2, 2.6, -11.8], [8.2, 2.6, -11.8], [-12.2, -2.4, 8.2], [12.2, -2.4, 8.2]],
    berth: [[-4.8, 2.5, -2.3], [4.8, 2.5, -2.3], [-8.2, -2.4, 0], [8.2, -2.4, 0]],
    tower: [[1.9, 12.4, 1.9], [-1.9, 12.4, 1.9]],
    ring: [[25.7, -2.7, 8.3], [19.1, -2.7, 19.1], [8.3, -2.7, 25.7], [-8.3, -2.7, 25.7], [-19.1, -2.7, 19.1], [-25.7, -2.7, 8.3], [-25.7, -2.7, -8.3], [-19.1, -2.7, -19.1], [-8.3, -2.7, -25.7], [8.3, -2.7, -25.7], [19.1, -2.7, -19.1], [25.7, -2.7, -8.3]],
    chandelier: [[5.2, -4.1, 0], [3.7, -4.1, 3.7], [0, -4.1, 5.2], [-3.7, -4.1, 3.7], [-5.2, -4.1, 0], [-3.7, -4.1, -3.7], [-0, -4.1, -5.2], [3.7, -4.1, -3.7], [3.1, -6.1, 1.3], [-1.3, -6.1, 3.1], [-3.1, -6.1, -1.3], [1.3, -6.1, -3.1], [1.6, -7.7, 0.7], [-0.7, -7.7, 1.6], [-1.6, -7.7, -0.7], [0.7, -7.7, -1.6]],
    headframe: [[3.2, -9.6, 3.2], [-3.2, -9.6, 3.2], [3.5, -17.8, 3.5], [-3.5, -17.8, 3.5]]
  },
  /** the round girder under Cinder Dock, how far a windmill's blade reaches, and from one bucket of a mine's chain to the next */
  ringRadius: 27,
  rotorReach: 5,
  bucketPitch: 2.5,
  /**
   * WHAT MOVES, under a station. Each of these parts is all of one stuff and is
   * drawn by itself. `spin` goes round, that fast, `slide` goes along itself by
   * one bucket and begins again, and `sway` is how far a thing hanging swings.
   * An entry in a look may have a `rate` of its own, against these. All of it
   * stands still for a player who asked for less movement.
   */
  moves: { rotor: { spin: 1.1 }, buckets: { slide: 1.1 }, chute: { sway: 0.05 } },
  /** how many steps the lamps' breathing takes going round the dock, and how wide each glows */
  lampCount: 12,
  lampGlow: 4.4,
  /**
   * The name board, on legs at the front of the deck, facing the incoming
   * ship. It stands clear of the edge of the deck as seen from the arrival
   * camera, which looks UP at the dock: any lower and the deck crosses out the name.
   */
  boardWidth: 20.5,
  boardHeight: 6.4,
  boardY: 7,
  boardZ: 10.4,
  /** where the berth's own part stands, and the signal lamps either side of it */
  berthAt: [0, 1.2, 28],
  signals: [
    { x: -8.3, y: 4.2, z: 27.6, col: 0xff5a3c },
    { x: 8.3, y: 4.2, z: 27.6, col: 0x38ff96 }
  ],
  /**
   * The warm halo that shows through the fog before the structure does.
   * It blooms across a band of distance: at `haloPeak` units out it is at full
   * strength, and it is gone `haloFalloff` either side of that. Tuned so the
   * glow appears out of the murk about halfway through the run in and has
   * faded by the time the dock itself is legible.
   */
  haloSize: 150,
  haloPeak: 285,
  haloFalloff: 105,
  haloOpacity: 0.7,
  /**
   * THE DOCKS' OWN HAZE. See scene/dockair.js.
   *
   * Near to, a dock is seen through the same fog as everything else with the
   * distance counted short: `solid` of it for paint and `lamp` of it for lights.
   * That alone would have it gone by 350 units, so it is never less clear than
   * `farSolid` and `farLamp`, falling away over `fall` units, and it fades out
   * for good between `goneFrom` and `gone`. That works out for paint at 0.40
   * of it seen at 200 units, 0.38 at 340, 0.36 at 500, 0.33 at 800 and 0.30 at 1200.
   *
   * `gone` is as far as it can be: only two docks are ever drawn far off, and
   * there are spots between Cinder Dock, Vaneport and Kettle Bay that are 1330
   * from all three of them.
   */
  haze: { solid: 0.62, lamp: 0.4, farSolid: 0.42, farLamp: 0.7, fall: 3500, goneFrom: 1230, gone: 1390 },
  /**
   * The lights of one far off, in scene/faroff.js: the beacon's flash and the
   * glow behind the whole place come up between `lightFrom` and `lightFull`,
   * as the near dock's beam and halo go. The lamps are down to `lampDim` by a
   * thousand units. `glowSize` is how wide the glow is, and never less
   * than `glowLeast` of its distance, `glow` how strong,
   * `flash` how big the beacon is, against its distance, so it is a star of the
   * same size however far off, and `turn` how fast the shape may come round, radians a second.
   */
  far: { lightFrom: 330, lightFull: 560, lampDim: 0.6, glowSize: 130, glowLeast: 0.17, glow: 0.55, flash: 0.1, turn: 0.3 },
  /** how close the dock must be before the pilot is told it is in sight */
  hailDistance: 260,
  /** how far the beacon throws */
  beaconReach: 22,
  /**
   * Station keeping drift, applied in every phase. While the dock is holding
   * short it is the only thing moving, which is what stops it reading as a
   * painted backdrop.
   */
  /** how much higher she is hung in a tall window, where the title comes lower */
  tallLift: 20,
  driftAmp: 0.9,
  driftRate: 0.35,
  driftYaw: 0.02,

  mooringRadius: 0.04,
  /** where the mooring lines leave the dock, in its own space */
  mooringFrom: { x: 7, y: 1.95, z: 27.9 },
  /** and where the lower pair land on the ship, in hers: the cleats on her shoulders */
  mooringTo: { x: 0.64, y: -0.06, z: -0.2 },
  /** name board canvas, and the type that has to fit on it */
  boardCanvas: { w: 1024, h: 320 },
  boardNameSize: 150,
  boardNameMin: 48,
  boardNameMaxWidth: 930
};

/** The iron town every station is built on: a deck on brackets, a hull under it, and the pier she comes in to. */
const TOWN = [['deck ribs hoses', { at: [0, 1.2, 0] }], ['hull', { at: [0, 0.95, 0] }], ['pier', { at: [0, 1.2, 12.4], size: [1, 1, 0.87] }], ['berth berthLights', { at: [0, 1.2, 28] }], ['board'], ['folk', { at: [0, 1.2, 0] }]];
/** How high the under side of that hull is, which is what most of them hang the rest from. */
const FOOT = -5.45;
/** Which way a balloon points from its hoop: straight up, but for how far another has shoved it aside. */
const rise = (size, [px, pz] = [0, 0]) => { const long = DOCK.hoopDrop * size; return [px, Math.sqrt(long * long - px * px - pz * pz), pz]; };
/**
 * A balloon, BY THE HOOP IT PULLS ON, which is what has a place: over whatever
 * it is tied to. It floats straight up from there. `push` is how far aside its
 * middle is, [x, z], and is only for one with another leaning on it. It has a
 * net over it or a rope in swags. No two are turned the same way.
 */
const BALLOON = (x, y, z, size = 1, how = {}) => {
  const { over = 'net', push, ...rest } = how, up = rise(size, push), long = DOCK.hoopDrop * size, turn = (x * 31 + z * 17 + y * 7) % 60;
  // Tipped about its own x and then about the world's z, with the turn in between.
  const a = turn * Math.PI / 180, nod = Math.asin(up[2] / long / Math.cos(a)), lean = Math.atan2(up[1], up[0]) - Math.atan2(Math.cos(nod), Math.sin(nod) * Math.sin(a));
  return ['balloon rig ' + over, { at: [x + up[0], y + up[1], z + up[2]], size, turn, nod: nod * 180 / Math.PI, lean: lean * 180 / Math.PI, ...rest }];
};
/** Lines from a balloon's hoop, given as it was to BALLOON, down to where they are made off. */
const LINES = (x, y, z, size, feet, r = 0.09, push) => feet.map(f => {
  const long = Math.hypot(f[0] - x, f[2] - z) || 1, out = DOCK.hoopRadius * size, ox = (f[0] - x) / long * out, oz = (f[2] - z) / long * out, up = rise(size, push);
  return [[x + ox, y - (up[0] * ox + up[2] * oz) / up[1], z + oz], f, r];
});
/** The same again on the other side of her, for what comes in pairs. */
const PAIR = make => [make(1), make(-1)];
/** A windmill let down `down` units from a deck: the mast, the generator on the foot of it, and what goes round. */
const MILL = (x, y, z, down, size, rate) => [['hangmast', { at: [x, y, z], size: [size, (down - 1.1 * size) / 8, size] }],
  ['nacelle', { at: [x, y - down, z], size }], ['rotor', { at: [x, y - down, z + 2.2 * size], size, lean: (x * 7 + down * 13) % 120, rate }]];
/** Which way a flag out on the wind is turned to be seen broadside. */
const ABROAD = 35;
/** Out to starboard and out to port, for a pier. */
const EAST = 90, WEST = -90;

/** How far from under the middle of its lift a town's weight may be, in units. */
export const LIFT_OFF = 3;

/**
 * THE SEVEN STATIONS, AND WHAT EACH IS LIKE TO LOOK AT.
 *
 * All of them are built from the parts of one model (models/station.py names
 * them) by scene/yard.js. A player should know which one it is by its outline
 * before the name can be read, so no two hang from the same balloons in the
 * same way: that is what is seen first. After that, the dye in the cloth and
 * the colour of the lamps. The iron is much the same rusty brown everywhere.
 *
 *   parts    [names, how]. Every part is built about its own foot, or where it
 *            hangs from. `how` may have `at`, where that goes, `size`, a number
 *            or one for each way with a minus to turn it over, `turn`, `lean`
 *            and `nod` in degrees, and `paint` or `bag` of its own. For what
 *            moves, `rate` is how fast against DOCK.moves, less than nothing being backwards
 *            `windows` is another light in its windows than the rest have
 *   bars     [from, to, how thick], to tie on whatever is up in the air
 *   paint    a pot in the model's paint shop, and what is in it here
 *   bag      the balloons' cloth, and how it is dyed: see DYED in scene/yard.js
 *   lamps    on every post. `two` is every other one. `beat` is how fast they
 *            breathe, how deep, and how far each is behind the one before it
 *   smoke    [n] puffs of `col` out of `at`, blown `drift` away as they fade
 *   glows    more spots of light: x, y, z, colour, how big, how bright
 *   moor     how much further back and lower than DOCK.moor it is stood
 *
 * THE BALLOONS ARE BIG FOR WHAT HANGS FROM THEM, and are packed close, so to
 * move or grow one is to look to its neighbours. Two whose hoops are nearer one
 * another than the two of them are wide MUST TOUCH, for there is nothing to hold
 * them apart, and where they do the cloth is pressed flat: see `pressed` in
 * scene/yard.js. Nothing else may go through the cloth. The trials measure that as well.
 *
 * AND THEY PULL STRAIGHT UP. Each stands over what it is tied to, and leans only
 * if another is pressing on it. Between them they lift from the middle of the
 * town's weight, or it would hang on one side: LIFT_OFF is as far out as that
 * may be. A balloon lifts by its size cubed.
 *
 * AND NO TWO GO DOWN THE SAME WAY. Seen from below, or against bright cloud,
 * what is under a town is most of its outline.
 *
 * NOTHING MAY REACH INTO THE BERTH, which is the ball of air LEG.arriveWithin
 * about a spot DOCK.holdOff in front. The trials measure that for all seven.
 */
export const STATION_LOOKS = {
  // The one every other is measured against: one great balloon and three about
  // it, cream and oxblood, over a broad iron deck with a crane at either end.
  // Under it is the round girder with its lamps, on four gantries from a drum.
  'Cinder Dock': {
    parts: [...TOWN, ['drumbase', { at: [0, FOOT, 0] }], ['ring', { at: [0, -8, 0] }],
      BALLOON(0, 13.4, 0.5, 1.88, { push: [0, 0.5] }), ...PAIR(s => BALLOON(s * 26.2, 11, 4, 1.45, { push: [s, 0.1] })), BALLOON(0, 13.4, -21.2, 1.18, { push: [0, -1.8] }),
      ['block', { at: [0, 1.2, 0], size: [1, 1, 0.92] }], ['cabin', { at: [0, 5.6, 0.5] }], ['tripod', { at: [0, 5.6, 0.5], size: [1.88, 0.96, 1.88] }],
      ...PAIR(s => ['pier', { at: [s * 15.8, 1.2, 4], turn: s * EAST }]), ...PAIR(s => ['jetty', { at: [s * 10.5, -2.2, 7.4], turn: s * 52 }]),
      ['jetty', { at: [0, 1.2, -12.3], turn: 180, size: [1, 1, 1.2] }],
      ['crane', { at: [13.2, 1.2, -5.4], turn: 74 }], ['hook', { at: [-13.2, 1.2, -5.4], turn: -74 }],
      ...PAIR(s => ['turret', { at: [s * 13.6, 0.2, 5.4] }]), ...PAIR(s => ['turret', { at: [s * 11, 0.2, -9], size: 0.8 }]),
      ['stacks', { at: [-12.6, 1.2, -0.6], size: 0.62 }], ['cistern', { at: [12.4, 1.2, 0], size: 0.85 }], ['goods', { at: [11.6, 1.2, 7.4], size: 0.7, turn: 45 }]],
    bars: [...PAIR(s => LINES(s * 26.2, 11, 4, 1.45, [[s * 23.9, 1.15, 5.3], [s * 23.9, 1.15, 2.7], [s * 28.3, 1.15, 5.3], [s * 28.3, 1.15, 2.7]], 0.09, [s, 0.1])).flat(),
      ...LINES(0, 13.4, -21.2, 1.18, [[-1.3, 1.15, -18.5], [1.3, 1.15, -18.5], [-1.3, 1.15, -23], [1.3, 1.15, -23]], 0.09, [0, -1.8])],
    paint: {}, bag: { dyed: 'belt', col: [0xe8d6ac, 0x97382e] }, windows: 0xffb14a, halo: 0xffb060,
    lamps: { col: 0xffb860, beat: [2.4, 0.25, 1] },
    beacon: { at: [0, 12.6, 0.5], col: 0x9cf0c4, rate: 0.9 },
    smoke: [[-13.6, 6.4, -0.6], [-12.6, 7.7, -0.6]].map(at => ({ at, n: 9, col: 0xb8a898, rate: 0.12, size: 15, solid: 0.7, drift: [-14, 9, -4] })),
    moor: { back: 60, down: 8 },
    sign: { owner: 'ORDO DEEP FREIGHT', line: 'MOORING BERTH OPEN', back: '#1a2226', trim: '#c9a227', name: '#ffdf9c', low: '#7fd1a6' }
  },

  // Steam and pipework: four balloons in a row on one long girder, boilers in
  // heaps on the deck, and a bank of chimneys going full blast at each end. Under it
  // a four square boiler house with its fires lit, and the ends of a great many pipes.
  'Kettle Bay': {
    parts: [...TOWN, ['furnace', { at: [0, FOOT, 0], size: [1.32, 0.92, 1.12], windows: 0xff5c1c }], ['downpipes', { at: [0, -13.1, 0], size: [1.5, 0.8, 1.15] }], ['pipes drum', { at: [0, 0.95, 0] }],
      ...PAIR(s => BALLOON(s * 37, 17.6, -2, 1.35, { over: 'swags' })), ...PAIR(s => BALLOON(s * 12.6, 17.6, -2, 1.45, { over: 'swags' })),
      ...PAIR(s => ['tower', { at: [s * 14.2, 1.2, -2] }]), ...[-36, -24, -12, 0, 12, 24, 36].map(x => ['beam', { at: [x, 15.1, -2] }]),
      ['block', { at: [0, 1.2, -2], size: [0.9, 1, 0.8] }], ['vats', { at: [0, 5.6, -2], size: 0.95 }],
      ['vats', { at: [-11.2, 1.2, 5.6], size: 0.65, turn: 40 }], ['vats', { at: [11.2, 1.2, 5.6], size: 0.65, turn: -10 }],
      ...PAIR(s => ['stacks', { at: [s * 20.6, -2.2, -8.5], size: [1.1, 1.55, 0.9], turn: s * 28 }]),
      ...PAIR(s => ['jetty', { at: [s * 14, -2.2, -5], turn: s * 118 }]), ...PAIR(s => ['jetty', { at: [s * 15.8, 1.2, 0], turn: s * EAST }]),
      ['tank', { at: [-5.6, 5.6, 0.8], size: 0.5, turn: 90 }], ['mast', { at: [0, 15.8, -2], size: 0.5 }]],
    bars: [...[-37, -12.6, 12.6, 37].flatMap(x => LINES(x, 17.6, -2, x * x > 999 ? 1.35 : 1.45, [[x - 3.4, 15.8, -2], [x + 3.4, 15.8, -2]])),
      ...PAIR(s => [29, 41].flatMap(x => [1.5, -1.5].map(z => [[s * x, 14.4, -2], [s * (x > 30 ? 26 : 25), 1.15, z], 0.08]))).flat()],
    paint: { oxblood: 0xb0592c, cream: 0x4a8a82, copper: 0x3f7f78, brass: 0xd88a48, steel: 0x725a4a },
    bag: { dyed: 'dipped', col: [0xf0e6cc, 0x2c9fae] }, goods: 0xc87a3c, windows: 0xffa040, halo: 0xffe0c0,
    lamps: { col: 0xffd9a0, beat: [1.2, 0.3, 0.5] },
    glows: [...PAIR(s => [-9, 0, 9].map(x => [x, -11, s * 10.3, 0xff5a18, 2.2, 0.45])).flat(), ...PAIR(s => [s * 15.4, -11, 0, 0xff5a18, 2.2, 0.45])],
    beacon: { at: [0, 21.3, -2], col: 0xffb070, rate: 0.6, lamp: 0xffe0b8 },
    smoke: [[-20.6, 14, -8.5], [20.6, 14, -8.5], [-22.2, 11, -9.3], [22.2, 9, -9.3]].map(at => ({ at, n: 16, col: 0xefe2d0, rate: 0.12, size: 30, solid: 1.5, drift: [Math.sign(at[0]) * 17, 25, -12] }))
      // And what drips out of the pipes underneath.
      .concat([[-6.9, -18.7, 0.9], [1.4, -19.8, 0.3], [5.4, -21.4, 2.3]].map((at, i) => ({ at, n: 9, col: 0xefe2d0, rate: 0.3 + i * 0.05, size: 11, solid: 0.9, drift: [3, -11, -2] }))),
    moor: { back: 44, down: 8.5 },
    sign: { owner: 'KETTLE BAY STEAM WORKS', line: 'MIND THE PIPES', back: '#0f3331', trim: '#e08a48', name: '#ffe9c8', low: '#8fe0d2' }
  },

  // High and windy: a slim town with seven small white balloons let out on long
  // lines above it, all at different heights, and pennants standing out from the masts.
  // Under it five windmills, let down on masts to where the wind is.
  'Vaneport': {
    parts: [...TOWN, ...[[0, FOOT, 1.5, 7, 0.95, 1], [-9.6, FOOT, 0, 12.5, 1.15, -0.8], [9.6, FOOT, 0, 15.5, 1.2, 0.7], [-24, 0, 0, 9, 0.9, 1.15], [24, 0, 0, 11.5, 0.9, -1.1]].flatMap(([x, y, z, down, k, rate]) => MILL(x, y, z, down, k, rate)),
      BALLOON(0, 42, -3, 0.96, { over: 'swags' }), BALLOON(-27.5, 20, 0, 0.75, { over: 'swags' }), BALLOON(27.5, 24, 0, 0.75, { over: 'swags' }),
      BALLOON(-13, 32, 8.6, 0.84, { over: 'swags' }), BALLOON(13, 37, 8.6, 0.81, { over: 'swags' }), BALLOON(-13.3, 25, -16.3, 0.69, { over: 'swags' }),
      BALLOON(13.3, 30, -16.3, 0.72, { over: 'swags' }),
      ['block', { at: [0, 1.2, -3], size: [0.72, 1, 0.8] }], ['block', { at: [0, 5.6, -3], size: [0.5, 0.95, 0.6] }], ['cabin', { at: [0, 9.8, -3], size: 1.1 }], ['mast', { at: [0, 13.4, -3], size: [1.3, 1.25, 1.3] }],
      ...PAIR(s => ['mast', { at: [s * 13.4, 1.2, -5], size: [1.2, 1.6, 1.2] }]),
      ...PAIR(s => ['pier', { at: [s * 15.8, 1.2, 0], turn: s * EAST, size: [1, 1, 1.15] }]), ...PAIR(s => ['jetty', { at: [s * 9.5, 1.2, -11], turn: s * 145 }]),
      ['flag', { at: [0.4, 25.2, -3], size: [1.5, 1.5, 1], turn: ABROAD }], ['flag', { at: [-13, 15.8, -5], turn: ABROAD, size: [1.4, 1.3, 1] }], ['flag', { at: [13.8, 15.8, -5], turn: ABROAD, size: [1.4, 1.3, 1] }],
      ['flag', { at: [33, 4.6, 0], turn: ABROAD, size: [0.7, 0.7, 1] }], ['cistern', { at: [11, 1.2, 0.6] }], ['gable', { at: [-10.8, 1.2, 0], size: 0.75, turn: -10 }]],
    bars: [[0, 42, -3, 0.96, [[4.9, 5.5, 1.5], [-4.9, 5.5, 1.5], [-4.9, 5.5, -7.5], [3, 5.5, -7.8]]],
      [-27.5, 20, 0, 0.75, [[-29.5, 1.15, 1.5], [-29.5, 1.15, -1.5], [-24, 1.15, 0]]],
      [27.5, 24, 0, 0.75, [[29.5, 1.15, 1.5], [29.5, 1.15, -1.5], [24, 1.15, 0]]],
      [-13, 32, 8.6, 0.84, [[-14, 1.15, 6], [-10, 1.15, 9], [-12, 1.15, 5]]],
      [13, 37, 8.6, 0.81, [[14, 1.15, 6], [10, 1.15, 9], [12, 1.15, 5]]],
      [-13.3, 25, -16.3, 0.69, [[-11.4, 1.15, -15.8], [-13.4, 1.15, -14.4], [-14.5, 1.15, -18.2]]],
      [13.3, 30, -16.3, 0.72, [[11.4, 1.15, -15.8], [13.4, 1.15, -14.4], [14.5, 1.15, -18.2]]]].flatMap(([x, y, z, k, feet]) => LINES(x, y, z, k, feet, 0.07)).concat([[[33, 1.1, 0], [33, 5.4, 0], 0.07]]),
    paint: { oxblood: 0x35719c, cream: 0xe6e6dc, copper: 0x6f93a4, steel: 0x7a7470, brass: 0xc9b88c, cloth2: 0xf4f2ea },
    bag: { dyed: 'crown', col: [0xf2faff, 0x3a94e0] }, windows: 0xffe2a0, halo: 0xe8f0ff,
    lamps: { col: 0xfff0d0, two: 0x9ad8ff, beat: [3, 0.35, 2] },
    beacon: { at: [0, 27.2, -3], col: 0xe8f6ff, rate: 1.4 },
    smoke: [[-20, 10, -12], [-24, 26, -10]].map(at => ({ at, n: 9, col: 0xfff3e2, rate: 0.2, size: 28, solid: 0.35, drift: [58, 3, 6] })),
    moor: { back: 64, down: 8 },
    sign: { owner: 'VANEPORT HIGH STATION', line: 'HOLD ON TO YOUR HAT', back: '#123a5c', trim: '#cfe6f2', name: '#ffffff', low: '#9ad8ff' }
  },

  // Deep and dark: built downward. There is next to nothing on its deck. The
  // town hangs under it, floor below floor, between black balloons, in green light,
  // down to a long thin spike. It is the only one of them that has a spike.
  'Low Hollow': {
    parts: [...TOWN, ['hull', { at: [0, -5.6, 0], size: [0.86, 1, 0.86] }], ['deck ribs', { at: [0, -5.4, 0], size: [0.88, 1, 0.88] }], ['hull', { at: [0, -12.1, 0], size: [0.66, 0.9, 0.66] }], ['deck', { at: [0, -11.9, 0], size: [0.68, 1, 0.68] }],
      ['taper', { at: [0, -17.8, 0], size: [0.62, 1.35, 0.62] }], ...PAIR(s => ['cistern', { at: [s * 10.6, 1.2, 4.4] }]),
      ...PAIR(s => BALLOON(s * 23.6, 9.5, 4.5, 1.68)), BALLOON(0, 10.5, -19.6, 1.35),
      ...PAIR(s => ['turret', { at: [s * 14, 0.2, -5], size: [1.2, 0.8, 1.2] }]), ...PAIR(s => ['turret', { at: [s * 11.6, -6.4, -4], size: [1.1, 1.15, 1.1] }]),
      ...PAIR(s => ['jetty', { at: [s * 12, -5.4, 5], turn: s * 62 }]), ...PAIR(s => ['jetty', { at: [s * 15.8, 1.2, 4.5], turn: s * EAST }]), ['jetty', { at: [0, 1.2, -12.3], turn: 180 }],
      ['gable', { at: [-9.6, 1.2, -5], turn: 20, size: 0.7 }], ['goods', { at: [10, 1.2, -5] }]],
    bars: [...PAIR(s => LINES(s * 23.6, 9.5, 4.5, 1.68, [[s * 20.4, 1.15, 5.8], [s * 20.4, 1.15, 3.2], [s * 24.9, 1.15, 5.8], [s * 24.9, 1.15, 3.2]], 0.12)).flat(), ...LINES(0, 10.5, -19.6, 1.35, [[-1.3, 1.15, -17], [1.3, 1.15, -17], [-1.3, 1.15, -21.6], [1.3, 1.15, -21.6]], 0.12)],
    paint: { oxblood: 0x3a4644, cream: 0x55615c, copper: 0x355650, steel: 0x4b4640, brass: 0x7f8560, wood: 0x4f4338, cloth: 0x4a5058 },
    bag: { dyed: 'strips', col: [0x3a4048, 0x23292f] }, goods: 0x3f4f4c, windows: 0x63ffb0, halo: 0x58ff9c,
    lamps: { col: 0x4dffa6, beat: [0.8, 0.5, 0.5], size: 1.1 },
    beacon: { at: [0, -35.7, 0], col: 0x4dffa6, rate: 0.35, lamp: 0xa8ffd0, size: 2 },
    moor: { back: 62, down: -1 },
    sign: { owner: 'LOW HOLLOW', line: 'KEEP A LAMP LIT', back: '#0c1a18', trim: '#4f7f6c', name: '#7dffbe', low: '#4fae86' }
  },

  // Miners: one enormous patched balloon held by the heads of two leaning towers, a
  // smaller to either side, cranes, crates, and hoppers letting go red dust down long
  // soft chutes. Down the middle is an open mine frame with a chain of buckets in it.
  'Ochre Reach': {
    parts: [...TOWN, ['headframe', { at: [0, FOOT, 2.6] }], ['buckets', { at: [0.85, FOOT, 2.6] }], ['buckets', { at: [-0.85, FOOT, 2.6], turn: 180, rate: -1 }],
      ...PAIR(s => ['hopper', { at: [s * 8.7, FOOT, 0], size: 1.05 }]), ['hopper', { at: [0, FOOT, -5.2] }], ...PAIR(s => ['chute', { at: [s * 8.7, -13.2, 0], rate: s }]),
      BALLOON(0, 15.9, 0, 2.25), ...PAIR(s => BALLOON(s * 25, 20, 0, 1.2, { push: [s * 2.1, 0] })),
      ...PAIR(s => ['tower', { at: [s * 9, 1.2, -1.6], lean: s * -20, size: [1.15, 1, 1.15] }]),
      ['shed', { at: [-10.4, 1.2, 3.8], turn: 90, size: 0.95 }], ['shed', { at: [10.4, 1.2, 3.8], turn: 90, size: 0.95 }], ['shed', { at: [0, 1.2, -2.6], size: 1.0 }],
      ['goods', { at: [-10.8, 1.2, 8.8], size: 0.55, turn: -45 }], ['goods', { at: [10.8, 1.2, 8.8], size: 0.55, turn: 45 }], ['goods', { at: [18.6, 1.3, 0.1], size: [0.7, 0.8, 0.7] }], ['goods', { at: [-18.6, 1.3, 0.1], size: [0.7, 0.8, 0.7] }],
      ...PAIR(s => ['pier', { at: [s * 15.8, 1.2, 0], turn: s * EAST }]), ['crane', { at: [29.4, 1.2, 0], turn: 90 }], ['crane', { at: [-29.4, 1.2, 0], turn: -90 }], ['hook', { at: [0, 1.2, -10.5], turn: 200, size: 1.2 }],
      ['mast', { at: [12.6, 1.2, -6.6], size: [1.1, 1.5, 1.1] }], ['cistern', { at: [-12.4, 1.2, -5.6], size: 0.95 }]],
    bars: [...LINES(0, 15.9, 0, 2.25, [[-12.8, 15.7, -1.6], [12.8, 15.7, -1.6], [-13.2, 1.15, 7.6], [13.2, 1.15, 7.6], [-9, 1.15, -11.5], [9, 1.15, -11.5]], 0.12),
      ...PAIR(s => LINES(s * 25, 20, 0, 1.2, [[s * 23.4, 1.15, 1.5], [s * 23.4, 1.15, -1.5], [s * 27.6, 1.15, 1.5], [s * 27.6, 1.15, -1.5]], 0.09, [s * 2.1, 0])).flat()],
    paint: { oxblood: 0x8c2f18, cream: 0xc78442, copper: 0x9a4a26, steel: 0x80543a, brass: 0xb87838, wood: 0x8a5230 },
    bag: { dyed: 'patches', col: [0xdb9a54, 0xa8431f] }, goods: 0xb4461e, windows: 0xffa63c, halo: 0xff6a34,
    lamps: { col: 0xff9838, beat: [1.6, 0.4, 3] },
    beacon: { at: [12.6, 17.7, -6.6], col: 0xffa850, rate: 0.8 },
    smoke: [[8.7, -20.4, 0], [-8.7, -20.4, 0], [0, -13, -5.2]].map(at => ({ at, n: 18, col: 0xb0540e, rate: 0.15, size: 26, solid: 0.9, drift: [5, -21, -2] })),
    moor: { back: 84, down: 7.5 },
    sign: { owner: 'OCHRE REACH MINERS', line: 'WIPE YOUR BOOTS', back: '#3a150b', trim: '#e39a42', name: '#ffd9a0', low: '#ff9a5c' }
  },

  // Rich, broad and polished: three floors of windows stepping up to brass
  // domes, inside a crown of girders on four towers, with five striped balloons in a
  // bunch over it. Under it is one more dome, the other way up, and all its lamps.
  'Brass Pillar': {
    parts: [...TOWN, ['bowl', { at: [0, FOOT, 0] }], ['chandelier', { at: [0, -14.6, 0], size: 1.4 }], ['drum', { at: [0, 0.95, 0] }],
      ...[[-19.1, 22, 12.4, 1.2], [19.1, 22, 12.4, 1.2], [-14.7, 22, -15.1, 1.17], [14.7, 22, -15.1, 1.17], [0, 25.8, 1, 1.5]].map(([x, y, z, k]) => BALLOON(x, y, z, k, { over: 'swags' })),
      ...PAIR(s => ['tower', { at: [s * 14, 1.2, 2], size: [1, 1.12, 1] }]), ...PAIR(s => ['tower', { at: [s * 9, 1.2, -9.6], size: [1, 1.12, 1] }]),
      ['beam', { at: [-11.6, 17.4, -3.8], turn: 67, size: [1, 0.9, 0.9] }], ['beam', { at: [11.6, 17.4, -3.8], turn: -67, size: [1, 0.9, 0.9] }], ['beam', { at: [0, 17.4, -9.6], size: [1.5, 0.9, 0.9] }],
      ['block', { at: [0, 1.2, -1], size: [1.1, 1, 0.98] }], ['block', { at: [0, 5.6, -1.6], size: [0.86, 1, 0.82] }], ['dome', { at: [0, 10, -1.8] }], ...PAIR(s => ['dome', { at: [s * 6, 10, -1.8], size: 0.5 }]), ...PAIR(s => ['dome', { at: [s * 13.4, 1.2, -2.6], size: 0.5 }]),
      ...PAIR(s => ['pier', { at: [s * 12.2, 1.2, 8.4], turn: s * 60, size: [1.1, 1, 1.12] }]), ...PAIR(s => ['pier', { at: [s * 12.6, 1.2, -9], turn: s * 161, size: [1.1, 1, 1.05] }]), ['jetty', { at: [0, 1.2, -12.3], turn: 180 }],
      ...PAIR(s => ['turret', { at: [s * 15.6, 0.2, 1], paint: { steel: 0xb08a44 } }]), ...PAIR(s => ['turret', { at: [s * 14.75, 0.2, -4.6], paint: { steel: 0xb08a44 } }]),
      ['flag', { at: [-13.9, 21, 2], turn: ABROAD, size: [0.8, 0.9, 1] }]],
    bars: [[[-14, 17.6, 2], [-14, 22, 2], 0.09], ...[[-19.1, 22, 12.4, 1.2, [[-18.1, 1.15, 10.2], [-16.7, 1.15, 12.6], [-21.7, 1.15, 12.3], [-20.3, 1.15, 14.7]]],
      [19.1, 22, 12.4, 1.2, [[18.1, 1.15, 10.2], [16.7, 1.15, 12.6], [21.7, 1.15, 12.3], [20.3, 1.15, 14.7]]],
      [-14.7, 22, -15.1, 1.17, [[-15.4, 1.15, -12.8], [-12.8, 1.15, -13.8], [-16.7, 1.15, -16.6], [-14.1, 1.15, -17.5]]],
      [14.7, 22, -15.1, 1.17, [[15.4, 1.15, -12.8], [12.8, 1.15, -13.8], [16.7, 1.15, -16.6], [14.1, 1.15, -17.5]]],
      [0, 25.8, 1, 1.5, [[-13, 17.8, 1.4], [13, 17.8, 1.4], [-8.2, 17.8, -8.8], [8.2, 17.8, -8.8]]]].flatMap(([x, y, z, k, feet]) => LINES(x, y, z, k, feet, 0.1))],
    paint: { oxblood: 0x2a4178, cream: 0xefe0b4, copper: 0xc89a3c, steel: 0x92764c, brass: 0xf0bc4a, wood: 0x7a4a28, cloth2: 0xf2c04a }, barCol: 0xb48c44,
    bag: { dyed: 'stripes', col: [0xf4e8c4, 0x3560c4, 0xf0b838] }, windows: 0xffdc8c, halo: 0xffd458,
    lamps: { col: 0xffe6a8, beat: [1.4, 0.2, 1] },
    beacon: { at: [0, 18.8, -1.8], col: 0xffe9a8, rate: 0.7, lamp: 0xfff2c8 },
    moor: { back: 67, down: 8 },
    sign: { owner: 'THE BRASS PILLAR COMPANY', line: 'WELCOME ABOARD', back: '#14254c', trim: '#f2c04a', name: '#ffe9a8', low: '#f2c04a' }
  },

  // The far edge, and it has been in a storm: what is left of a town leaning
  // all to one side, three hazard striped balloons to hold it level, crooked houses,
  // and a crane as big as the dock reaching out over one end like a hook. What it
  // stands on is an old airship, slung under it with the plates gone off her bow.
  'Stormhook': {
    parts: [...TOWN, ['boat', { at: [1, -5.9, 0], lean: 2.5, paint: { oxblood: 0x7a4a2c } }], ['anchor', { at: [-15, -6.6, 6.2] }], ['anchor', { at: [16.8, -5.25, -6.2], size: 0.8, turn: 50 }], ['anchor', { at: [-20.5, -8, -3], size: 0.65, turn: 20 }], ['stubs', { at: [-3, -13.4, 0] }],
      BALLOON(0, 16.2, 1.5, 1.95, { push: [0, 0.2] }), BALLOON(-19, 21, -15, 1.17, { push: [-0.6, -0.5] }), BALLOON(23, 22, 0, 0.99, { push: [0.7, -0.1] }),
      ['tower', { at: [-0.7, 1.2, 6.6], size: [0.9, 0.86, 0.9], lean: -3 }], ['tower', { at: [-0.7, 1.2, -4.4], size: [0.9, 0.86, 0.9], lean: -3 }], ['beam', { at: [0.1, 13.6, 1.1], turn: 90, size: [1.05, 0.9, 0.9] }],
      ['gable', { at: [11.4, 1.0, -1], size: 0.95, lean: -5 }], ['gable', { at: [6.2, 1.05, -7.6], size: 1.1, lean: 4, turn: 8 }], ['gable', { at: [11.8, 1.2, 5.6], size: 0.85, turn: 40, lean: 3 }], ['shed', { at: [-6, 1.2, -9.4], size: 0.8, turn: 90 }],
      ['hook', { at: [-11, 1.2, -1.5], size: 3, turn: -76 }], ['mast', { at: [6.2, 8.1, -7.8], size: [1, 1.2, 1], lean: 9 }],
      ['pier', { at: [15.8, 1.2, 0], turn: EAST, lean: 0 }], ['jetty', { at: [-15.8, 1.2, 2.75], turn: WEST }], ['jetty', { at: [-12.3, 1.2, -9], turn: 228 }],
      ['turret', { at: [14, 0.2, 5], size: 0.68 }], ['turret', { at: [-14, 0.2, -5], size: 0.68 }], ['cistern', { at: [-10.6, 1.2, 6.4], size: 0.95, lean: 3 }]],
    bars: [...LINES(0, 16.2, 1.5, 1.95, [[0, 14.05, 6.6], [0, 14.05, -4.4], [10.4, 1.15, -5], [-5.4, 1.15, 7]], 0.12, [0, 0.2]),
      ...LINES(-19, 21, -15, 1.17, [[-15.8, 1.15, -13.7], [-17.4, 1.15, -12], [-18.5, 1.15, -16.1], [-20, 1.15, -14.3]], 0.09, [-0.6, -0.5]),
      ...LINES(23, 22, 0, 0.99, [[21, 1.15, 1.3], [21, 1.15, -1.3], [25, 1.15, 1.3], [25, 1.15, -1.3]], 0.08, [0.7, -0.1]),
      ...[[-19, -6.77, 4.37], [-15, -6.6, 6.13], [14.2, -5.32, 6.91], [19.4, -5.1, 5.2]].flatMap(([x, y, z]) => PAIR(s => [[x, y, s * z], [Math.sign(x) * 12.1, -4, s * 3.2], 0.12]))],
    paint: { oxblood: 0xc8742c, cream: 0x8a8678, copper: 0x4a5250, steel: 0x5f554c, brass: 0x8d8468, wood: 0x5c5148 },
    bag: { dyed: 'hazard', col: [0xb9ae98, 0x2b2927, 0xdca02a] }, windows: 0xff8a3c, halo: 0xff4a30,
    lamps: { col: 0xff5a30, two: 0xffc040, beat: [5, 0.8, Math.PI], size: 1.2 },
    beacon: { at: [4.1, 21.1, -7.8], col: 0xff5a3c, rate: 2.6, lamp: 0xff8a6a, size: 1.6 },
    smoke: [[-7, -17, 1.4], [12, -8, -1]].map(at => ({ at, n: 22, col: 0x3d2c1e, rate: 0.16, size: 30, solid: 0.8, drift: [38, 6, -6] })),
    moor: { back: 70, down: 7.5 },
    sign: { owner: 'STORMHOOK, THE FAR EDGE', line: 'TIE UP WELL', back: '#1c1d20', trim: '#ecb01c', name: '#ffd25a', low: '#ff7a50' }
  }
};

/**
 * SUN SHAFTS AND BLOOM, added to the finished picture. See scene/post.js.
 *
 * Desktop tier only. Everything is worked out from a copy of the frame shrunk
 * by `scale`. `threshold` is how bright a part of the picture has to be, 0 to
 * 1 as it reaches the screen, before it glows at all, and `knee` how gently
 * it comes in above that. The sky here is bright nearly everywhere, so the
 * threshold is set right up against white: only the sun, its glare, and the
 * very tops of the lit cloud get over it.
 *
 * `bloom` and `bloomWide` are how much of the tight and the broad glow is
 * added. `shafts` is how strong the beams are, in `shaftTint`. A beam is
 * smeared `shaftReach` of the way from each pixel back to the sun, over
 * `shaftSamples` steps, each counting `shaftDecay` as much as the one before.
 * Only bright within `shaftRadius` screen heights of the sun throws beams.
 *
 * `shaftFacing` is how far round toward the sun she has to be looking for
 * them to begin and to be at full strength, as the cosine of the angle, and
 * `shaftEdge` how far off the glass the sun can be before they have faded
 * out, in half screens from the middle.
 */
export const POST = {
  scale: 4,
  threshold: 0.9,
  knee: 0.1,
  bloom: 0.22,
  bloomWide: 0.3,
  shafts: 1.5,
  shaftTint: 0xffe2b0,
  shaftReach: 0.92,
  shaftSamples: 36,
  shaftDecay: 0.955,
  shaftRadius: 0.75,
  shaftFacing: [0.05, 0.45],
  shaftEdge: [1.05, 1.9]
};

/**
 * The reticle. It is drawn on the place in the world the tools point at
 * (scene/reticle.js), so there is nothing here about where on the screen it
 * goes: that is worked out, not chosen.
 */
export const RETICLE = {
  /**
   * How far past the edge of the glass the sight point may fall before the
   * cross is put away. 1 is the edge itself. A shade
   * over, so it does not snap back while half of it is still on screen.
   */
  margin: 1.05
};

/**
 * THE MARKS ON HOSTILES, and the arrows to the ones off the glass.
 *
 * A mark is four corner brackets round a drifter, drawn through fog and
 * cloud, so a pilot knows something is coming from the moment it exists and
 * not from the moment the murk lets go of it. See scene/threats.js.
 *
 * `sizePerUnit` scales a mark with its distance so it covers the same piece
 * of glass at any range, between `sizeMin` and `sizeMax` units across. It is
 * at `opacityFar` beyond `farRange`, where the fog has the thing itself, and
 * eases down to `opacityNear` by `nearRange`, where the drifter can be seen
 * and the mark should get out of its way. A hostile winding up a shot is
 * marked in the aiming colour, larger, and pulsing.
 *
 * `edgeX` and `edgeY` are how far across the screen, from the middle, a
 * hostile can be before it counts as off the glass and gets an arrow.
 *
 * The colours are none of them cream or amber, because the sky is.
 */
export const THREATS = {
  /** how thick a mark's lines are drawn, out of 256 across. Fine, like the reticle. */
  lineWidth: 7,
  max: 12,
  arrows: 4,
  sizePerUnit: 0.06,
  sizeMin: 4.6,
  sizeMax: 14,
  bargeScale: 2.6,
  aimScale: 1.3,
  nearRange: 30,
  farRange: 110,
  opacityNear: 0.4,
  opacityFar: 0.95,
  opacityAim: 0.85,
  pulseRate: 14,
  edgeX: 0.9,
  edgeY: 0.84,
  /**
   * ORE IS MARKED TOO, more quietly: a small diamond in the ore's own colour
   * on every chunk, through fog and cloud, so the few there are can be found
   * and told apart from a long way off. It fades as she closes, where the
   * stone can be seen for itself. And when there is not one chunk anywhere on
   * the glass, a single small arrow on the edge of it points at the nearest.
   */
  ore: {
    max: 12,
    sizePerUnit: 0.045,
    sizeMin: 3.4,
    sizeMax: 8.5,
    nearRange: 18,
    farRange: 90,
    opacityNear: 0.4,
    opacityFar: 0.95
  },
  colours: {
    stinger: 0xff2e63,
    grabber: 0xa6f04a,
    barge: 0xff4fa8,
    aiming: 0xff3df2
  }
};

export const SKY = {
  fogColour: 0xb9793a,
  /**
   * How far she can see a rock, a drifter or the dock. A GAMEPLAY number: the
   * spawn distances and warning ranges are tuned against it, and nothing the
   * weather does is allowed to change it.
   */
  fogDensity: 0.0085,
  domeRadius: 600,
  /**
   * THE HIGH CEILING, painted on the dome: streaks of very high cloud running
   * east and west, as the belts do, on a flat roof `height` units over her.
   *
   * Flat is the point. Belts painted round the dome at so many degrees up are
   * circles, and look like arches; streaks on a flat roof are straight lines
   * running away to meet at the horizon, and say how big the place is. They
   * are also a compass. `along` and `across` are how many turns of the noise
   * table there are for each height travelled that way, `wave` how much the
   * streaks wander, and `soft` stops them crowding to a scribble low down.
   * The colours are overhead, low down, the streaks, and the depths below.
   */
  ceiling: {
    height: 9000, along: 0.035, across: 0.21, wave: 0.3, soft: 0.16, amount: 0.7,
    high: 0xecd2a0, low: 0xc98f4c, streak: 0x9c541f, deep: 0x4f2211
  },

  /**
   * THE SEED. Every cloud in the sky is rolled from this and from where it
   * is, so the same piece of atmosphere holds the same weather every time,
   * on every machine. Change it and it is a different planet.
   */
  seed: 20261116,

  /** how fast the prevailing wind carries the weather, units per second */
  windSpeed: 9,
  /** and which way, over the ground. Normalised where it is used. */
  windHeading: { x: 0.82, z: 0.57 },

  /**
   * What the machine can afford.
   *
   * `full` is a desktop. `lite` is anything driven by a finger, where every
   * soft puff is fill rate the GPU does not have. `range` is how far around
   * her the near cloud is dressed, `puffs` and `giantPuffs` are the most that
   * may be drawn, `puffScale` thins each formation, and `motes` is the specks
   * at the lens. `farRange` is how far out the great banks lie on the floor.
   * `sharp` is how well the deck pattern is read at a slant, `riverStrands`
   * how many streaks wide a river of fast air is. Chosen once at boot in scene/setup.js; `?sky=lite` or
   * `?sky=full` in the address overrides it.
   */
  tiers: {
    full: {
      range: 1450, puffs: 14000, puffScale: 1, farRange: 7500, farPuffs: 8600, farScale: 1,
      giantPuffs: 6600, giantScale: 1, motes: 1600, sharp: 8, riverStrands: 18
    },
    lite: {
      range: 900, puffs: 4600, puffScale: 0.6, farRange: 5000, farPuffs: 2100, farScale: 0.5,
      giantPuffs: 3300, giantScale: 0.5, motes: 600, sharp: 2, riverStrands: 7
    }
  },

  /**
   * THE AIR: light on the dome, and the direction the fog has.
   *
   * `glow` is a tight glare round the sun and `wide` a soft lift over that
   * whole quarter of the sky, each as a power (how tight) and a gain (how
   * bright). The horizon band is haze laid along the eye line, in the fog's
   * own colour, for the decks to dissolve into.
   */
  air: {
    glowPower: 22, glowGain: 0.55,
    widePower: 3, wideGain: 0.16,
    horizonSharpness: 3.2, horizonAmount: 0.88,
    /**
     * The pale line of light along the horizon itself, narrow, that the end
     * of the floor and the feet of the storm heads sink into. `lineLength` is
     * how far off a thing is before it takes the colour, `lineSun` how much
     * brighter it is toward the sun, and `lineLean` how far it leans toward
     * the fog where she is.
     */
    lineColour: 0xf0cfa0, lineLean: 0.3, lineSharpness: 14, lineAmount: 0.8,
    lineLength: 4500, lineSun: 0.12
  },
  /**
   * The fog's colour as a function of which way she is looking: brighter by
   * `sunGain` dead toward the sun (falling off as `sunPower`), lighter by `up`
   * straight overhead and darker by `down` straight below. This is the whole
   * of what the weather does to three's fog. Density is left alone.
   */
  haze: { sunPower: 5, sunGain: 0.42, up: 0.1, down: 0.42 },

  /**
   * THE AIR BY HEIGHT, deepest first. Heights are planet heights, and what is
   * between two of them is blended.
   *
   * `fog` is the colour of the haze and `tint` what every cloud and the dome
   * are multiplied by. Deeper is darker and redder, higher is paler. `cover`
   * is the density above which a deck there has cloud: the density runs from
   * about 0.3 to 0.6 with its middle near 0.44, so 0.42 covers a little over
   * half, a floor with holes in it. Lower is more shut, higher more broken.
   *
   * The stations stand between -300 and 600. The first and last rows are
   * beyond any of them, for the deep and the thin bright air above.
   */
  levels: [
    { y: -1200, fog: 0x4a1f10, tint: 0x8a4a34, cover: 0.36 },
    { y: -330, fog: 0x8f4e24, tint: 0xcf9c84, cover: 0.40 },
    { y: 0, fog: 0xb9793a, tint: 0xffffff, cover: 0.43 },
    { y: 620, fog: 0xcfa069, tint: 0xfffdf8, cover: 0.44 },
    { y: 1500, fog: 0xe6d3b0, tint: 0xffffff, cover: 0.52 }
  ],

  /**
   * THE BELTS. A gas giant's air lies in bands that run east and west right
   * round it, so going north or south slowly changes the light. `width` is
   * one pale belt and one rusty one together. The colours are [rusty, pale],
   * leaned toward by `amount` at the heart of each, and `wander` is how far a
   * belt's edge strays north and south in `wanderLength` or so of going east.
   */
  belts: {
    width: 7000, amount: 0.3, wander: 500, wanderLength: 1300,
    fog: [0x9a4a24, 0xd8b684], tint: [0xffd9c2, 0xfffaf0]
  },

  /**
   * The colours every cloud is shaded from: lit top, shaded side and
   * underside, and what lies far below. They are kept well apart. When the
   * shade was nearly as pale as the light, a bank, the floor behind it and
   * the haze behind that were all one cream and there was no depth in any of
   * it. `litGain` pushes the lit colour past white before tone mapping,
   * which is what makes a sunlit cloud top glare the way one does and stops
   * the whole sky settling into one shade of amber.
   */
  cloud: { lit: 0xfff1d8, shade: 0xc98a58, under: 0x86492a, deep: 0x5a2212, litGain: 1.35 },

  /**
   * THE CLOUD DECKS.
   *
   * Weather in a gas giant is layered. It settles into decks at particular
   * heights, each running away flat to the horizon, and a pilot reads their
   * altitude off which decks are above them and which below.
   *
   * Decks are stacked every `cloudLayerGap` units for ever. `deckOffset`
   * slides the stack so that every whole step of the gap, where the stations
   * are (PLACES), is clear air between two of them: a level run never touches
   * a deck, and going to a station on another level always crosses one.
   *
   * Not half way between. The run is flown LOW over a floor of cloud, with
   * the next deck well overhead. A floor eighty units under the keel goes
   * past fast enough to be a ground speed and its horizon sits just under the
   * eye line, in view over the console. At a hundred and fifty it was too far
   * down to see from the cabin at all. It also puts the towers that stand on
   * that floor up through her height, so she flies among them.
   */
  cloudLayerGap: 300,
  deckOffset: -80,
  deck: {
    /**
     * How far out each sheet reaches, and how finely it is cut. At this
     * reach the edge of a floor eighty units down is a tenth of a degree
     * under the eye line, about where a real one's horizon would be.
     */
    radius: 40000,
    rings: 14,
    spokes: 32,
    /**
     * The pattern. `scale` is turns of the noise table per unit, so one over
     * it is the size of the broadest shapes. `second` reads the same table
     * again, turned and that much coarser, which is what stops the pattern
     * visibly repeating. `detail` is how many times finer the lumps are.
     * `varyScale` and `vary` lay a much larger pattern over the top, so some
     * regions are banked up and others thinner.
     */
    scale: 1 / 2600,
    second: 0.37,
    detail: 5,
    varyScale: 0.23,
    vary: 0.12,
    /**
     * How soft the edge of the cloud is. The density at which there IS cloud
     * goes by height: see `levels`.
     */
    soft: 0.1,
    /** how far toward the sun the relief is sampled, and how strongly it shades */
    lightStep: 34,
    relief: 7,
    /**
     * The close layer, worked into the pattern only near her: turns of the
     * table a unit, how strongly it bites, and where it starts to go and is
     * gone. Its lumps are a dozen units across.
     */
    fineScale: 1 / 170,
    fine: 0.6,
    fineFrom: 220,
    fineTo: 650,
    /** where the holes in a floor start to close with distance, and are shut */
    closeFrom: 1200,
    closeTo: 6500,
    /** where a roof starts to dissolve into the light, and is gone */
    roofFrom: 600,
    roofTo: 2000,
    hazeLength: 5200,
    /** how many gaps off an outer deck can be and still show in full */
    outerFull: 1.25,
    /** within this height of a deck the sheet near her thins away */
    nearFade: 46,
    /** how deep a deck is to fly through, for the veil */
    thickness: 34,
    opacity: 0.9,
    /** how much of full sunlight the brightest of a floor gets: less than a bank */
    brightest: 0.8,
    /** how far under her a deck starts to sink into the dark, and has */
    sinkFrom: 180,
    sinkTo: 620
  },

  /**
   * CLEAR AIR AT EVERY STATION, as a radius round it.
   *
   * The weather drifts, so without this a tower will sooner or later sit on
   * one. Cloud thins to nothing inside the radius, which has to cover the
   * whole reveal: the halo peaks at 210 units and the approach begins at
   * DOCK.approachDistance, 340.
   *
   * It opens as she comes: not at all beyond `gone`, all of it by `whole`.
   * `gone` has to be nearer than she can ever be to a THIRD station, because
   * only two are kept clear at once. See `clearTheDocks` in sky/field.js.
   */
  keepClear: { dock: 460, whole: 750, gone: 1250 },

  /** side of a cell of sky, units. One cell holds at most one formation per deck. */
  cell: 260,

  /**
   * What stands in a cell.
   *
   * A cell is dressed where the deck itself is thick: a `bankAbove` margin
   * over the deck's own cover threshold gives a low bank, a `towerAbove`
   * margin gives a tower `towerChance` of the time: few enough that there is
   * open sky between them, or she is in a fog bank and not on a planet. Where the deck is clear, a
   * cell has `strayChance` of a thin wisp adrift between the decks,
   * which are the clouds she actually passes close to.
   *
   * Every pair is a [least, most].
   */
  formation: {
    bankAbove: 0.03,
    towerAbove: 0.09,
    towerChance: 0.32,
    strayChance: 0.15,
    bankPuffs: [14, 25],
    bankRadius: [70, 150],
    bankHeight: [14, 30],
    /**
     * How far a bank is let down into the deck, as a share of each puff. She
     * flies eighty units over a floor and must be able to see out over it:
     * the horizon is the best thing in this sky.
     */
    bankSunk: 0.3,
    towerPuffs: [24, 40],
    towerHeight: [140, 280],
    towerRadius: [80, 150],
    puffSize: [58, 118],
    straySize: [30, 52],
    /** half the length a stray is drawn out to, along the wind */
    strayLength: [45, 95]
  },

  puff: {
    /**
     * NOTHING SHE MUST REACT TO MAY BE HIDDEN BY CLOUD. Inside this range
     * every puff thins to `clearAlpha`, a wash she can see a rock through.
     * It has to stay beyond the rock warning range (FOES, 80) and the range
     * a stinger fires from. The veil shell sits at this radius too.
     */
    clearRange: 100,
    clearAlpha: 0.22,
    /** how ragged the edge of a puff is torn */
    erode: 0.55,
    /** how much the lobes of a puff roughen the light on the heap it is part of */
    relief: 0.5,
    /** the bright rim on cloud standing between her and the sun */
    rim: 0.9,
    hazeLength: 3600,
    opacity: 0.92
  },

  /**
   * THE GREAT BANKS: long heaps of cloud lying on the floor from where the
   * near cloud thins out to where the haze takes over. They give the distance
   * a surface. A deck alone is flat, and seen edge on that is only a line.
   *
   * A bank lies where the deck is thicker than its threshold by `above`.
   * Most are low; a few are tall. `riseFrom` and `riseTo` are how far under a
   * deck she is when the banks lying on top of it start to show and are all
   * there. Every pair is a [least, most].
   */
  far: {
    cell: 620,
    above: 0.01,
    puffs: [7, 12],
    puffSize: [200, 380],
    length: [260, 620],
    height: [10, 240],
    hazeLength: 5200,
    opacity: 0.9,
    riseFrom: 110,
    riseTo: 20
  },

  /**
   * THE STORM HEADS.
   *
   * Towers kilometres tall and kilometres wide, on a coarse grid, a long way
   * off. They stand still on the planet while the rest of the weather goes
   * by, so they are what a pilot takes a bearing on: nothing else in the sky
   * is both far enough away to hold still and particular enough to recognise.
   *
   * None stands within `standOff` of a station. That is what keeps them
   * ENORMOUS: seen from six kilometres or more, two kilometres of cloud is a
   * hand's breadth of the sky and hardly moves as she flies. The flash is
   * lightning inside them, a slow glow and never a strobe, and it is switched
   * off under reduced motion.
   */
  giant: {
    cell: 5200,
    chance: 0.55,
    standOff: 5500,
    base: -500,
    height: [1900, 3000],
    radius: [700, 1250],
    /**
     * `greatChance` of them are a colossus, `great` times the height. `anvil`
     * is how far the flat top spreads, in widths of the trunk.
     */
    /** how many turrets its trunk is made of */
    turrets: 6,
    greatChance: 0.3,
    great: 1.9,
    anvil: 1.5,
    /** how much their lobes roughen the light: more than on cloud near by */
    relief: 0.7,
    /** how far over the eye line, as a slope, the foot is lost in the haze */
    footFade: 0.17,
    /**
     * Enough of them, and big enough, to close up into one solid mass. At
     * half this a storm head was a column of separate smudges with sky
     * showing through, which reads as smoke from a fire, not as weather.
     */
    puffs: [190, 240],
    puffSize: [650, 1150],
    fadeFrom: 11500,
    fadeTo: 15000,
    hazeLength: 14000,
    opacity: 0.95,
    flashColour: 0xfff6e0,
    flashGain: 0.5
  },

  /**
   * MOTES: specks in the air close to the eye, fixed in the world, which she
   * flies through. They are most of what makes speed and turning visible.
   *
   * `box` is the side of the volume kept stocked around her. `shutter` is how
   * long, in seconds, a speck is smeared for: at a stand it is a dot, at full
   * ahead a streak `shutter` times her speed long. `near` keeps them out of
   * the cabin. `windShare` is how much of the wind they ride on.
   * `reducedShare` is how bright they stay under reduced motion, where they
   * are also never smeared, and `veilBoost` thickens them inside cloud.
   */
  motes: {
    box: 70,
    size: 0.12,
    shutter: 0.065,
    near: 2,
    opacity: 0.55,
    colour: 0xfff3df,
    windShare: 0.35,
    reducedShare: 0.5,
    veilBoost: 1.6
  },

  /**
   * Being inside cloud. `rate` is how fast it closes in and lifts, per
   * second. `opacity` is how far the shell at `puff.clearRange` washes out
   * what is beyond it, and `fogTint` how far the fog's COLOUR leans toward
   * `colour`. The fog's density does not move.
   */
  veil: { rate: 2.2, opacity: 0.8, fogTint: 0.55, colour: 0xf0d2a6, billow: 210, uneven: 0.6, dark: 0.85 },

  /**
   * MENACE, 0 to 1, for drifter country: `setWeather` in scene/sky.js. All of
   * these are at 1. `tint` is what every cloud and the dome are multiplied
   * by, `fog` the colour the murk leans to and by how much, `sunLost` how
   * much of the sun goes. Lightning far off comes every `boltEvery` seconds
   * [least, most] and lasts `boltLast`, as two slow swells. Rarer than that
   * when menace is less, and not at all under reduced motion.
   */
  menace: {
    tint: 0x92706c, fog: 0x643628, fogShare: 0.5, sunLost: 0.75, rate: 0.7, stormGain: 2,
    boltEvery: [1.2, 4.5], boltLast: 1.1, boltGain: 0.62, contrast: 0.85
  },

  /**
   * WIND, 0 to 1, for fast air. `speed` is how fast the motes go by at 1, on
   * top of her own way. `share` of them are torn out into streaks `stretch`
   * times longer again.
   */
  gust: { speed: 150, share: 0.16, stretch: 3.6, rate: 1.6 },

  /**
   * RIVERS OF FAST AIR, as streaks of vapour. Whole at `seenFrom` units and
   * gone at `seenTo`, and thin within `near` or so of the eye so that riding
   * one hides nothing. `radius` is how far the strands lie from the middle,
   * `width` how wide each is, `pattern` how far along before the streaks
   * repeat, and `speed` how fast they run, which is for show. `maxSteps` is
   * the room there is: one for every `pace` units of every strand.
   */
  rivers: {
    seenFrom: 750, seenTo: 1500, near: 12, radius: 38, width: 2.6, pace: 45, taper: 220,
    pattern: 900, speed: 190, opacity: 0.5, colour: 0xf6fff4, maxSteps: 24000
  },

  /** the sun burning through the cloud deck, a single additive sprite */
  /**
   * Set high and well out to one side on purpose: dead ahead it would sit
   * behind the cockpit's destination projection and wash the words out.
   */
  sunSize: 240,
  sunPos: { x: -320, y: 250, z: -400 },
  sunColour: 0xffd9a0
};

/* ============================================================
   THINGS TO MEET ON THE WAY
   ============================================================ */

/**
 * WHAT ELSE IS OUT THERE. See flight/sights.js for the rules and
 * scene/sights.js for how it looks.
 *
 * Between the docks there are wrecks, ships in trouble, great rocks, other
 * haulers and now and then an ore barge about its own business. Every one of
 * them can be left alone and nothing is lost by it.
 *
 * Where they are is worked out from `seed` and the number of the trip and
 * nothing else, so a thing stays where it is while she flies round it, and is
 * somewhere else next trip. The planet is ruled into squares `cell` units
 * across, and a square has something in it `chance` of the time, or `wild` in
 * drifter country.
 */
export const SIGHTS = {
  seed: 7041,
  cell: 900,
  /** how far beyond the outermost docks the squares go on */
  margin: 900,
  chance: 0.36,
  wild: 0.8,
  /** goes at finding a clear place in a square before it is left empty */
  tries: 8,
  /** how the squares are shared out */
  weights: { wreck: 4, distress: 3, lode: 3 },

  /* ---------- never in the way ---------- */
  /** no nearer a dock than this, or each other, or the straight line between two docks, or the middle of a wind */
  clearOfDock: 560,
  apart: 600,
  offLane: 160,
  offWind: 140,
  /** and how far off the clear height between two decks of cloud one may lie */
  heightSpread: 55,
  /** never lower than this, planet height, which is above where the pressure starts */
  lowest: -360,

  /* ---------- how far off it is seen ---------- */
  /** its smoke, its flares or its glint, and the mark on it */
  seen: 900,
  /** smoke is begun this far off, too faint to see, so that it does not start all at once */
  begin: 1150,
  /** the thing itself is drawn from here in */
  show: 520,
  /** near enough to say what it is */
  known: 330,
  /** The air is thinner in front of these, as it is before a dock: each distance counts as this share of itself. */
  thin: 0.42,
  /** how big their ships are against hers. She flies a small one. */
  hull: 2.2,
  /** how near she can get to a hull before it shoulders her off, beyond her own radius */
  berth: 1.5,

  /** WRECK: a hauler that did not get home. */
  wreck: {
    /** crates adrift round her, and one more in drifter country */
    crates: 4,
    reach: [13, 24],
    /** what is in them. The first is always a finished crate, the rest are one or the other. */
    scrip: [10, 16],
    ore: 3,
    /** a crate comes aboard from this near, or from as far as the beam goes if the beam is on it */
    take: 17,
    grip: 4,
    homeRate: 3.2,
    /** how often one in drifter country is bait, how near she has to come, and what comes out */
    trap: 0.55,
    springs: 105,
    trapSize: 2,
    /** where they were hiding: this far beyond it from her */
    behind: 42,
    /** how she lies: over on her side, and down by the nose, radians */
    list: 0.5,
    nose: 0.2
  },

  /** DISTRESS: a hauler with drifters on it. */
  distress: {
    foes: 2,
    foesWild: 3,
    /** they circle it this wide, at this many turns a second, until she comes this near */
    ring: [15, 24],
    turn: 0.16,
    rouse: 230,
    /** one that gives up the chase is seen off, unless she is further from the ship than this, when it is she who has gone */
    leave: 700,
    pay: 64,
    /** seconds between flares, and how high they burst */
    flareEvery: 5,
    flareUp: 46,
    /** it goes on its way at this pace, and rocks this far from side to side to say thank you */
    pace: 13,
    wave: 0.38,
    waveFor: 6
  },

  /** MOTHER LODE: a hold full in one place. */
  lode: {
    /** the great rock, its size against a chunk's one or two, what is in it and how much longer it takes to cut */
    heart: 8.5,
    heartYield: 8,
    heartTough: 2.6,
    /** slugs before the gun has broken it up for nothing */
    heartHits: 40,
    /** and the chunks round it */
    chunks: 8,
    reach: [15, 25],
    /** they are laid down when she is this near */
    lay: 225,
    /** seconds between glints */
    glintEvery: [0.5, 1.3]
  },

  /** OTHER HAULERS, on the lanes between docks. */
  hauler: {
    /** lanes longer than this are too long for them */
    laneMost: 3000,
    /** how often a lane has a ship on it. One from the dock she is leaving always has. */
    chance: 0.6,
    pace: 15,
    /** how far to one side of the straight line they keep, and how far from a dock they turn about */
    side: 78,
    turnAt: 520,
    /** their lamps are seen from here, and they are marked from here */
    seen: 480,
    lampEvery: 2.6,
    /** near enough to call to her, seconds between one call and the next, and how long it stays up */
    hail: 190,
    hailGap: 12,
    hailFor: 7,
    /** they only talk of things this near */
    lodeWithin: 2200,
    callWithin: 1800,
    windWithin: 700,
    /** the colour each dock paints its ships */
    colours: {
      'Cinder Dock': 0xe0846a, 'Kettle Bay': 0x9fc4d8, 'Vaneport': 0xe8e2d0, 'Low Hollow': 0x8f86c0,
      'Ochre Reach': 0xe2b04a, 'Brass Pillar': 0xd9a05a, 'Stormhook': 0x7fb8a0
    }
  },

  /** AN ORE BARGE on its own road, from FOES.barge.fromRun deliveries. At most one barge a trip. */
  barge: {
    chance: 0.45,
    /** how far to one side of her road it starts, how far along it, and how many seconds its own is clear of docks */
    aside: [260, 620],
    along: [0.3, 0.7],
    clearFor: 300,
    /** within this it is there to be fought */
    meet: 300
  },

  /** SMOKE that is seen from a long way off. A puff every so often, and as many seconds of it already up when it comes in sight. */
  smoke: { every: 0.8, past: 17, wreck: 0x2c2522, barge: 0x3a2a44 },
  flare: 0xff5638,
  thanks: 0xbfffd8,

  /**
   * THE MARKS. A small triangle, a word and how far, and only on what is on the
   * glass and near the middle of it. She finds these by looking.
   */
  mark: {
    /** no mark lower than this in the cabin, as a share of the glass under its middle, nor in
        the bottom corners outside: how high they reach, and how wide the dials are, pixels */
    dash: 0.02, corner: 190, dials: 430,
    /** nor so high in the cabin, this near the middle, that it would be over the plate on the glass */
    plate: 0.02, plateWide: 270,
    most: 2,
    colour: '#f3ecff',
    edge: '#2b1a4a',
    width: 185,
    /** whole within this many degrees of the middle, gone by that */
    full: 20, gone: 34,
    opacity: 0.9,
    inAFight: 0.3,
    ease: 4,
    /** it backs away from in front of the thing itself */
    fadeFrom: 150, fadeTo: 60,
    /** kept clear of the name of the dock she is bound for, pixels */
    roomX: 170, roomY: 110
  }
};

export const FX = {
  /*
   * WHAT EACH THING THAT BURSTS IS MADE OF. See scene/fx.js.
   *
   * A burst is a list of parts, laid down in order, the later over the
   * earlier, so smoke comes first and light last. In each part:
   *
   *   kind    smoke, spark, chip, flash or ring
   *   n       how many of them
   *   from    how far out from the middle they start, at most
   *   speed   how fast they leave, units a second, and `drag` how soon the
   *           air stops them
   *   cone    how wide a spray they make, 0 a jet and 1 half the sky, when
   *           the burst is told which way it goes. Without it, every way.
   *   life    seconds
   *   late    how long after the first of it, seconds
   *   size    across, half of it, at the end, and `start` the share of that
   *           it begins at
   *   fall    how it is pulled down, or up for hot smoke, units a second a second
   *   heat    how hot it starts: 1 is white, and under 0.1 is soot
   *   colour  a colour, or 'colour' or 'stone' for the one the caller gives
   *   vary    how much darker some of them are
   *   lamp    how much light it throws on what is near
   *
   * Two that stand between are [least, most]. Sizes and speeds are for a
   * burst of size 1. None of this has any say in what hits what.
   */
  bursts: {
    /** A drifter, about four units across, blown apart. */
    foeDie: [
      { kind: 'smoke', n: 14, from: 1.2, speed: [2, 7], drag: 2.2, life: [1.5, 2.6], late: [0.05, 0.25], size: [2.8, 5.3], start: 0.3, fall: 1.6, spin: 0.6, colour: 0x54463c, vary: 0.45, solid: 0.75 },
      { kind: 'smoke', n: 14, from: 0.7, speed: [4, 13], drag: 4.5, life: [0.8, 1.5], late: [0, 0.07], size: [1.8, 3.9], start: 0.42, fall: 1.2, spin: 1.2, heat: 1.25, colour: 0x4a3a30, vary: 0.4 },
      { kind: 'chip', n: 15, from: 0.6, speed: [9, 26], drag: 0.9, life: [0.9, 1.8], size: [0.13, 0.44], fall: -9, spin: 9, heat: 0.5, colour: 0x6b5a48, vary: 0.6 },
      { kind: 'spark', n: 26, from: 0.4, speed: [16, 44], drag: 2.6, life: [0.35, 1.1], size: [0.035, 0.075], fall: -11, colour: 0xff8a3a, vary: 0.3 },
      { kind: 'smoke', n: 3, from: 1.6, speed: [2, 6], drag: 4, life: [0.6, 0.9], late: [0.13, 0.30], size: [1.5, 2.7], start: 0.2, heat: 1.1, colour: 0x352823 },
      { kind: 'ring', n: 1, life: [0.24, 0.24], size: [8, 8], start: 0.3, colour: 0xffc48a, solid: 0.16 },
      { kind: 'flash', n: 1, life: [0.12, 0.12], size: [6, 6], start: 0.7, colour: 0xffb060, solid: 1.0, lamp: 260 }
    ],
    /** One of the barge's engines. */
    podDie: [
      { kind: 'smoke', n: 10, from: 0.8, speed: [2, 6], drag: 2.2, life: [1.4, 2.4], late: [0.05, 0.2], size: [2.2, 4.5], start: 0.3, fall: 2, spin: 0.6, colour: 0x2e2623, vary: 0.4, solid: 0.85 },
      { kind: 'smoke', n: 10, from: 0.5, speed: [4, 12], drag: 4.5, life: [0.7, 1.3], size: [1.6, 3.4], start: 0.42, spin: 1.2, heat: 1.25, colour: 0x4a3a30, vary: 0.4 },
      { kind: 'chip', n: 10, from: 0.5, speed: [8, 22], drag: 0.9, life: [0.9, 1.6], size: [0.13, 0.46], fall: -9, spin: 9, heat: 0.6, colour: 0x5a4c40, vary: 0.6 },
      { kind: 'spark', n: 24, from: 0.4, speed: [14, 40], drag: 2.4, life: [0.4, 1.2], size: [0.04, 0.08], fall: -11, colour: 0xff8a3a, vary: 0.3 },
      { kind: 'ring', n: 1, life: [0.22, 0.22], size: [6, 6], start: 0.3, colour: 0xffc48a, solid: 0.14 },
      { kind: 'flash', n: 1, life: [0.12, 0.12], size: [5, 5], start: 0.7, colour: 0xffb060, solid: 1.0, lamp: 260 }
    ],
    /** One bang of the several that finish a barge. */
    bargeDie: [
      { kind: 'smoke', n: 9, from: 3, speed: [2, 8], drag: 1.6, life: [1.4, 2.6], late: [0.1, 0.4], size: [5, 9.8], start: 0.3, fall: 1.8, spin: 0.4, colour: 0x2e2623, vary: 0.4, solid: 0.6 },
      { kind: 'smoke', n: 15, from: 1.8, speed: [6, 18], drag: 3.6, life: [1.0, 2.0], late: [0, 0.1], size: [3.5, 7.3], start: 0.40, fall: 1.5, spin: 0.9, heat: 1.35, colour: 0x4a3a30, vary: 0.4 },
      { kind: 'chip', n: 16, from: 1.5, speed: [10, 30], drag: 0.6, life: [1.2, 2.6], size: [0.24, 0.9], fall: -9, spin: 7, heat: 0.9, colour: 0x5a4c40, vary: 0.6 },
      { kind: 'chip', n: 1, from: 2, speed: [5, 12], drag: 0.4, life: [1.8, 2.8], size: [0.8, 1.5], fall: -9, spin: 3, heat: 0.6, colour: 0x5a4c40, vary: 0.5 },
      { kind: 'spark', n: 34, from: 1, speed: [18, 56], drag: 1.9, life: [0.5, 1.6], size: [0.05, 0.10], fall: -11, colour: 0xff8a3a, vary: 0.3 },
      { kind: 'ring', n: 1, life: [0.32, 0.32], size: [16, 16], start: 0.3, colour: 0xffc48a, solid: 0.12 },
      { kind: 'flash', n: 1, life: [0.15, 0.15], size: [12, 12], start: 0.7, colour: 0xffb060, solid: 1.1, lamp: 700 }
    ],
    /** What a wreck, or a dead engine, leaves behind it. One puff at a time. */
    trail: [
      { kind: 'smoke', n: 1, from: 0.4, speed: [0.5, 2], drag: 1.2, life: [1.6, 2.6], size: [1.6, 2.8], start: 0.25, fall: 1.4, spin: 0.7, heat: 0.55, colour: 0x2e2623, vary: 0.4, solid: 0.7 }
    ],
    /**
     * What is seen of a wreck or a barge from the better part of a kilometre
     * off. One puff at a time, small at the bottom and as wide as a house by
     * the top. `far` is what lets it through the murk. See SIGHTS.smoke.
     */
    plume: [
      { kind: 'smoke', n: 1, from: 1.5, speed: [3, 5], drag: 0.1, cone: 0.12, life: [16, 20], size: [21, 32], start: 0.07, fall: 1.7, spin: 0.09, heat: 0.2, colour: 'stone', vary: 0.25, solid: 0.62, far: true }
    ],
    /** A distress flare on its way up, and where it bursts and hangs. Slow, and seconds between them. */
    flareUp: [
      { kind: 'spark', n: 3, from: 0.2, speed: [50, 56], drag: 0.25, cone: 0.02, life: [0.95, 1.05], size: [0.3, 0.4], fall: -4, colour: 'colour', solid: 1 }
    ],
    flare: [
      { kind: 'flash', n: 1, life: [4, 4], late: [0.95, 0.95], size: [15, 15], start: 0.75, fall: -0.5, colour: 'colour', solid: 2.2 },
      { kind: 'spark', n: 8, speed: [5, 11], drag: 0.8, late: [0.95, 0.95], life: [1.4, 2.4], size: [0.12, 0.2], fall: -3, colour: 'colour', vary: 0.2 }
    ],
    /** The sun on a face of good ore, or a lamp on somebody's bow. */
    glint: [
      { kind: 'flash', n: 1, life: [0.55, 0.55], size: [5.5, 5.5], start: 0.6, colour: 'colour', solid: 1.2 }
    ],
    /** Her shot, home on a hull. */
    foeHit: [
      { kind: 'smoke', n: 5, from: 0.2, speed: [1.5, 5], drag: 3, cone: 0.7, life: [0.35, 0.7], size: [0.8, 1.6], start: 0.4, fall: 1, spin: 1, heat: 0.95, colour: 0x3a2f2a, vary: 0.3, solid: 0.85 },
      { kind: 'chip', n: 7, speed: [6, 16], drag: 1, cone: 0.7, life: [0.4, 0.9], size: [0.08, 0.2], fall: -9, spin: 12, heat: 0.7, colour: 0x6b5a48, vary: 0.4 },
      { kind: 'spark', n: 10, speed: [8, 24], drag: 3, cone: 0.6, life: [0.25, 0.6], size: [0.035, 0.06], fall: -11, colour: 0xff7a2a, vary: 0.3 },
      { kind: 'flash', n: 1, life: [0.09, 0.09], size: [1.5, 1.5], start: 0.8, colour: 0xffa050, solid: 0.7 }
    ],
    /**
     * The same shot, off plating it cannot hurt. Cold and gone at once, where
     * one that counts is hot and leaves smoke: she has to know which it was
     * from a hundred units away.
     */
    clang: [
      { kind: 'spark', n: 16, speed: [22, 46], drag: 4.5, cone: 0.9, life: [0.10, 0.26], size: [0.025, 0.04], fall: -6, colour: 0xbfd8ff, vary: 0.2 },
      { kind: 'flash', n: 1, life: [0.06, 0.06], size: [0.8, 0.8], start: 0.8, colour: 0xcfe0ff, solid: 0.8 }
    ],
    /** A drifter's bolt, spent on her. */
    boltHit: [
      { kind: 'smoke', n: 6, from: 0.2, speed: [1, 4], drag: 3, life: [0.5, 1.0], size: [0.88, 1.8], start: 0.3, fall: 1, spin: 1, heat: 0.75, colour: 0x4a3a34, solid: 0.7 },
      { kind: 'spark', n: 18, speed: [10, 30], drag: 3, life: [0.2, 0.6], size: [0.03, 0.06], fall: -8, colour: 'colour', vary: 0.2 },
      { kind: 'ring', n: 1, life: [0.26, 0.26], size: [2.6, 2.6], start: 0.15, colour: 'colour', solid: 0.15 },
      { kind: 'flash', n: 1, life: [0.13, 0.13], size: [2.0, 2.0], start: 0.7, colour: 'colour', solid: 0.8, lamp: 40 }
    ],
    /** Her hull against something else's. */
    ram: [
      { kind: 'smoke', n: 9, from: 0.5, speed: [2, 6], drag: 2.6, life: [0.8, 1.5], size: [1.4, 2.8], start: 0.3, fall: 1, spin: 0.8, heat: 0.85, colour: 0x3a2f2a, vary: 0.4, solid: 0.8 },
      { kind: 'chip', n: 12, from: 0.3, speed: [8, 20], drag: 0.9, life: [0.7, 1.4], size: [0.10, 0.34], fall: -9, spin: 10, heat: 0.3, colour: 0x7a5f3a, vary: 0.5 },
      { kind: 'spark', n: 22, speed: [12, 34], drag: 2.8, life: [0.25, 0.8], size: [0.035, 0.065], fall: -10, colour: 0xffb060, vary: 0.3 },
      { kind: 'flash', n: 1, life: [0.14, 0.14], size: [3.4, 3.4], start: 0.7, colour: 0xffc48a, solid: 1.1, lamp: 90 }
    ],
    /** A chunk of ore gone to pieces: dust in its stone's colour, and bright grit in its ore's. */
    rockBreak: [
      { kind: 'smoke', n: 11, from: 1.0, speed: [2.5, 9], drag: 2.6, life: [0.9, 1.9], size: [1.5, 3.2], start: 0.35, fall: -0.6, spin: 0.7, colour: 'stone', vary: 0.35, solid: 0.5 },
      { kind: 'chip', n: 14, from: 0.8, speed: [4, 15], drag: 0.8, life: [0.7, 1.5], size: [0.08, 0.45], fall: -8, spin: 9, colour: 'stone', vary: 0.5 },
      { kind: 'chip', n: 4, from: 0.6, speed: [3, 8], drag: 0.6, life: [0.9, 1.6], size: [0.4, 0.7], fall: -8, spin: 4, colour: 'stone', vary: 0.4 },
      { kind: 'chip', n: 14, from: 0.8, speed: [4, 13], drag: 1, life: [0.7, 1.4], size: [0.07, 0.20], fall: -6, spin: 11, colour: 'colour' },
      { kind: 'spark', n: 9, from: 1.0, speed: [5, 15], drag: 2.2, life: [0.4, 0.9], size: [0.03, 0.05], fall: -4, colour: 'colour', solid: 0.65 }
    ],
    /** The same, against her bow: harder, with sparks off the iron. */
    rockCrash: [
      { kind: 'smoke', n: 12, from: 1.0, speed: [4, 13], drag: 2.8, life: [0.8, 1.7], size: [1.5, 3.4], start: 0.35, fall: -0.6, spin: 0.9, colour: 'stone', vary: 0.35, solid: 0.55 },
      { kind: 'chip', n: 20, from: 0.8, speed: [7, 22], drag: 0.8, life: [0.7, 1.5], size: [0.08, 0.5], fall: -8, spin: 10, colour: 'stone', vary: 0.5 },
      { kind: 'chip', n: 8, from: 0.6, speed: [6, 18], drag: 1, life: [0.7, 1.4], size: [0.07, 0.20], fall: -6, spin: 11, colour: 'colour' },
      { kind: 'spark', n: 14, from: 0.9, speed: [12, 30], drag: 2.8, life: [0.2, 0.6], size: [0.03, 0.055], fall: -9, colour: 0xffb060 }
    ],
    /** A slug on stone. */
    rockHit: [
      { kind: 'smoke', n: 8, from: 0.2, speed: [2, 7], drag: 3.2, cone: 0.6, life: [0.4, 0.9], size: [0.62, 1.4], start: 0.3, fall: -0.5, spin: 1, colour: 'stone', vary: 0.3, solid: 0.7 },
      { kind: 'chip', n: 8, speed: [5, 16], drag: 0.9, cone: 0.8, life: [0.4, 0.9], size: [0.04, 0.12], fall: -9, spin: 12, colour: 'stone', vary: 0.4 },
      { kind: 'spark', n: 6, speed: [8, 22], drag: 3, cone: 0.8, life: [0.15, 0.4], size: [0.03, 0.045], fall: -9, colour: 0xffb060 },
      { kind: 'flash', n: 1, life: [0.1, 0.1], size: [1.2, 1.2], start: 0.7, colour: 0xffc890, solid: 0.8 }
    ],
    /** What the beam throws off where it cuts, a little and often. */
    beamChip: [
      { kind: 'smoke', n: 1, from: 0.1, speed: [1, 2.5], drag: 2, cone: 0.6, life: [0.5, 1.0], size: [0.35, 0.7], start: 0.25, fall: 0.8, spin: 1, heat: 0.35, colour: 'stone', solid: 0.45 },
      { kind: 'chip', n: 2, speed: [3, 9], drag: 0.9, cone: 0.8, life: [0.4, 0.8], size: [0.03, 0.08], fall: -9, spin: 12, heat: 0.7, colour: 'stone' },
      { kind: 'spark', n: 4, speed: [6, 18], drag: 2.4, cone: 0.85, life: [0.2, 0.55], size: [0.025, 0.04], fall: -10, colour: 'colour' }
    ],
    /** A gun going off, hers or theirs. */
    muzzle: [
      { kind: 'flash', n: 1, life: [0.07, 0.07], size: [0.8, 0.8], start: 0.8, colour: 'colour', solid: 0.8 },
      { kind: 'spark', n: 3, speed: [10, 22], drag: 5, cone: 0.25, life: [0.08, 0.18], size: [0.025, 0.035], colour: 'colour' }
    ]
  },
  /** what the dust of each ore looks like: its stone, broken, and so paler */
  dust: { ferrite: 0xa88672, cobalt: 0x7c8290, aetherite: 0x9a9474 },
  /** the size of chunk those bursts are drawn for */
  rockSize: 1.35,
  /**
   * A barge goes up in this many bangs, up and down its length. Each is
   * [when, seconds, where along it, -1 to 1, how big].
   *
   * KEEP EVERY GAP OVER A THIRD OF A SECOND. More than three bright flashes
   * in a second can bring on a seizure. The last is the biggest, because it
   * is the end of it.
   */
  bargeBangs: [[0, 0.1, 1.0], [0.42, -0.75, 0.75], [0.78, 0.7, 0.8], [1.25, -0.3, 0.7], [1.75, 0.2, 1.3]],
  bargeBangReach: 8,
  /** the most heat there is in any fire for somebody who asked for less movement */
  calmHeat: 0.85,
  /** seconds between the puffs a wreck or a dead engine trails */
  trailEvery: 0.07,
  /** particles there is room for at once. The oldest are written over. */
  capacity: 1600,
  /** how many a phone gets of each */
  liteShare: 0.55,
  /** of the way a thing was going, how much its pieces keep */
  keepsWay: 0.5,
  /** over the clouds, and under the beam */
  renderOrder: 4,
  /** the one lamp that every bang shares */
  lamp: { colour: 0xffa050, reach: 45, fade: 9 },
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
 * How long after a screen or a card comes up before the buttons that cannot be
 * taken back will answer, seconds. They come up where another button has just
 * been, and the second click of a double click must not cast her off or turn
 * the training off.
 */
export const CLICK_GUARD_SEC = 0.7;

/**
 * Flight school pacing. One instruction at a time, in the moment it is needed,
 * and never a wait: every number here is a dwell on top of live play.
 */
export const TUTORIAL = {
  /** an instruction with nothing to press clears itself after this, seconds */
  dwellSec: 7,
  /**
   * An instruction the player has not answered gives up after this and goes to
   * the back of the queue. Nothing may ever starve what is behind it: a child
   * who only holds the fire button must still be shown how to look around.
   */
  expirySec: 14,
  /** how many times an unanswered instruction comes back before it is dropped */
  maxTries: 1,
  /** and how often one may be put up in all, however it was sent away */
  maxShows: 2,
  /** how long the well done line holds before the next instruction, seconds */
  rewardSec: 1.5,
  /** breath between one instruction clearing and the next arriving, seconds */
  gapSec: 0.5,
  /**
   * Mouse travel that counts as looking around, measured in screen widths
   * plus heights. High enough that reaching for a button does not count.
   */
  lookTravel: 0.5,
  /** something met for the first time waits this long for the line about going in to be read, seconds */
  firstWaitSec: 1.6,
  /** and is not told with drifters any nearer than this, seconds */
  firstQuiet: 6,
  /** the highlight ring re-measures its target this often, seconds */
  ringResyncSec: 0.5,
  /**
   * Hull fraction at or below which the training points out the repair bay.
   * Late enough that a patch is worth the ore, early enough to still help.
   *
   * This is a fraction, so it looked safe when the hull was rescaled, and it
   * was not: damage as a share of the hull halved at the same time. Measured
   * at 0.6, only two legs in a hundred ever got low enough to arm this, so
   * nearly every child finished flight school never shown the repair bay or
   * the key that works it, and the training only ever runs once. Three plates
   * off a fresh hull is enough to have earned the lesson.
   */
  repairHintAt: 0.9,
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
  master: 0.85,
  /*
   * MEASURED, NOT GUESSED. The game was recorded and the loudest thing in it
   * peaked at -12.5 dBFS, the gun at -20 and the engine at full ahead sat at
   * -34 dB. Three numbers bring it up: the master, and one each for the one
   * shots and for the engine and the air under them.
   */
  sfxTrim: 1.5,
  engineTrim: 1,
  /*
   * A burst of noise through a filter is a great deal quieter than its `gain`
   * says, because the filter throws most of it away: the gun's click, written
   * as 0.085, came out 20 dB under its body. So a burst is made up by what its
   * filter takes off, to stand about where a tone of the same `gain` would
   * (`target` is the loudness of it, as a share of that gain), and never by
   * more than `max` times.
   */
  /*
   * `lowpass` is how much wider than its corner the browser's lowpass really
   * is to noise (its default resonance is not a flat one), `minQ` and
   * `minShare` stop a silly filter asking for a silly amount, `topShare` keeps
   * the sum off the very top of what the sound card can play.
   */
  noiseMakeup: { target: 0.35, max: 8, lowpass: 1.76, minQ: 0.3, minShare: 0.002, topShare: 0.9 },
  /* The attack of a thing that cracks: as near to at once as will not click. */
  snap: 0.001,
  /*
   * BITS, for grains(): how hard they crowd toward the start (`crowd`), how
   * much each one's length and level vary (`durMin` + up to `durVary`, never
   * under `levelMin`), how far the last is under the first (`fade`), and how
   * far from the asked pitch they stray when nobody says (`spread`, a ratio).
   */
  grain: { crowd: 1.6, durMin: 0.6, durVary: 0.8, fade: 0.6, levelMin: 0.6, spread: 1.5 },
  /*
   * THE RECORDINGS: what is played for what. See "THE SECOND SOUNDSCAPE" in
   * audio.js for why and how, and tools/pack-sounds.mjs for the recordings
   * themselves, which all have their peak at 0.9.
   *
   * Each entry is a list of layers. A layer is `s`, one or more recordings to
   * pick from at random; `gain`, which is the peak it plays at before the mix;
   * and optionally `rate` (its speed, so its pitch: 0.5 is an octave down and
   * twice as long), `cents` (how far off that it may land, either way),
   * `delay`, `wet` (more room), `lowpass`/`highpass` in Hz, `dur` (seconds
   * kept), `chance` (0..1 that it plays).
   *
   * `on` false, or ?sound=synth on the address, and none of it is used.
   */
  sampled: {
    on: true,
    /* Where a recording starts in its buffer: the first sample over `leadOver`, less `leadBack` seconds. */
    leadOver: 0.02, leadBack: 0.001,
    /* A recording cut short holds its level for this share of what is kept and fades over the rest. */
    cutFrom: 0.6,
    /* And every one comes up from nothing over this long, so a cut that starts inside a sound does not click. */
    rampIn: 0.003,
    /*
     * One number over all of them. Recordings go on longer than the tones they
     * stand in for, so at the same peaks the recorded game measured 2 LU
     * louder than the other, and the louder of two things always sounds the
     * better: this is what makes the comparison a fair one.
     */
    trim: 0.85,
    /*
     * The engine could be a recording of a machine going round (the code is
     * startEngineLoop in audio.js) and was, for one listen: her own
     * arithmetic engine was the better of the two, so it is off and no
     * recording of one is packed. To try another, pack one as `s`, set `on`.
     */
    engine: { on: false, s: 'engine', crossfade: 0.5, gain: 0.5, rateIdle: 0.62, follow: 0.75, synthKeep: 0.45, fadeIn: 0.4, epsilonRate: 0.002 },
    /* Each gun level is this much higher in pitch than the one under it. */
    gunLevelRate: 0.03,
    /*
     * VINTAGE. From here to `steal`, what is played was cut from film sound
     * effects of the 1930s and 40s (the USC Optical Sound Effects Library) and
     * old navy recordings: see assets/sounds/LICENSE.md. A musket for her gun,
     * a cannon for a barge's, a spark for a drifter's bolt, ricochets off
     * armour, and an explosion with what it threw still coming down.
     */
    gun: [
      /* The crack and little after it: she fires up to twelve times a second, and a shot that lasts runs into the next and is a roar. */
      { s: ['musket'], gain: 0.13, cents: 60, wet: 0.08, dur: 0.14 },
      { s: ['thump'], gain: 0.15, rate: 0.9, cents: 40 }
    ],
    bolt: [{ s: ['spark'], gain: 0.15, cents: 120, dur: 0.3 }],
    shell: [{ s: ['cannon'], gain: 0.12, rate: 1.25, cents: 40, dur: 1.2, wet: 0.15 }],
    foeHit: [
      /* No ricochet here: that is what a shot that did NOT count sounds like (`block`). */
      { s: ['tickA', 'tickB', 'tickC'], gain: 0.2, rate: 1.15, cents: 150, dur: 0.16 }
    ],
    block: [
      { s: ['ricoA', 'ricoB', 'ricoC'], gain: 0.09, cents: 80 },
      { s: ['sheet'], gain: 0.07, rate: 0.8, cents: 60 }
    ],
    foeDie: [
      { s: ['explosion'], gain: 0.33, rate: 1.25, cents: 120, wet: 0.25, dur: 1.5 },
      { s: ['crackA'], gain: 0.14, rate: 0.7, cents: 150, wet: 0.25 },
      { s: ['debris'], gain: 0.15, cents: 200, delay: 0.08, wet: 0.25 }
    ],
    bargeDie: [
      { s: ['explosion'], gain: 0.32, rate: 0.8, wet: 0.3 },
      { s: ['cannon'], gain: 0.24, rate: 0.7, delay: 0.25, wet: 0.3 },
      { s: ['boomSub'], gain: 0.3 },
      { s: ['debris'], gain: 0.25, rate: 0.7, delay: 0.3, wet: 0.3 },
      { s: ['clangA'], gain: 0.2, rate: 0.5, delay: 0.15, wet: 0.3 }
    ],
    /* THE KLAXON IS A KLAXON: an old car's ahooga. The warning before a wave. */
    klaxon: [{ s: ['ahooga'], gain: 0.26, wet: 0.15 }],
    /* A barge arrives behind a fog horn, a dock answers her with a steam whistle. */
    bargeSpawn: [{ s: ['fogHorn'], gain: 0.28, rate: 0.85, wet: 0.3 }],
    dockApproach: [{ s: ['whistle'], gain: 0.09, wet: 0.3, dur: 1.5 }],
    /* A wave seen off is a ship's bell; the last of them, two. */
    waveClear: [{ s: ['shipBell'], gain: 0.18, rate: 0.6, wet: 0.3 }],
    waveClearLast: [{ s: ['shipBell'], gain: 0.2, rate: 0.6, wet: 0.3 }, { s: ['shipBell'], gain: 0.16, rate: 0.6, delay: 0.5, wet: 0.3 }],
    /* A system goes down in steam and comes back with a latch and a telegraph's ding. */
    systemDown: [{ s: ['hiss'], gain: 0.3, dur: 1 }, { s: ['latchV'], gain: 0.24, rate: 0.7 }],
    systemUp: [{ s: ['latchV'], gain: 0.1 }, { s: ['ding'], gain: 0.15, delay: 0.12 }],
    abort: [{ s: ['steamStop'], gain: 0.4, wet: 0.15 }],
    /* The hull is going: a hand cranked fire bell. */
    hullAlarm: [{ s: ['fireBell'], gain: 0.3 }],
    /* Drifters come in like a biplane going by and wind up their shot on a ratchet. */
    foeSpawn: [{ s: ['biplane'], gain: 0.12, cents: 60, wet: 0.2 }],
    foeAim: [{ s: ['ratchet'], gain: 0.26, cents: 60 }],
    foeEscape: [{ s: ['swishB'], gain: 0.05, rate: 0.9, cents: 100 }],
    rockNear: [{ s: ['swishA'], gain: 0.08, cents: 120 }, { s: ['swishB'], gain: 0.06, delay: 0.12, cents: 120 }],
    /* A barge that gets away goes behind its own horn, further off. A weak point is struck plate; a full hold, two knocks. */
    bargeEscape: [{ s: ['fogHorn'], gain: 0.14, rate: 0.7, lowpass: 900, wet: 0.3 }],
    weak: [{ s: ['clangD'], gain: 0.4, rate: 1.2, dur: 0.25 }],
    holdFull: [{ s: ['knock'], gain: 0.18, rate: 0.9 }, { s: ['knock'], gain: 0.15, rate: 0.75, delay: 0.1 }],
    plate: [{ s: ['tickC'], gain: 0.36, rate: 0.7 }, { s: ['sheet'], gain: 0.26, rate: 0.6, delay: 0.13 }],
    /* She casts off behind a ship's horn. */
    legStart: [{ s: ['shipHorn'], gain: 0.22, wet: 0.25 }],
    latch: [{ s: ['latchV'], gain: 0.26, rate: 0.8 }, { s: ['chains'], gain: 0.14, delay: 0.1, dur: 0.8 }],
    steal: [{ s: ['chains'], gain: 0.36, cents: 60 }, { s: ['coinsV'], gain: 0.16, delay: 0.1 }],
    /* Stone for all of them, lower for the heavy ore; iron in ferrite, glass in the two that are crystal. */
    ore: {
      ferrite: [{ s: ['stoneA', 'stoneB', 'stoneC'], gain: 0.3, rate: 0.72, cents: 120, dur: 0.32 }, { s: ['tickC'], gain: 0.12, rate: 0.7, cents: 80 }],
      cobalt: [{ s: ['stoneA', 'stoneB', 'stoneC'], gain: 0.3, rate: 0.95, cents: 120, dur: 0.3 }, { s: ['glassB'], gain: 0.14, rate: 0.8, cents: 80 }],
      aetherite: [{ s: ['stoneA', 'stoneB', 'stoneC'], gain: 0.26, rate: 1.2, cents: 120, dur: 0.28 }, { s: ['glassA'], gain: 0.22, cents: 80 }],
      other: [{ s: ['stoneA', 'stoneB', 'stoneC'], gain: 0.3, cents: 120, dur: 0.3 }]
    },
    /*
     * She hits something. Chosen by ear, from thirteen: a gong with its top
     * off (`bellLow`, which rings at 229 Hz) and a slammed sheet of metal
     * (`slamLow`). Over what gave way: stone from a rock, timber from a dock.
     * A dock is the bigger thing, so its lid is lower.
     */
    impactRock: [
      { s: ['bellLow'], gain: 0.4, rate: 1, cents: 60, wet: 0.25 },
      { s: ['slamLow'], gain: 0.44, rate: 1, cents: 80, wet: 0.2 },
      { s: ['stoneA', 'stoneB', 'stoneC'], gain: 0.3, rate: 0.7, cents: 100 },
      { s: ['crackA'], gain: 0.14, rate: 0.8 }
    ],
    impactDock: [
      { s: ['bellLow'], gain: 0.5, rate: 0.84, cents: 60, wet: 0.3 },
      { s: ['slamLow'], gain: 0.46, rate: 0.84, cents: 80, wet: 0.25 },
      { s: ['crackA', 'crackB'], gain: 0.22, rate: 0.75, cents: 100 }
    ],
    /* A blow to the hull, by what dealt it. `hitThud` is how much of the old thud stays under it. */
    hitThud: 0.7,
    hit: {
      rock: [{ s: ['slam'], gain: 0.42, rate: 0.85, cents: 80, wet: 0.1 }, { s: ['crackB'], gain: 0.15 }],
      bolt: [{ s: ['slamB'], gain: 0.38, rate: 0.9, cents: 80 }, { s: ['tickA', 'tickB'], gain: 0.2, rate: 0.8 }],
      ram: [{ s: ['clangD'], gain: 0.45, rate: 0.75, cents: 60, wet: 0.15 }, { s: ['slamLow'], gain: 0.4 }],
      grab: [{ s: ['latch'], gain: 0.26, rate: 0.9 }]
    },
    dockBell: [
      { s: ['bellLow'], gain: 0.34, wet: 0.35 },
      { s: ['bell'], gain: 0.14, rate: 0.4, wet: 0.35 },
      { s: ['bellLow'], gain: 0.2, delay: 0.55, wet: 0.35 }
    ],
    shakeoff: [{ s: ['spring'], gain: 0.3, cents: 60 }],
    /* Timber, slowed to the size of a hull. `creakFloor` is how loud the gentlest one is against the worst. */
    creakFloor: 0.6,
    creak: [{ s: ['creakA', 'creakB'], gain: 0.2, rate: 0.5, cents: 300 }, { s: ['crackB'], gain: 0.06, rate: 0.6, delay: 0.25, chance: 0.5 }],
    windIn: [{ s: ['airB'], gain: 0.14, rate: 0.5, lowpass: 3000 }],
    windOut: [{ s: ['airB'], gain: 0.1, rate: 0.42, lowpass: 2500 }],
    countryIn: [{ s: ['thunder'], gain: 0.18, rate: 0.9, wet: 0.2 }],
    click: [{ s: ['click'], gain: 0.12, cents: 60 }],
    view: [{ s: ['clickB'], gain: 0.12 }],
    deny: [{ s: ['knock'], gain: 0.2, rate: 0.9 }, { s: ['knock'], gain: 0.16, rate: 0.8, delay: 0.11 }],
    craft: [{ s: ['hammer'], gain: 0.2, cents: 80 }, { s: ['hammer'], gain: 0.16, rate: 1.1, delay: 0.16 }, { s: ['airB'], gain: 0.07, delay: 0.25 }],
    coins: [{ s: ['coins'], gain: 0.1, cents: 100 }]
  },

  /* The last thing before the speaker: nothing gets past 1, and what is over `knee` is bent, not cut. */
  ceiling: { knee: 0.7 },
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

  /**
   * Gentle top end roll off. Cheap insurance against a fatiguing mix.
   *
   * The shelf alone was not enough, and the arithmetic says why: a -7 dB
   * shelf at 6.2 kHz is only 0.3 dB down at 3 kHz and 1 dB down at 4 kHz, so
   * it does nothing at all for the octave the ear is most sensitive to, and
   * that octave is exactly where the hit ticks, coin shimmers and bell
   * strikes were all parked. `dip*` is a broad peaking cut beside the shelf.
   * At Q 0.9 it is about two octaves wide: 0.5 dB at 1 kHz, 2.2 dB at 2 kHz,
   * 3.5 dB at 3 kHz, 2.7 dB at 4 kHz. Together with the shelf the response is
   * a flat step of 3.3 to 3.8 dB from 2.5 to 5 kHz that then hands over to
   * the shelf, with no notch to hear. Kept shallow on purpose: 3 kHz is also
   * where a phone speaker is clearest, and a deep cut there would be a
   * blanket over everything.
   */
  tame: { hz: 7000, gainDb: -4, dipHz: 3000, dipDb: -2, dipQ: 0.9 },

  /**
   * One shot envelopes.
   *
   * Every one shot is a pluck unless it asks otherwise: a short attack, then
   * an exponential fall from its peak to silence across its whole `dur`. That
   * fall is a straight line in decibels, about 66 dB of it from a peak of 0.2,
   * so a sound is 20 dB down after the first third of its length. Right for a
   * gunshot, a bell and a shattering rock. Wrong for a horn: a 0.34 second
   * klaxon blast was effectively over in a tenth of a second.
   *
   * A sound may therefore ask for a `hold` (seconds kept at its peak before
   * the fall starts) or a swell (start at a fraction of the peak and RISE to
   * it). `release` is the shortest tail either is allowed to leave itself, so
   * a hold that is too long for its sound still ends in a fade, not a click.
   */
  envelope: { release: 0.05 },

  /**
   * THE KEY. G major pentatonic: G A B D E.
   *
   * Nothing here is music, but everything with a pitch is heard against
   * everything else with a pitch, and they used to be tuned one at a time:
   * repairs in A major, the purchase pips on no scale at all, the ore on
   * 190/285/430. A pentatonic scale has no semitones in it, so any two of its
   * notes sounded together or one after the other are at worst neutral, which
   * is the property you want when the game, not a composer, decides what
   * overlaps. Pitched one shots take their notes from this list:
   *
   *   G2 98   G3 196  A3 220  B3 247  D4 294  E4 330
   *   G4 392  A4 440  B4 494  D5 587  E5 659
   *   G5 784  A5 880  B5 988  D6 1175
   *
   * The klaxon is deliberately NOT in it (415 against 293 is a tritone): an
   * alarm that agrees with everything else is not an alarm.
   *
   * `semitones` is the scale as steps above G and `octave` the number of
   * semitones in one, which is all the code needs to climb it from any note.
   */
  key: { semitones: [0, 2, 4, 7, 9], octave: 12 },

  /**
   * Simultaneous SOURCES, counted as oscillators and buffer players actually
   * started, not as sounds triggered. Low priority sounds are refused at
   * `soft`, important ones get through to `hard`, and the handful that a leg
   * is really about are never refused at all but still count against these.
   */
  voices: { soft: 30, hard: 44, fallbackDur: 0.25 },

  /**
   * Ducking the engine bed so an important sound reads over it. Ducks merge
   * rather than replace each other, keeping the deeper floor and the later
   * release, because three of them land in the same frame at arrival.
   */
  duck: { attack: 0.03, release: 0.32, minFloor: 0.05 },

  /**
   * The mute control.
   *
   * Top right, under the view button, because style.css reserves that corner
   * in writing for "any button the ship bolts on later, such as mute". The
   * z-index clears the screens but stays below #tut at 60, so a tutorial card
   * is never covered by it.
   */
  mute: { topPx: 62, rightPx: 12, zIndex: 55, flashMs: 260 },

  /**
   * Stereo placement of world events, taken from how far off HER beam the
   * thing happened: its distance to starboard of the ship, in units, along
   * the ship's own right hand axis. (It used to be the world x of the event,
   * which was the same thing only while she sat at the origin pointing down
   * the axis.) `divisor` is the distance abeam that would be a full pan.
   * Never hard panned: a sound stuck in one ear is disorienting on headphones,
   * and half of players are on a phone speaker that cannot do it anyway.
   */
  space: { divisor: 18, max: 0.7 },

  /*
   * THE ROOM. One made up echo of open sky and cloud wall, worked out when the
   * sound starts and shared by everything. It is what stops every sound being
   * a thing that happens inside the listener's head.
   *
   * `send` of every one shot goes to it. A sound can ask for more (`wet`), and
   * one that happens a long way off gets `farWet` more and is `farQuiet`
   * quieter, between `nearAt` and `farAt` units from her. The engine and the
   * air do not go to it at all.
   *
   * The echo is `seconds` long and falls 60 dB in `rt60`; it starts bright
   * (`brightHz`) and ends dark; `taps` are the first few bounces, seconds and
   * level, and `early` is their share of the whole.
   */
  room: {
    seconds: 1.8, rt60: 1.3, preDelay: 0.014, brightHz: 6500, darkHz: 1400, highpassHz: 220,
    taps: [[0.011, 0.5], [0.023, -0.38], [0.037, 0.3], [0.058, -0.22]], early: 0.3,
    /* The tail comes in over `tailIn` seconds, behind a sound and not on it; the bounces land `earSkew` times later in the right ear. */
    tailIn: 0.03, earSkew: 1.17,
    send: 0.16, level: 1, nearAt: 25, farAt: 170, farWet: 0.35, farQuiet: 0.35,
    /* How much more of it the dock bell gets: a dock is a big thing to ring in. */
    bell: 0.35
  },

  /**
   * The diesel engine loop.
   *
   * A diesel is a train of firing impulses, so the source stack is amplitude
   * modulated twice: lightly AT the firing rate, which is what gives the
   * noise bands a pitch, and more deeply by a slow LOPE a few times a second,
   * which is the part an ear counts as chugging.
   *
   * It used to be modulated once, by a sawtooth at the firing rate swinging
   * the gain between 0.13 and 0.97. Thirty four to fifty eight times a second
   * is far too fast to hear as a rhythm. A deep, sharp edged modulation at
   * that rate is the textbook recipe for ROUGHNESS, and on top of a full
   * scale sawtooth fundamental it made an electric razor. Worked through,
   * that sawtooth sat 28 dB above the grind band that the paragraph below
   * says is supposed to carry the engine, and it was the loudest thing in
   * every band from 30 Hz to 2 kHz.
   *
   * VOICED FOR SMALL SPEAKERS. A phone rolls off hard below about 500 Hz and
   * a laptop below about 200, so a bed whose energy all sits at 30 to 90 Hz
   * is inaudible on the hardware this game is actually played on. The weight
   * down there is kept for headphones, but most of the gain budget goes to
   * the grind and clatter bands between 200 Hz and 1 kHz, where the AM chops
   * a broadband source into chuffs that a tablet can reproduce.
   *
   * THE BALANCE, estimated per band from these numbers at cruise (nobody has
   * measured it on a speaker). Before: -19 dBFS rms in total, the sawtooth
   * leading every band. Now: -28 dBFS in total. The fundamental is alone
   * under 120 Hz at -31, the clatter leads 250 to 500 Hz at -37, and the
   * grind leads 500 Hz to 2 kHz at -35 with the hiss under it at -41. The
   * part a small speaker can reproduce (250 Hz and up) is 5 dB quieter than
   * it was and is now noise and one soft tone instead of a stack of two
   * dozen harmonics. If you change a gain in here, change it knowing that
   * the noise bands are narrow: a unit of gain on the grind is about 10 dB
   * less signal than a unit of gain on an oscillator.
   */
  engine: {
    /**
     * Bed level. Has to stay under the limiter threshold above.
     *
     * 0.16, down from 0.3. The bed never stops, so it is the one sound whose
     * level is paid for every second of every leg, and at 0.3 it was about as
     * loud as the one shots that are meant to sit on top of it.
     */
    gain: 0.16,
    /**
     * Cylinder firing frequency, and therefore the pitch. A big slow diesel
     * fires roughly 35 times a second at idle and 60 under way.
     */
    hzIdle: 34,
    hzCruise: 58,
    /** Extra hertz when the pilot is working the controls hard. */
    hzStrain: 9,
    /** Time constant for pitch changes. A heavy engine takes a moment. */
    glide: 0.42,
    /** Time constants for the throttle opening on cast off and closing after. */
    spoolUp: 1.6,
    spoolDown: 2.2,
    /**
     * Bed level moored versus under way. The deck is a place and a moored
     * airship idles, but a child spends minutes in the workshop, so the idle
     * is a distant rumble and not a running engine.
     *
     * 0.28 of a bed that is itself about half what it was, so the idle is
     * 0.045 where it used to be 0.06: still there, a little further away.
     */
    levelIdle: 0.28,
    levelCruise: 1,
    /** No engine at all on the title screen. You have not boarded yet. */
    levelTitle: 0,
    /**
     * The fundamental. A triangle, not the sawtooth it was. A sawtooth's
     * harmonics fall off as 1/n, so at 58 Hz it put twenty seven of them under
     * the body filter and every one was louder than the noise bands. A
     * triangle's fall off as 1/n squared and only the odd ones exist: the
     * third is 19 dB down and the fifth 28. What is left is weight, which is
     * all a 34 to 58 Hz voice was ever going to contribute, and at half the
     * gain because weight on headphones is the cheapest thing there is.
     */
    fundType: 'triangle',
    fundGain: 0.5,
    /**
     * The chug at the firing rate. Base gain, modulation depth, firings per
     * pitch cycle and the shape of the modulation.
     *
     * Depth 0.14 on a base of 0.58 is a 24 percent ripple, where 0.42 on 0.55
     * was 76 percent. Enough that the grind still takes its pitch from the
     * engine, since it has no other way to have one, and not enough to buzz.
     * A triangle because the old sawtooth's instant edge was itself a click
     * fifty times a second.
     *
     * THE GAIN MUST NEVER GO NEGATIVE: a negative gain is the same sound
     * upside down, so the modulation folds over and doubles its own rate.
     * The worst case is a knocked out drive, `chugBase` minus
     * `chugDepth * faultChugMul` minus `lopeDepth * faultLopeMul`, which with
     * these numbers is 0.58 - 0.21 - 0.34 = 0.03. (The old numbers gave
     * 0.55 - 0.63, so the broken engine was in fact folding over.)
     */
    chugBase: 0.58,
    chugDepth: 0.14,
    chugRatio: 1,
    chugType: 'triangle',
    /**
     * THE LOPE, which is the rhythm.
     *
     * A second, slow modulation of the same gain: five beats a second moored
     * and eight and a half at full ahead, so the engine audibly picks up its
     * feet as she gathers way. This is the rate an ear hears as separate
     * strokes. Below about fifteen a second a modulation is a rhythm, above
     * about twenty it is a texture, and the old chug lived entirely in the
     * second range. Depth 0.24 on 0.58 swings the bed between 0.34 and 0.82,
     * about 8 dB from the bottom of a stroke to the top: a clear pulse, well
     * short of the bed cutting out between beats. A sine, the one shape with
     * no edge in it to click.
     *
     * `lopeEpsilonHz` is its own write threshold because the whole range is
     * three and a half hertz, and the pitch's 0.15 Hz step would be audible
     * as the rhythm changing gear.
     */
    lopeType: 'sine',
    lopeHzIdle: 5,
    lopeHzCruise: 8.5,
    lopeDepth: 0.24,
    lopeEpsilonHz: 0.05,
    /**
     * Sub weight. Real on headphones, absent on a phone, hence the low gain.
     * A triangle where it was a square, for the same reason as the
     * fundamental: this voice is here for 68 to 116 Hz and nothing else.
     */
    bodyType: 'triangle',
    bodyMul: 2,
    bodyGain: 0.2,
    bodyDetune: 9,
    /**
     * Mechanical clatter. At 6x the pitch this lands at 200 to 350 Hz.
     *
     * Still a sawtooth, because this is the one voice that is meant to have
     * an edge, but it sits behind a bandpass centred on its own fundamental
     * that takes its second harmonic down 12 dB and its third 20. It is the
     * only steady tone a laptop can hear, so it is kept a couple of dB UNDER
     * the grind: on its own in front it would be a hum, not an engine.
     */
    clatterType: 'sawtooth',
    clatterMul: 6,
    clatterGain: 0.3,
    clatterQ: 1.2,
    /**
     * The mechanical grind, and the single most important part of the bed on
     * a tablet. Broadband, chopped into chuffs by the AM, right in the middle
     * of what a small speaker can actually move.
     *
     * Gain 1.1, up from 0.16, and that is not as wild as it reads. A band of
     * white noise 1 kHz wide holds about a fifteenth of the noise's power, so
     * at the old gain the "single most important part of the bed" sat 28 dB
     * under the fundamental and was not contributing at all.
     *
     * `grindRates` are the playback rates of two copies of the one noise
     * loop, as the wind does and for the wind's reason: a single 1.6 second
     * loop has a repeat you can hear once it is carrying a band by itself,
     * which it now is. Two loops at rates with no simple ratio only line up
     * again after minutes. Rates at or under 1 only: faster than 1 would fold
     * the top of the noise back down as aliasing.
     */
    grindHz: 900,
    grindQ: 0.9,
    grindGain: 1.1,
    grindRates: [1, 0.77],
    /** Exhaust hiss. Raised with the grind, and looped the same way. */
    hissHz: 380,
    hissQ: 0.9,
    hissGain: 0.6,
    hissRates: [0.89, 0.63],
    /**
     * Body filter. Q stays under 0.71 so this is a roll off and not a
     * resonance: a peak here would put a whistle on top of the engine.
     *
     * 950 Hz at cruise, down from 1600. Everything the bed needs to say is
     * under 1 kHz, and 1 to 2 kHz is where its noise turns from a chuff into
     * a fizz. The grind band straddles the cutoff on purpose: its lower half
     * passes and its upper half is what the strain opening lets through.
     */
    lowpassHz: 950,
    /*
     * She idles at 34 Hz and a laptop plays nothing under about 150, so the
     * engine was a thing only headphones had. `grit` bends a copy of her note
     * hard (`drive`, and `bias` so that it bends more one way than the other,
     * which is what puts the even harmonics in), throws away everything of it
     * under `highpassHz`, which is the note she had already, and puts `mix` of
     * what is left back. What is left is the part a small speaker can play.
     */
    grit: { drive: 8, bias: 0.3, mix: 0.25, highpassHz: 150, lowpassHz: 1300 },
    lowpassQ: 0.7,
    /**
     * The filter opens as the engine works, which reads as effort. Half the
     * cruise cutoff, the same proportion as before (800 on 1600).
     */
    lowpassStrainHz: 475,
    /**
     * Idle sits darker still, so the deck gets a rumble and not a buzz.
     * Brought down with the cruise cutoff so that there is still nearly an
     * octave between the two: the filter opening is half of what casting off
     * sounds like, and 700 to 950 would have been no opening at all.
     */
    lowpassIdleHz: 500,
    /** Stereo lean with the steering. */
    pan: 0.22,
    panGlide: 0.18,
    /** Model update rate, milliseconds. Deliberately not per frame. */
    updateMs: 60,
    /**
     * THE WIND over the hull, which is the engine's opposite number: the
     * engine says how hard she is working, this says how fast she is going,
     * and until it was here nothing a pilot could HEAR changed with speed
     * except the pitch of the diesel.
     *
     * A band of noise that is silent at a stand, and rises in both level and
     * pitch as she gathers way. `curve` bends the level so it stays out of the
     * way at a crawl and comes on over the top half of the speed range.
     * `secondRate` is how fast the second copy of the noise loop plays: two
     * loops at unrelated rates hide the repeat that one would have.
     */
    wind: {
      gain: 0.11,
      hzStill: 260,
      hzFull: 820,
      q: 0.6,
      curve: 1.5,
      glide: 0.3,
      secondRate: 0.71
    },
    /**
     * RIDING A WIND. The same band of air, louder and higher than her own way
     * could ever make it, and coming in gusts so that it is a wind and not
     * just more speed. The engine runs up a little with it, because the speed
     * dial has gone past full ahead and the two must not disagree.
     */
    ride: { gain: 0.15, hz: 620, gust: 0.28, gustHz: 0.31, engineHz: 9, glide: 0.5 },
    /**
     * DRIFTER COUNTRY. Two low notes a half step apart that never settle, with
     * the same pair an octave up and quieter, which is all of it a phone can
     * play. Slow to come and slow to go, and well under the engine: it is
     * meant to be noticed late.
     */
    dread: { hz: [73.4, 77.8, 146.8, 155.6], mix: [0.5, 0.5, 0.26, 0.26], gain: 0.085, swellHz: 0.11, swell: 0.35, glide: 1.3, epsilon: 0.002 },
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
     *
     * Under the two rate chug that means three things at once. The pitch and
     * the lope both slow by `faultHzMul`, so the strokes come further apart
     * (8.5 a second at cruise becomes 6.1). The lope deepens by
     * `faultLopeMul`, so each stroke nearly cuts out before the next one
     * catches: the bed swings between about 0.24 and 0.92 where a healthy
     * engine swings between 0.34 and 0.82. And the ripple at the firing rate
     * grows by `faultChugMul`, which is the roughness. See `chugBase` for why
     * these two multipliers cannot simply be turned up.
     */
    faultHzMul: 0.72,
    faultLevelMul: 0.6,
    faultChugMul: 1.5,
    faultLopeMul: 1.4,
    /**
     * The model only writes an AudioParam when the value has actually moved.
     * Sitting on the deck the engine is a constant, and a constant should not
     * cost eight parameter writes every sixty milliseconds for an hour.
     */
    epsilonHz: 0.15,
    epsilonGain: 0.002,
    epsilonPan: 0.01,
    /** Smoothing time constants for the non-pitch parameters. */
    levelGlide: 0.1,
    chugGlide: 0.2,
    filterGlide: 0.12,
    panSmooth: 0.1,
    /** setTargetAtTime is within 5 percent after about three time constants. */
    glideTauDivisor: 3
  },

  /* ---------- one shots ---------- */

  sfx: {
    /*
     * SHE HAS HIT SOMETHING. A dull clang and a crunch, which is what a hull
     * makes of a rock or a dock: the plate rings, low and short and with the top
     * taken off it, and whatever she met gives way in bits.
     *
     * The clang is two struck bars that are not in tune with each other, the
     * second a little over a fifth up, which is why it is a clang and not a
     * note. It was first made at 165 Hz with a strike of 0.14 s, and measured:
     * everything metal in it was 21 dB down inside 30 ms and what was left was
     * a hum at 146 Hz that a laptop cannot play. So it is at 300 Hz, the
     * strike lasts `clangStrike` and it rings for `clangDur`; the lowpass is
     * what keeps it dull. The crunch is a burst that falls in pitch and then
     * `grains` scraps of it scattered across `grainSpan`.
     * `rock` and `dock` lean the same sound each way: more crunch from stone,
     * more plate and a lower one from a dock, which is the bigger thing.
     */
    impact: {
      clangHz: 300, clangRatio: 2.76, clangIndex: 2.2, clangStrike: 0.45, clangDur: 0.9, clangGain: 0.2, clangLowpassHz: 1400,
      secondMul: 1.52, secondGain: 0.15, secondDur: 0.6, secondIndex: 0.7,
      knockHz: 420, knockDrop: 240, knockDur: 0.1, knockGain: 0.14,
      crunchHz: 1100, crunchDrop: 380, crunchQ: 0.8, crunchDur: 0.26, crunchHold: 0.02, crunchGain: 0.22,
      grains: 5, grainSpan: 0.22, grainHz: 2400, grainSpread: 1.7, grainQ: 1.5, grainDur: 0.05, grainGain: 0.16, grainScatter: 0.3,
      /*
       * How hard, 0..1, becomes how loud: `floor` at nothing, all of it at 1.
       * A graze is `graze`. A crash that hurts is only `hurt`, because the hull
       * says so as well and the two are one blow. `panKeep` is how much of its
       * side it keeps: she is the thing that was hit. `thudFloor` is the same
       * floor for the thud under a dock.
       */
      floor: 0.25, graze: 0.4, hurt: 0.6, panKeep: 0.5, thudFloor: 0.6,
      wet: 0.3, jitterCents: 60, cooldown: 0.12,
      rock: { clang: 0.8, crunch: 1.15, pitch: 1 },
      dock: { clang: 1.15, crunch: 0.85, pitch: 0.88 }
    },
    /**
     * Player gun. A low thump with a bit of mechanism on top, never a laser.
     *
     * This is by far the most repeated sound in the game. Touch players hold
     * the trigger for the whole leg, which is over three hundred shots a leg
     * and tens of thousands a session, so it is also the one most likely to
     * drive a parent out of the room. Three things keep it survivable: it is
     * quieter than it wants to be, every shot is detuned a little so it is
     * not a metronome, and sustained fire thins and drops back.
     */
    gun: {
      /*
       * A gun is not a note. The body is what a big speaker plays; the crack is
       * the shot itself, a few hundredths of a second of everything above
       * `crackHz`; the tail is the report coming back off the cloud.
       */
      crackHz: 2600, crackDur: 0.05, crackHold: 0.004, crackGain: 0.075,
      tailHz: 900, tailDrop: 260, tailDur: 0.22, tailGain: 0.08, wet: 0.06,
      bodyHz: 200, bodyDrop: 62, bodyDur: 0.11, bodyGain: 0.185,
      /** A tuned gun is tighter and brighter, so paying for it is audible. */
      levelHz: 20, levelDur: -0.012,
      clickHz: 1400, clickDrop: 700, clickQ: 1.2, clickDur: 0.045, clickGain: 0.085,
      /** Cents of random detune per shot. Enough to break the metronome. */
      jitterCents: 55,
      /** And a little level variation, for the same reason. */
      jitterGain: 0.12,
      /** Shots this close together count as sustained fire. */
      runGap: 0.5,
      /** Sustained fire settles to this fraction of full level, over this many shots. */
      runFloor: 0.62,
      runShots: 5,
      /** Once sustained, the mechanism click only lands on every nth shot. */
      runClickEvery: 2,
      /** A floor under the repeat rate. Well under the fastest fire rate. */
      cooldown: 0.05,
      /** Envelope floor and attack, and a ceiling on an untrusted gun level. */
      minDur: 0.04, attack: 0.002, levelCap: 8
    },

    /**
     * Hostile shot. Thin and high so incoming never sounds like outgoing.
     *
     * The voice is a triangle where it was a square. Through this band a
     * square starting at 820 Hz put its third harmonic at 2460 Hz only 15 dB
     * under the note, and its fifth and seventh at 4.1 and 5.7 kHz behind
     * that; a triangle's third is 24 dB under and the rest is gone. The fall
     * from 820 to 300 Hz is what says "shot", and that is untouched. A
     * triangle's fundamental is 4 dB weaker than a square's at the same gain,
     * so the gain comes up from 0.09 to 0.12 and the note itself lands 1.5 dB
     * under where it was.
     *
     * `jitter*` are the gun's trick: a few cents and a little level, so a
     * salvo is not one sample stamped out four times.
     */
    bolt: {
      /*
       * Measured at -31 dB, three under the engine at rest: a shot at her that
       * nobody could hear. It is a triangle, which has next to nothing above
       * its own note, and it sat behind a filter parked at 1200 Hz, above
       * where the note starts and far above where it falls to. The filter
       * starts at `bpHz` and falls with the note now, and there is a spit of
       * noise (`zap*`) on the front. It is still a triangle: the square it
       * once was stung.
       */
      hz: 820, drop: 300, dur: 0.13, gain: 0.22, bpHz: 900, bpQ: 2, cooldown: 0.07,
      zapHz: 2400, zapDrop: 900, zapQ: 1.5, zapDur: 0.08, zapGain: 0.12,
      jitterCents: 40, jitterGain: 0.1
    },

    /**
     * Hostile took a hit but is still flying. Must not sound like a kill.
     *
     * This plays on EVERY hit, which under sustained fire is several times a
     * second, so it is the last sound that should live at 2.6 kHz. The tick
     * band comes down to 1500 Hz and widens from Q 3 to Q 2, which takes the
     * whistle out of it; with the lower gain it carries about 2.5 dB less
     * power than it did. The pip was a bare square with nothing after it at
     * all (harmonics at 2.7, 4.5 and 6.3 kHz at full strength). It is a
     * triangle now, at the same gain, which is 4 dB less fundamental and
     * next to nothing above it.
     */
    foeHit: {
      /* A spark off the plate, above the tick. */
      sparkHz: 4200, sparkDur: 0.03, sparkGain: 0.1,
      tickHz: 1500, tickQ: 2, tickDur: 0.05, tickGain: 0.16,
      pipHz: 900, pipDrop: 620, pipDur: 0.06, pipGain: 0.13,
      jitterCents: 45, jitterGain: 0.12,
      cooldown: 0.035
    },

    /** Hostile destroyed. Screech down plus a soft explosion. */
    foeDie: {
      /* Bits of her, after the boom. */
      grains: 4, grainSpan: 0.28, grainHz: 2600, grainSpread: 1.6, grainQ: 1.4, grainDur: 0.05, grainGain: 0.14, grainScatter: 0.3,
      wet: 0.3,
      screechHz: 1000, screechDrop: 130, screechDur: 0.3, screechQ: 5, screechGain: 0.13,
      /** A grabber goes down lower and dirtier than a stinger. */
      grabberScale: 0.7,
      boomHz: 900, boomDrop: 160, boomDur: 0.42, boomGain: 0.24,
      /**
       * The thump is a sine falling from 120 to 45 Hz, which a phone cannot
       * reproduce at all, so `over*` is the same fall three times higher
       * (360 to 135 Hz) and much quieter. See `damage` for the rule: what the
       * overtone adds is taken off the thump, so the two together peak
       * exactly where the thump alone used to (0.155 + 0.045 = 0.2).
       */
      thumpHz: 120, thumpDrop: 45, thumpDur: 0.28, thumpGain: 0.155,
      overMul: 3, overGain: 0.045,
      /** No two kills quite alike. Cents on the screech and thump, and level. */
      jitterCents: 35, jitterGain: 0.1,
      cooldown: 0.045
    },

    /** Hostile arriving. Rising screech. */
    /**
     * A hostile winding up a shot: a stinger its bolt, a barge its salvo.
     *
     * The audible half of the telegraph, and the half that works when the
     * thing about to shoot you is not on screen. A rising whine, because a
     * pitch climbing toward a point is the one sound shape everybody already
     * reads as "something is about to happen". It runs for the whole wind up,
     * so it stops exactly when the bolt leaves.
     *
     * IT ALSO GETS LOUDER AS IT RISES, which it did not. It used to be a
     * pluck like everything else, loudest in its first few milliseconds and
     * 20 dB down a third of the way in, so the one warning the player gets
     * had faded out long before the thing it warns of. And it was a sawtooth
     * heard through a slot fixed at 1900 Hz with a Q of 9, which passed only
     * whichever harmonic happened to be crossing the slot: under 0.005 at
     * its loudest, some 30 dB below the engine bed it had to be heard over.
     *
     * Now the band rides the note at `bpMul` times its pitch, so the
     * fundamental is what you hear for the whole climb, with the second
     * harmonic 13 dB under it for a reedy edge and nothing much above. Q 3 is
     * wide enough not to whistle. It starts at `swellFrom` of its level and
     * climbs 10 dB to the full `gain` at the instant of the shot. About 0.45
     * of the gain survives the band, so 0.14 here is 0.06 in the mix at the
     * top of the swell, ending at 1250 Hz: plainly there on a phone, level
     * with the bolt it announces, and with almost nothing in the 2 to 5 kHz
     * band that makes a sound shrill.
     *
     * `dur` is only the fallback for a payload with no `seconds`, and mirrors
     * the stinger's wind up. `bargeScale` drops the whole whine for a
     * barge, which is lower than a drifter in everything else it does.
     */
    foeAim: {
      hz: 300, rise: 1250, dur: 0.8, bpMul: 1.2, bpQ: 3, gain: 0.14,
      attack: 0.03, swellFrom: 0.3, bargeScale: 0.7,
      cooldown: 0.12
    },
    foeSpawn: {
      /* The same fault as the bolt: its filter sat at 1500 Hz and its note never got there. The filter rides `bpMul` times the note now. */
      hz: 220, rise: 780, glide: 0.18, dur: 0.22, bpMul: 2, bpQ: 2.5, gain: 0.24,
      /** A cluster climbs in pitch, so a wave reads as a swarm not a stutter. */
      streakStep: 1.12, streakMax: 4, streakResetAfter: 1.2,
      cooldown: 0.16
    },

    /** Hostile got past. Quiet, receding, no drama. */
    foeEscape: {
      hz: 1400, drop: 300, dur: 0.5, gain: 0.05, cooldown: 0.3,
      /** Something that big leaving has to sound like something leaving. */
      bargeHz: 500, bargeDrop: 90, bargeDur: 1.3, bargeGain: 0.09,
      bargeToneHz: 120, bargeToneDrop: 48, bargeToneDur: 1.1, bargeToneGain: 0.1
    },

    /**
     * Ore shatter. Pitch is the ore's own note, so a child learns the three
     * by ear. Ferrite is a dull iron crunch, cobalt sits in the middle, and
     * aetherite is bright and rings on.
     */
    ore: {
      /* Stone does not only ring, it comes apart: bits of it, landing after the crack. Only on a break worth the voices. */
      debris: { from: 0.5, count: 3, span: 0.17, spread: 1.6, q: 1.6, dur: 0.05, gain: 0.16, scatter: 0.25 },
      wet: 0.14,
      /**
       * Keyed by ore id, and deliberately in its own object so the lookup can
       * be an own-property check. A bare `ORE[key] || fallback` on an object
       * literal is a prototype chain lookup: 'constructor', 'toString' and
       * '__proto__' all return something truthy, the fallback never fires and
       * every derived number comes out NaN.
       *
       * The notes are G3, D4 and A4: a stack of fifths, as 190/285/430 very
       * nearly was, moved a few percent onto the key (see `AUDIO.key`).
       * `degree` is where each note sits in that scale, counting G as 0, so
       * the run of pips below can climb from it and stay in key.
       */
      byType: {
        ferrite:   { hz: 196, degree: 0, ring: 0.16, noiseHz: 900,  noiseQ: 1.1, tone: 0.55 },
        cobalt:    { hz: 294, degree: 3, ring: 0.24, noiseHz: 1500, noiseQ: 1.4, tone: 0.75 },
        aetherite: { hz: 440, degree: 1, ring: 0.42, noiseHz: 2300, noiseQ: 1.8, tone: 0.95 }
      },
      /** Fallback for an ore type that did not exist when this was written. B3. */
      fallback:  { hz: 247, degree: 2, ring: 0.22, noiseHz: 1400, noiseQ: 1.3, tone: 0.7 },
      /**
       * A RUN OF ORE CLIMBS. Mined inside `runResetAfter` seconds of the last
       * one, each "got it" pip starts one note further up the scale than the
       * one before, to a ceiling of `runMax` notes, which is an octave. The
       * shatter itself stays on the ore's own note, because that note is how
       * a child tells the three apart; only the pip moves. Working a seam
       * used to be the same sound over and over, and now says it is going well.
       */
      runMax: 5, runResetAfter: 1.4,
      /**
       * And no two shatters are quite alike. Far less detune than the gun
       * gets, because here the pitch means something.
       */
      jitterCents: 12, jitterGain: 0.1,
      /** Where the crack sweeps to, as a fraction of where it started. */
      crackSweep: 0.45,
      /**
       * The gun on a chunk: the same crack of stone, with no rising pip after it,
       * because the pip is the sound of ore coming aboard and the gun gathers
       * none. A chip for each slug that lands and a fuller break when it goes.
       */
      gunChipScale: 0.3,
      gunShatterScale: 0.65,
      /** Each partial rings shorter than the one below it, by this much. */
      partialDecay: 0.22,
      /** Inharmonic ratios. These are what make it a shard and not a note. */
      partials: [1, 1.58, 2.41],
      partialGains: [1, 0.5, 0.28],
      crackDur: 0.09,
      crackGain: 0.2,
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
      /* The first thing a hit says, and the part of it a small speaker can play: a crack well above the thud. */
      crackHz: 2100, crackDur: 0.06, crackHold: 0.005, crackGain: 0.13, wet: 0.18,
      /**
       * THE OVERTONE RULE, used here and on every other cue built on a sub
       * bass sine (the wave landing, the barge's horn, the ledger stamp, a
       * drifter's thump).
       *
       * A sine falling from 90 to 38 Hz is the whole weight of a hit on
       * headphones and is simply not there on a phone or a laptop, whose
       * speakers have given up by 200 Hz. So each of these gets a quiet
       * second voice a whole number of times higher, a triangle, following
       * the same fall. Here that is four times: 360 down to 152 Hz, inside
       * the 150 to 400 Hz that small speakers do have. Because it is an exact
       * multiple it reads as part of the same thud and not as a second note,
       * and an ear handed the overtones of a low note will supply the low
       * note itself.
       *
       * What the overtone adds is TAKEN OFF the sub (0.3 became 0.245 +
       * 0.055), so the two together peak exactly where the sub alone did and
       * the limiter sees nothing new. On headphones the thud is 1.8 dB
       * lighter, which is the price.
       */
      thudHz: 90, thudDrop: 38, thudDur: 0.3, thudGain: 0.245, thudAttack: 0.002,
      overMul: 4, overGain: 0.055,
      bedHz: 500, bedDur: 0.2, bedGain: 0.12,
      /**
       * Louder for a bigger hit, but only within these bounds.
       *
       * `refAmount` is the blow that plays at normal volume, so it has to sit
       * in the middle of the range damage actually comes in. On the plate
       * scale that range is one to three, and this was left at ten: every
       * blow in the game divided down to 0.1 to 0.3, every one clamped to
       * gainMin, and a ram sounded exactly like a graze.
       */
      refAmount: 2, gainMin: 0.7, gainMax: 1.25,
      duck: 0.3, duckHold: 0.1,
      cooldown: 0.05,
      rock:  { hz: 700, q: 0.8, dur: 0.28, gain: 0.16 },
      /**
       * A chunk that hit inside the grace window does no damage, so it gets a
       * bare clang off the plating: something happened, it just cost nothing.
       */
      gracedDurMul: 0.5, gracedGainMul: 0.4,
      bolt:  { hz: 620, drop: 180, dur: 0.12, gain: 0.1, bpHz: 900, bpQ: 4 },
      ram:   { hz: 340, ratio: 2.76, index: 4, dur: 0.7, gain: 0.12 },
      grab:  { hz: 160, drop: 120, dur: 0.09, gain: 0.12, lowpassHz: 800 },
      /**
       * A plate gone to the deep. Nothing hit her, so there is no thud and no
       * gravel: a rivet lets go, tock, and the plate rings as it leaves.
       */
      plate: { hz: 210, drop: 120, dur: 0.12, gain: 0.2, ringHz: 415, ringRatio: 1.83, ringIndex: 3, ringDur: 0.8, ringGain: 0.11, ringDelay: 0.13 }
    },

    /**
     * Hull is getting low. Fires once per leg, on the way down only.
     *
     * It was three bright square bips on G5, and the trouble with that was not
     * the tuning. One static oscillator at one pitch with a flat envelope is
     * what a microwave does, and it sat in the same register as the klaxon,
     * so the two warnings a pilot most needs to tell apart were cousins.
     *
     * Now it is the klaxon's opposite in every way that can be counted.
     * LOWER: B3 falling to G3 (247 and 196 Hz) where the klaxon is 415 and
     * 293. SLOWER: a pulse every 0.66 seconds against the klaxon's 0.46.
     * SOFTER: each pulse takes 80 ms to arrive where a klaxon note takes 20
     * and scoops into its pitch. And STEADY: no vibrato and no scoop, two
     * falling pairs of the same two notes, like something tolling. The notes
     * are in the key (the klaxon is not), and a falling major third is the
     * least alarming interval there is, which is the point: this one does
     * not shout, it tells you.
     *
     * Each pulse is a sawtooth behind a lowpass at 800 Hz, so its second to
     * fourth harmonics (roughly 400 to 1000 Hz) are what a phone plays of it,
     * with one more sawtooth 8 cents sharp at `unisonGain` of its level. Two
     * voices that close beat about once a second, which is the slow throb
     * under the tone; kept shallow (the pair swings between 0.48 and 1 of
     * its peak) so no pulse can land in a hole. `over*` is the overtone rule
     * from `damage`: the same note an octave up, a quiet triangle, because
     * even with its harmonics a 196 Hz note is thin on a small speaker.
     *
     * The peak is higher than the old bips had (0.11 + 0.035 against 0.08),
     * and still well under the 0.2 a one shot is allowed: most of a low
     * note's level is in a fundamental that small speakers throw away, and
     * this is the sound that says the run is about to end. It ducks the bed
     * a little for its length, as the other sounds that matter do.
     */
    hullAlarm: {
      at: 0.25,
      hzHigh: 247, hzLow: 196,
      /** Which note each pulse uses. Two falling pairs. */
      pattern: [1, 0, 1, 0],
      dur: 0.5, hold: 0.26, attack: 0.08, gap: 0.16,
      unison: [8], unisonGain: 0.35,
      lowpassHz: 800, lowpassQ: 0.7,
      gain: 0.11, overMul: 2, overGain: 0.035,
      /** Held back so it lands after the hit, not on top of it. */
      delay: 0.35,
      duck: 0.3
    },

    /**
     * Repairs. Warm, and quiet enough to be a nice surprise.
     * G4 B4 D5, the home chord of the key. It was A major, a tone away from
     * everything else that rings.
     */
    /** Getting into a wind, and being let go by it: a rush of air, up and then down. */
    windIn: { hz: 240, to: 1500, q: 0.8, dur: 1.5, gain: 0.09, attack: 0.05, swell: 0.12, cooldown: 1 },
    windOut: { hz: 900, to: 200, q: 0.8, dur: 1.1, gain: 0.08, attack: 0.08, cooldown: 1 },
    /** Into drifter country: one low pair of notes, leaned on. */
    countryIn: { hz: 98, second: 1.0595, dur: 2, attack: 0.5, hold: 0.6, gain: 0.08, lowpassHz: 520, overGain: 0.03, cooldown: 2 },
    /**
     * THE HULL UNDER PRESSURE. A groan is a bowed plank: a rough note through a
     * narrow band that sags or climbs as it gives, with a few dry ticks in it
     * where it slips. No two alike. `slow` and `fast` are the seconds between
     * them at the top of the deep and at the bottom.
     */
    creak: {
      hzLow: 62, hzHigh: 118, bend: 0.22, dur: 0.55, durMore: 0.6, gain: 0.3, gainMore: 0.22,
      bandHz: 430, bandQ: 3.5, vibHz: 13, vibCents: 60,
      ticks: 3, ticksMore: 3, tickHz: 1300, tickQ: 5, tickDur: 0.035, tickGain: 0.12,
      slow: 4.2, fast: 0.9, scatter: 0.5
    },
    heal: { notes: [392, 494, 587], dur: 0.18, gap: 0.09, gain: 0.07 },

    /**
     * Run aborted. There is no hard fail in this game, so this is a heavy
     * sigh and a turn for home, not a death.
     *
     * `groanHold` keeps the groan at its level for the first part of the
     * fall, so it is a groan and not a thump with a pitch bend nobody hears:
     * as a pluck it had lost 20 dB by the time it had fallen from 200 Hz to
     * 125. The gain is a little lower to pay for the length.
     */
    abort: {
      groanHz: 200, groanDrop: 42, groanDur: 1.2, groanLowpassHz: 500, groanGain: 0.17,
      groanHold: 0.45,
      boomHz: 400, boomDur: 0.9, boomGain: 0.22,
      bellHz: 180, bellRatio: 1.41, bellIndex: 2, bellDur: 1.6, bellDelay: 0.9,
      bellGain: 0.1, groanLowpassQ: 1,
      duck: 0.6, duckHold: 1
    },

    /**
     * Wave klaxon. Two alternating tones, the shape every child already reads
     * as an alarm. Lowpassed hard so it is urgent without being piercing.
     *
     * The two tones are a tritone apart and in no key, on purpose. See
     * `AUDIO.key`: this is the one sound that is supposed to clash.
     *
     * WHY IT SOUNDED CHEAP, AND WHAT A HORN HAS THAT IT DID NOT. Each blast
     * was one oscillator, at one pitch, switched on, held flat and switched
     * off. Nothing about it moved, and a real horn is all movement: it takes
     * a moment to speak and comes UP to its note as it does, it brightens as
     * the pressure builds, it is more than one reed and they are never quite
     * in tune, and it wavers while it is held. Each of those is a line below
     * and none of them is louder than what was there.
     *
     * It is also a rarer and bigger event than it was. The warning is four
     * seconds ahead of the wave now and there are at most two waves a leg, so
     * it is two falling pairs with a breath between them, HEE-haw, HEE-haw,
     * two seconds in all, where it was three stabs in one.
     */
    klaxon: {
      hzHigh: 415, hzLow: 293,
      /**
       * Which tone each blast uses, how many blasts make a phrase, and the
       * extra silence between phrases. High then low, twice: a falling pair
       * is a call, and three the same in a row was a stutter.
       */
      pattern: [1, 0, 1, 0], phrase: 2, rest: 0.26,
      /**
       * `hold` is how long each blast stays at full level before it falls
       * away. Without it a blast was a pluck, 20 dB down after a tenth of a
       * second, and a klaxon is a sustained note that stops. Held for 0.28
       * the blast is level for three quarters of its length and takes the
       * last 100 ms to die. `attack` is 20 ms where it was 12: with the
       * filter opening underneath it (see `bloom`) the note speaks rather
       * than switches on.
       */
      blast: 0.4, hold: 0.28, gap: 0.06, attack: 0.02,
      /**
       * THE WHOOP. Each note starts three semitones flat (0.84 of its pitch)
       * and is on the note 70 ms later. Short enough that the note is still
       * heard as the note, long enough to be heard as arriving.
       */
      scoopFrom: 0.84, scoop: 0.07,
      /** Each blast droops at the end, like real air running out. */
      droop: 0.97,
      /**
       * BODY. Two more sawtooths either side of the note, 7 cents flat and 9
       * sharp, each at `unisonGain` of the middle one. That close they do not
       * sound as three notes, they beat: about 1.7 and 2.2 times a second on
       * the high tone, uneven on purpose so the two beats never fall in step.
       * It is the difference between one thin line and a horn with some
       * width to it. tone() divides the three down so that all of them in
       * phase is exactly `gain`, so this adds no peak. It costs the note
       * about 4 dB of AVERAGE level against one oscillator at that peak,
       * which is the honest price of the instruction to leave the peak alone.
       */
      unison: [-7, 9], unisonGain: 0.4,
      /**
       * And it wavers: 5.5 times a second, 10 cents either way, fading in
       * over the first 0.16 s so the scoop is not smeared by it.
       */
      vibHz: 5.5, vibCents: 10, vibIn: 0.16,
      /**
       * THE BLOOM. The lowpass starts at 380 Hz, under the high tone's own
       * fundamental, and opens to `lowpassHz` in 90 ms. So a note begins as
       * a dull push and brightens into itself, the way a horn does as the
       * air gets going, and there is no edge at the start to click.
       */
      bloomHz: 380, bloom: 0.09,
      /**
       * A roll off, not a resonance. Q must stay at or under 0.71: at Q 3 a
       * lowpass puts a +9.5 dB peak AT the cutoff, and 1250 Hz is exactly the
       * third harmonic of the high blast, so the "hard lowpass" was in fact
       * amplifying the single most piercing partial in the sound.
       */
      lowpassHz: 950, lowpassQ: 0.7,
      /**
       * 0.17, down from 0.2. The peak the limiter sees is lower than it was,
       * but a blast that holds carries several times the energy of a pluck
       * at the same peak and is heard as louder, so some of that is handed
       * back. It is still the loudest thing in the room, as it is allowed to be.
       *
       * Unchanged by the rebuild, and so is the worst case: the horn at
       * `gain` plus the octave below at `subGain` of it, 0.17 + 0.068.
       *
       * The octave below is a SQUARE, and that is what a small speaker hears
       * of it. A phone cannot play 207 or 146 Hz, but a square's odd
       * harmonics run 3, 5, 7 times up at a third, a fifth and a seventh of
       * its level, which puts 440 to 1000 Hz of it through the filter. It
       * scoops and droops with the horn and takes no part in the wavering.
       */
      gain: 0.17, subGain: 0.4, subLowpassQ: 1,
      duck: 0.45,
      /** Longer than the klaxon itself, so it can never be laid over itself. */
      cooldown: 2.5
    },

    /**
     * Wave landing, when the klaxon already sounded the warning.
     *
     * A 55 Hz sine and a band of noise under 200 Hz: on a phone that is
     * silence, and the moment a wave arrives did not exist. `over*` is the
     * overtone rule from `damage`: four times up is 220 Hz, an A, at 0.04,
     * with the sine brought down from 0.16 to 0.12 to pay for it.
     */
    waveStart: {
      hz: 55, dur: 0.7, gain: 0.12, attack: 0.02,
      overMul: 4, overGain: 0.04,
      noiseHz: 200, noiseDur: 0.8, noiseGain: 0.1, noiseAttack: 0.03
    },

    /** Wave cleared. Rising bells, longer and fuller for the last one. */
    waveClear: {
      notes: [523, 659, 784], lastNote: 1046,
      ratio: 1.41, index: 3, dur: 0.9, lastDur: 1.4, gap: 0.11, gain: 0.11
    },

    /**
     * Cast off. A ship's horn: low, warm, and nothing like the klaxon.
     *
     * G2 and the D above it, the bottom of the key. `hold` keeps it sounding
     * for 0.38 of its 0.7 seconds and gives it the last quarter second to
     * fall away: a horn is a note somebody leans on, and as a pluck it was a
     * thud. The gain comes down from 0.22 to pay for the length.
     */
    legStart: {
      hz: 98, fifthMul: 1.5, fifthGain: 0.45, dur: 0.7, hold: 0.38, attack: 0.05,
      lowpassHz: 600, lowpassQ: 1, gain: 0.18,
      duck: 0.3
    },

    /** The dock is in sight. A bell heard across open sky. */
    dockApproach: {
      hz: 392, ratio: 1.41, index: 2, dur: 2.2, lowpassHz: 2000, gain: 0.08,
      cooldown: 2
    },

    /**
     * Moored. The payoff sound of the whole loop, so it gets a real bell:
     * an FM pair on an inharmonic ratio, struck twice, over a low body.
     */
    dockMoor: {
      /**
       * Index 3.5 rather than 6. A modulation index that high is clangorous
       * on its own, and this bell has to sit next to the delivery bells.
       */
      hz: 587, ratio: 1.41, index: 3.5, indexDecay: 0.35, dur: 2.6, gain: 0.2,
      strike2Delay: 0.42, strike2Index: 2.5, strike2Gain: 0.14,
      bodyHz: 147, bodyDur: 2, bodyGain: 0.08,
      clankHz: 1800, clankQ: 2, clankDur: 0.12, clankDelay: 0.05, clankGain: 0.1,
      bodyAttack: 0.01,
      duck: 0.4, duckHold: 0.5,
      /**
       * `deliver`, `leg:end` and `dock:moor` all land in the same frame at
       * arrival. Getting paid comes first and the mooring bell follows it,
       * because two sets of FM bells in one instant is a chord nobody chose.
       */
      afterDeliverDelay: 0.55,
      /** Do not ring the same bell twice, whatever fires. */
      cooldown: 2,
      /** If nothing moored us, leg:end rings it anyway after this long. */
      fallbackWindow: 4
    },

    /**
     * Paid. Two bright bells, a shimmer of coin, and the stamp of the ledger.
     *
     * THE BRIGHT BELLS (here, `sell`, `buy` and the tutorial reward) all use
     * a modulator at 3.5 times the note, which puts the strike's first pair
     * of partials at 2.5 and 4.5 times the note. On these notes that is 1.6 to
     * 4.7 kHz, right across the most sensitive part of the ear's range. That is what makes
     * them bright, so the ratio stays; what changes is how hard they are
     * struck. `index` 3 put those partials 6.5 dB under the note. At 1.6
     * they are 12.6 dB under: the same bell, hit with a softer hammer.
     *
     * The shimmer was a band of noise centred on 3.8 kHz. It comes down to
     * 2.6 kHz and loses a quarter of its gain, about 4 dB less in all (the
     * band narrows as it drops).
     *
     * `stampOver*` is the overtone rule from `damage`: the stamp is a sine
     * falling from 110 to 55 Hz, and three times up is 330 to 165 Hz. The
     * stamp gives up what the overtone takes (0.14 became 0.105 + 0.035).
     */
    deliver: {
      notes: [784, 1046], ratio: 3.5, index: 1.6,
      durs: [0.6, 0.9], gains: [0.16, 0.14], gap: 0.1,
      shimmerHz: 2600, shimmerQ: 2.5, shimmerDur: 0.25, shimmerGain: 0.045,
      stampHz: 110, stampDrop: 55, stampDur: 0.3, stampGain: 0.105,
      stampOverMul: 3, stampOverGain: 0.035,
      duck: 0.35, duckHold: 0.3
    },

    /* ---------- deck and menus ---------- */

    /** The click is on D5, in the key with everything else that has a pitch. */
    click:  { hz: 587, dur: 0.05, gain: 0.05, tickHz: 2000, tickQ: 2, tickDur: 0.02, tickGain: 0.05, cooldown: 0.03 },
    deny:   { hz: 150, dur: 0.08, gap: 0.1, lowpassHz: 700, gain: 0.12, cooldown: 0.2 },
    craft:  {
      clankHz: 1200, clankQ: 1.5, clankDur: 0.1, clankGain: 0.12,
      steamHz: 2600, steamDrop: 900, steamQ: 0.8, steamDur: 0.5, steamGain: 0.07, steamAttack: 0.03,
      pipHz: 440, pipRise: 660, pipDur: 0.2, pipDelay: 0.1, pipGain: 0.08
    },
    job:    {
      thunkHz: 160, thunkDrop: 80, thunkDur: 0.14, thunkGain: 0.18,
      bedHz: 900, bedDur: 0.09, bedGain: 0.1,
      pipHz: 660, pipRatio: 1.41, pipIndex: 2, pipDur: 0.5, pipDelay: 0.08, pipGain: 0.1
    },
    /**
     * The pips are G4 B4 D5, where they were 400/500/620, three numbers on no
     * scale at all. The bell is struck more softly; see `deliver`.
     */
    buy:    {
      pips: [392, 494, 587], pipDur: 0.05, pipGap: 0.05, pipGain: 0.07, pipLowpassHz: 2600,
      bellHz: 880, bellRatio: 3.5, bellIndex: 1.6, bellDur: 0.5, bellDelay: 0.16, bellGain: 0.12
    },
    /** Swapping the camera. A physical clunk, because it is a real lever. */
    view:   { hz: 220, drop: 140, dur: 0.08, gain: 0.1, bedHz: 1400, bedDur: 0.05, bedGain: 0.06, cooldown: 0.12 },

    /* ---------- the grabber ---------- */

    /** Wind up. A rising servo whir that says "shoot me, quickly". */
    latch: {
      clankHz: 900, clankQ: 1.5, clankDur: 0.09, clankGain: 0.13,
      /**
       * Q at or under 0.71 again. A peak here turns the whir into a whistle.
       *
       * `windup` is only the fallback. The whir climbs over the `seconds`
       * the latch event carries, so that it arrives at the top as the grab
       * lands; held to a fixed 0.9 it stopped rising and sat there for the
       * last part of any wind up longer than that, which is the opposite of
       * a countdown.
       */
      hz: 110, rise: 300, windup: 0.9, lowpassHz: 1400, lowpassQ: 0.7,
      /**
       * Triangle, not square. A square tremolo has strong odd harmonics whose
       * sidebands land either side of the whir and make it a buzzsaw, which
       * is a lot to put on a child for a second at a time.
       */
      tremoloHz: 22, tremoloType: 'triangle', tremoloDepth: 0.45, gain: 0.15,
      /** Hard stop, in case nothing ever tells us the wind up finished. */
      maxHold: 4
    },

    /** It got something. Nasty, downward, unmistakably a loss. */
    steal: {
      slurpHz: 420, slurpDrop: 90, slurpDur: 0.35, slurpLowpassHz: 900,
      slurpLowpassQ: 1, slurpGain: 0.16,
      clunkHz: 140, clunkDrop: 60, clunkDur: 0.25, clunkGain: 0.2,
      duck: 0.35, duckHold: 0.2,
      /**
       * A grab that found an empty hold. The screen says "drifter found
       * nothing", so the sound must not say a loss: a hollow clank on an
       * empty hold, and the damage event carries the ouch.
       */
      empty: {
        clankHz: 620, clankQ: 1.6, clankDur: 0.14, clankGain: 0.13,
        hollowHz: 220, hollowDrop: 165, hollowDur: 0.22, hollowGain: 0.1,
        lowpassHz: 1200
      }
    },

    /** Shot off in time. Bright, rising, a save. */
    shakeoff: {
      clangHz: 700, clangRatio: 2.76, clangIndex: 5, clangDur: 0.7, clangGain: 0.16,
      pipHz: 520, pipRise: 880, pipDur: 0.18, pipDelay: 0.06, pipGain: 0.1
    },

    /**
     * The barge. Everything about it is bigger, lower and slower than a
     * drifter, including the sound of shooting its armour and missing.
     */
    barge: {
      /* What a barge going up is made of besides its fall: wreckage that goes on landing for a second, and a second blow. */
      dieGrains: 9, dieGrainSpan: 1.1, dieGrainHz: 1700, dieGrainSpread: 1.9, dieGrainQ: 1.2, dieGrainDur: 0.06, dieGrainGain: 0.13,
      dieSecondDelay: 0.22, dieSecondGain: 0.6, dieSecondHz: 0.7, dieSecondDur: 0.7, dieGrainScatter: 0.4, dieWet: 0.5,
      /**
       * The foghorn. `spawnHold` keeps it at level for 0.75 of its 1.4
       * seconds, because a foghorn that is a pluck is a drum. The gain comes
       * down from 0.22 to pay for the length.
       *
       * `spawnOver*` is the overtone rule from `damage`. The horn is a
       * lowpassed sawtooth, so unlike the pure sines it already has harmonics
       * up to 500 Hz, but they fall away as 1/n and the fourth is 12 dB under
       * the note. A quiet triangle four times up, 280 falling to 184 Hz,
       * makes sure of the band a laptop can actually reproduce. With the
       * lower horn gain the three voices together peak under where the two
       * used to (0.18 + 0.09 + 0.04 against 0.22 + 0.11).
       */
      spawnHz: 70, spawnDrop: 46, spawnDur: 1.4, spawnLowpassHz: 500, spawnGain: 0.18,
      spawnHold: 0.75, spawnOverMul: 4, spawnOverGain: 0.04,
      /** The overtone comes in as slowly as the horn's two voices do. */
      spawnAttack: 0.08,
      /** An octave under the horn, for the weight a phone speaker cannot do. */
      spawnSubMul: 0.5, spawnSubGain: 0.5, spawnCooldown: 4, dieCooldown: 2,
      /** A barge shell is fat, so it gets a roll off of its own. */
      shellLowpassHz: 1100, shellLowpassQ: 1,
      /** Armour. A dead clang that says plainly that nothing happened. */
      blockHz: 260, blockQ: 2.5, blockDur: 0.12, blockGain: 0.14,
      blockPipHz: 300, blockPipDrop: 220, blockPipDur: 0.09, blockPipGain: 0.09,
      blockPipLowpassHz: 700,
      /** The drive pod. A real hit, and it rings. */
      weakHz: 520, weakRatio: 1.41, weakIndex: 4, weakDur: 0.5, weakGain: 0.15,
      /** Going down. Long, low and worth the trouble. */
      dieHz: 700, dieDrop: 80, dieDur: 1.6, dieGain: 0.26,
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
      upHz: 330, upRise: 660, upDur: 0.28, upGain: 0.1,
      duck: 0.3, duckHold: 0.25
    },

    /** Repairs made in flight. Steam, a spanner, and the hull coming back. */
    patch: {
      hissHz: 1800, hissDrop: 500, hissQ: 0.8, hissDur: 0.45, hissGain: 0.09, hissAttack: 0.03,
      clankHz: 800, clankQ: 1.5, clankDur: 0.09, clankGain: 0.1
    },

    /**
     * Ore lined up to hit us. Said once a leg, so it teaches and then stops.
     *
     * Of the three warnings this is the smallest news, a chunk that will hit
     * if nothing is done, so it is the one that must cost least to hear and
     * least to hear again (the flight code says it once a leg today; the
     * gate here would let it be said every three seconds, and it has to be
     * bearable at that rate too). It was two held square beeps, which is the
     * most insistent shape a short sound can have. It is now a double tock:
     * a triangle that starts on E5 and falls an octave to E4 inside 50 ms,
     * on the plain plucked envelope, and then the same again
     * quieter (`echo` of the level) like the return of a sonar ping. A fast
     * fall in pitch is what makes a sound a knock and not a note, and a
     * knock is over before it can annoy. Both ends of the fall are in the
     * key. `jitter*` are the gun's trick, so that the tenth one of a leg is
     * not the first one again.
     *
     * Far less energy than the beeps had at about the same peak (0.1 against
     * 0.085, plucked where they were held), which is the intent.
     */
    rockNear: {
      hz: 659, drop: 330, glide: 0.05, dur: 0.11, attack: 0.004,
      gap: 0.15, reps: 2, echo: 0.55, gain: 0.1,
      jitterCents: 15, jitterGain: 0.1,
      cooldown: 3
    },

    /**
     * THE MINING BEAM. A voice that lasts as long as the beam is held.
     *
     * A soft hum and not a buzz: two triangles and a sine, nothing with an
     * edge, and no filter because there is nothing to filter off. It is the
     * one sound in the game the player makes for minutes at a time, so its
     * whole job is to carry information quietly, and it has three things to
     * say.
     *
     * ON AND TOUCHING NOTHING: `idleHz`, G3, at `idleGain`. Barely there.
     *
     * ON A CHUNK AND CUTTING: it steps up to `cutHz`, D4, and from there the
     * pitch CLIMBS with the cut, `climbOctaves` across the whole of it, so
     * it arrives on D5 as the chunk gives. The level climbs with it, from
     * `cutGain` by another `cutSwell`. A pilot can hear how far through a
     * chunk they are without looking at it, and can hear the difference
     * between a small chunk (a quick rise) and a big one (a slow one).
     *
     * ON A CHUNK WITH NO ROOM ABOARD: down to `fullHz`, D3, below where it
     * idles. Lower than doing nothing is the plainest way to say that
     * holding the beam here is achieving less than nothing.
     *
     * The three voices: the note (`mix`), the same note `shimmerCents`
     * sharp at `shimmerMix`, and a sine `partialMul` times up at
     * `partialMix`. The sharp one beats against the note, slowly at idle
     * (0.8 a second) and faster as the pitch climbs (2.4 a second at the
     * top), which is the faint electrical flutter and a second way to hear
     * the cut advancing; it is shallow, the pair swings about 5 dB. The
     * octave is there for small speakers, which have little to say at 196
     * or 294 Hz. The three shares add up to 1, so the gains above are the
     * peak of the whole voice.
     *
     * WHEN THE CHUNK GIVES the shatter and its pip belong to the ore, and
     * the hum must not sing over them from an octave above the note it has
     * just reached. It steps back to `mineDuck` of its level for `mineHush`
     * seconds, and by the time it returns it has fallen back to idle.
     *
     * `glide` and `levelGlide` are the time constants it moves with. The
     * ticker reads the beam every 60 ms and a small chunk is cut in under
     * half a second, so these are short: long enough to turn seven steps
     * into a slide, short enough not to arrive late. `release` and `tail`
     * are the time constant of its fade when the beam is let go and how
     * long after that its oscillators are stopped. `maxHold` is the hard
     * stop if nothing ever says the beam went off, and the length of time
     * its three sources are booked against the voice budget (they are handed
     * back the moment it stops).
     */
    beam: {
      idleHz: 196, idleGain: 0.03,
      cutHz: 294, climbOctaves: 1, cutGain: 0.05, cutSwell: 0.03,
      fullHz: 147, fullGain: 0.035,
      mix: 0.55, shimmerCents: 7, shimmerMix: 0.15, partialMul: 2, partialMix: 0.3,
      mineDuck: 0.2, mineHush: 0.3,
      glide: 0.05, levelGlide: 0.04, release: 0.03, tail: 0.2,
      epsilonHz: 0.5, epsilonGain: 0.001,
      maxHold: 90
    },

    /**
     * Sold on the deck. Coin, and no ceremony.
     * E5 to A5, both in the key. A softer strike and a lower, quieter
     * shimmer, for the reasons given at `deliver`.
     */
    sell: {
      notes: [659, 880], ratio: 3.5, index: 1.6, dur: 0.45, gap: 0.08, gain: 0.12,
      shimmerHz: 2400, shimmerQ: 2.5, shimmerDur: 0.2, shimmerGain: 0.038
    },

    /** Tutorial beats. Warm, small, and easy to stop noticing. */
    tutorial: {
      stepHz: 587, stepRatio: 1.41, stepIndex: 2, stepDur: 0.6, stepGain: 0.09,
      stepCooldown: 0.4,
      /** E5 to A5, in the key. Struck more softly; see `deliver`. */
      rewardNotes: [659, 880], rewardRatio: 3.5, rewardIndex: 1.6,
      rewardDur: 0.7, rewardGap: 0.1, rewardGain: 0.11,
      doneNotes: [523, 659, 784, 1046], doneRatio: 1.41, doneIndex: 3,
      doneDur: 1.1, doneGap: 0.12, doneGain: 0.12
    }
  }
};


/* ============================================================
   THE DESTINATION MARKER
   ============================================================ */

/**
 * The marks hanging out in the sky where the docks actually are: a bright one
 * on the dock she is steering for, and small pale ones on the others.
 *
 * Distances are world units. `holdAt` is the only slightly odd one: a dock can
 * be thousands of units away, which is far beyond the fog and would render as
 * nothing, so a mark is pinned at this range along the true line to it until
 * the real distance falls inside that, and then closes honestly.
 *
 * SIZES ARE IN PIXELS, on a window `screen` high, and grow and shrink with the
 * window. They were in world units, and the name came out five pixels tall.
 */
export const WAYPOINT = {
  holdAt: 240,
  screen: 800,
  /** and never shrunk or grown past these, however odd the window */
  scaleMin: 0.8,
  scaleMax: 1.7,

  /** the ring on the dock she is bound for */
  ringSize: 40,
  /** which is gone by here, and whole from here: a dock can be seen from about 1,300 */
  ringGone: 1000,
  ringWhole: 1300,
  /** the brackets round it, pixels, and how fast they open as it comes nearer: pixels times units */
  bracketsFar: 92,
  frame: 44000,
  labelWidth: 300,
  labelDrop: 4,
  /** higher over the middle of the glass than this, pixels, the name goes underneath */
  labelTop: 120,
  /** the chevrons that say it is above her or below */
  chevronSize: 26,
  pulseRate: 2.2,
  pulseAmp: 0.06,

  /**
   * As the dock itself comes up out of the murk the name is on the building
   * and the mark backs away from in front of it.
   */
  fadeFrom: 260,
  fadeTo: 130,

  /**
   * THE OTHER DOCKS. They are there to be found by a pilot looking round, so
   * one comes up as it nears the middle of the view and goes again as she
   * looks away: whole within `full` degrees, gone by `gone`. Far off ones are
   * fainter, and all of them stand back while there is something to shoot at.
   * Cream, and a ring like the big one: ore is a diamond and a hostile is four
   * brackets.
   */
  other: {
    colour: '#fff0cf',
    width: 170,
    full: 14, gone: 32,
    nearRange: 900, farRange: 4600,
    opacityNear: 0.95, opacityFar: 0.7,
    inAFight: 0.35,
    /** how fast one comes and goes, per second */
    ease: 5,
    /** two closer than this on the glass, in pixels, and only the nearer shows */
    roomX: 150, roomY: 58
  },

  /** this near her own height a dock is level with her. Inside LEG.arriveWithin. */
  levelWithin: 25,
  /** a dock this far round from her nose, radians, is behind her, and she is told to turn */
  behind: 1.75,
  /**
   * The arrow at the edge of the glass that points at the dock she is bound for
   * whenever it is out of view: how far in from each edge it stays, pixels.
   * `top` is under where a word of warning goes up (#toast), which is just when
   * the dock is like to be behind her: she has flown into the back of it.
   */
  arrow: { top: 206, cabinTop: 128, side: 86, bottom: 190, cabinBottom: 330, behindAt: 0.12 },
  /** in the cabin the name in the sky waits until she looks this far round
      from the plate on the glass, radians */
  plateAcross: 0.5,

  /** calling out where a dock is, radians: this near the nose is ahead, this
      near the tail is behind, and this far up or down is above or below */
  callAhead: 0.38,
  callBehind: 0.7,
  callSteep: 0.7
};
