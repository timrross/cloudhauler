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
  /** Default camera. Cockpit is the headline view, chase is the alternative. */
  view: 'cockpit'
};

/* ============================================================
   THE FLIGHT LEG
   ============================================================ */

/**
 * The two numbers the whole leg is built out of, named so the derivations
 * below can be read rather than decoded. They are not exported: the leg is
 * measured in DISTANCE, and `LEG.distance` is the thing gameplay reads.
 */
const LEG_SECONDS = 78;
const LEG_TOP_SPEED = 34;

export const LEG = {
  /**
   * Seconds the run takes at full ahead, which is what the distance below is
   * derived from. Nothing in the game measures a leg in seconds any more, so
   * this is a design intent rather than a clock.
   *
   * It has to be long enough to actually contain the wave schedule below. A
   * hostile needs about ten seconds to cross from its spawn to the player, so
   * four waves plus their gaps do not fit into seventy seconds and the leg
   * used to silently overrun its own progress bar.
   */
  length: LEG_SECONDS,
  /**
   * Top speed, units per second, reached only at full throttle.
   *
   * This is an airship, not a jet. It should feel like a heavy thing pushing
   * through cloud, with time to look around and pick a target.
   */
  forwardSpeed: LEG_TOP_SPEED,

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
   * Because speed is now the player's business, the leg is measured in
   * DISTANCE rather than in seconds. Sitting still costs you nothing but time,
   * and the dock never gets any closer.
   */

  /** how far the whole run is, units. At full throttle that is about 78s. */
  distance: LEG_TOP_SPEED * LEG_SECONDS,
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
   * Seconds after which a leg is called in wherever she happens to be.
   *
   * A pure safety valve, and it ends the run as a TURN BACK rather than as a
   * delivery. Nothing may leave a child flying forever, and with an open sky
   * it is genuinely possible to point the nose at nothing and never arrive,
   * but never arriving must not pay the same as arriving. Long enough that
   * only someone who has stopped trying to get anywhere will ever meet it: a
   * run flown straight takes about eighty seconds.
   */
  maxSeconds: 420,
  /** seconds of held forward to go from a standstill to full speed */
  spoolUpSeconds: 4.5,
  /** seconds to coast from full speed back to a standstill */
  spoolDownSeconds: 6.0,
  /** braking is faster than coasting, but only just */
  brakeSeconds: 3.0,
  /** below this fraction of top speed she is treated as stopped */
  stoppedBelow: 0.02,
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
  /** per frame velocity retention, applied as a 60fps-normalised damping */
  damping: 0.90,
  /**
   * How far she leans into it. From inside a cockpit with no horizon to speak
   * of, the lean is most of what makes a turn read as a turn at all.
   */
  bankPerYaw: 0.42,
  tiltPerPitch: 0.3,
  /** idle bob, slow and shallow so the ship feels heavy rather than bouncy */
  bobAmp: 0.055,
  bobRate: 1.15,

  /**
   * The ship's own collision radius.
   *
   * Measured off the model rather than guessed: the envelope is a sphere of
   * radius 1.5 scaled (1, 0.78, 2.5) and the prop blades reach x = 2.15, so
   * 1.6 sits just outside the hull and just inside the props. Every hazard
   * radius in the game is this plus the hazard's own size.
   */
  hitRadius: 1.6,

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
  /**
   * How far along the aim a slug starts, so it is never spawned inside the
   * ship's own geometry, and the extra nudge it gets down the barrel axis.
   */
  muzzleStandoff: 2.4,
  muzzleStandoffZ: 0.6,
  /**
   * Slug hit radius against a chunk, added to the chunk's own radius.
   *
   * Generous, and it has to be. She is aimed by swinging a heavy nose now
   * rather than sliding sideways in a lane, so lining a chunk up is a real
   * piece of flying: at a hundred units, half a degree of heading is a unit
   * of miss. At 0.8 a ten year old could fly a whole leg without hitting one
   * thing they aimed at.
   */
  slugRockPad: 2.4,
  /**
   * How much wider the harvest gun's bite gets with every unit it travels.
   *
   * A scatter, and the reason it exists is that she is aimed by swinging a
   * heavy nose now rather than by sliding sideways in a lane. At a hundred
   * units, lining a chunk up inside a couple of units means holding heading
   * to under two degrees while the ship is still coming round. Measured, a
   * good pilot's shots were passing within nine or ten units of the chunk
   * they were aimed at and scoring nothing at all.
   *
   * So the harvest gun throws grit rather than a rifle round: tight up close,
   * forgiving out at range, which is exactly the right way round for a tool
   * meant to break rocks up. Hostiles are unaffected, they have to be aimed at.
   */
  slugSpreadPerUnit: 0.11,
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
  /** most chunks allowed in the sky at once, so hovering cannot pile them up */
  maxLive: 26,
  spawnMin: 0.85,
  spawnMax: 1.5,
  /** geometry radius range */
  radiusMin: 0.9,
  radiusMax: 1.8,
  /** the three jagged silhouettes, as [spike length, body radius] */
  jagged: [[1.55, 0.78], [1.30, 0.86], [1.75, 0.70]],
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
  pocketMin: 5,
  pocketMax: 9,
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
  /** the puff colour when a chunk is shot with no room left in the hold */
  fullColour: 0x888888,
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

export const FOES = {
  stinger: {
    hp: 2,
    /**
     * Slowest she may close, units per second, whatever the player's throttle.
     * Hostiles have engines of their own: a pilot who stops is not safe, they
     * have simply chosen to fight where they are.
     */
    minClose: 11,
    /** closing speed as a multiple of the world stream speed */
    closeSpeed: 0.72,
    /** how strongly it tracks the player, per second */
    track: 0.55,
    /** damage when it rams the ship. The heaviest single blow in the game. */
    ramDamage: 3,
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
    /** first shot delay, long enough that a wave never opens with a volley */
    firstCoolMin: 1.8,
    firstCoolMax: 3.4,
    /**
     * It will only fire while further out than this z.
     *
     * A SHOOTING DISTANCE, and the single most important number for whether a
     * child can dodge. At -20 a stinger could fire from almost on top of the
     * ship: the bolt had a third of a second to cross, which is less than it
     * takes to see it, decide, and get the ship moving. Out here the shot has
     * well over a second in the air, which is time to do something about it.
     */
    fireFromRange: 48,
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
    aimSeconds: 0.6,
    /** its own body radius. The collision radius is this plus SHIP.hitRadius */
    hitRadius: 1.5,
    /** how fast it rolls as it comes, radians per second */
    spin: 0.6,
    colour: 0x4fd1c5,
    /**
     * The colour of the eye while it is winding up a shot.
     *
     * Nothing else in the game is this colour. Ore is amber, blue and green,
     * the player's gun is pale green, a latched grabber is yellow, and a
     * hazard chunk glows red. A stinger about to fire is white hot, so it
     * cannot be confused with anything worth flying toward.
     */
    aimColour: 0xfff4d6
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
    closeSpeed: 2.0,
    track: 1.1,
    /** inside this range it has committed and stops weaving wide */
    commitRange: 120,
    /** how much of its steering it uses before then, so the run in is lazy */
    trackFarScale: 0.25,
    /** how wide it enters, and how hard it weaves on the way in */
    entryInsetX: 6,
    weaveAmp: 7,
    weaveRate: 1.1,
    /** the weave shrinks to this once it commits, or it would never connect */
    weaveCloseScale: 0.35,
    /** how fast it rolls as it comes, radians per second */
    spin: 2.2,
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
    /**
     * It enters far closer than the other hostiles.
     *
     * At the old spawn of -300 it spent four seconds crossing fog that is
     * fully opaque past about 200 units, so the player was told a hauler was
     * inbound and then watched nothing at all. Fog is readable from here.
     */
    spawnZ: -150,
    spreadX: 6,
    spreadY: 4,
    /** where it parks, and how quickly it settles there */
    holdZ: -52,
    approachRate: 2.2,
    /** it counts as on station, and takes over the wave bar, once inside this z */
    onStationZ: -70,
    /**
     * Seconds of fight it is guaranteed. It will not be launched at all
     * unless this much time is left, and once launched the run waits this
     * long past the dock rather than snatching it away.
     */
    minWindow: 12,
    /** lateral drift, units and cycles per second, so it is never a still target */
    driftX: 9,
    driftY: 2,
    driftRate: 0.22,
    /** the vertical drift runs at this multiple of driftRate, so it never repeats */
    driftRateY: 1.5,
    /** the puff colour when a slug clangs off its armour */
    clangColour: 0xdedede,
    /** seconds between salvos, slow because the fight runs a long time */
    fireCoolMin: 1.6,
    fireCoolMax: 2.8,
    /** bolts per salvo, fanned out */
    salvo: 2,
    /**
     * How wide the fan scatters, as a jitter on the heading rather than a
     * spread measured at the ship. Bolts leave along the barrel now, so a
     * scatter is an angle, not a distance.
     */
    salvoSpread: 0.06,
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
    hitRadius: 0.4,
    despawnZ: 25,
    /** how far a bolt flies before it fizzles, units */
    range: 320
  },
  /** hostiles that fly past without being shot despawn here */
  despawnZ: 30,
  /** and anything this far from her has genuinely lost her */
  cullRadius: 420,
  /** how a beaten or disengaging hostile clears out, units per second */
  fleeSpeed: 140,
  fleeRise: 20,
  fleeSpin: 3,
  /** how far past the despawn line a fleeing hostile runs before it is dropped */
  fleeDespawnPad: 10,
  /** the gentle wallow every hostile flies with, units and cycles per second */
  bobAmp: 2,
  bobRate: 3,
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
  /** plating stops here, for the same reason. Plates, on the hull scale. */
  plate:  { cost: 280, amount: 10, maxHullMax: 50 }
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
    /** seconds between patches, so the pilot is tied up while drifters close */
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
  rim: 0.42
};

export const CAMERA = {
  /** Near plane is tight because the cockpit console sits under a metre away. */
  near: 0.08,
  /**
   * Far enough to hold the storm heads on the horizon, which fade out by
   * SKY.giant.fadeTo. It was 900 when nothing in the sky was more than a few
   * hundred units away. Depth precision is set almost entirely by the NEAR
   * plane, so pushing this out costs the cabin and the dock nothing.
   */
  far: 5200,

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
     */
    height: 5.4,
    distance: 21,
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
    /**
     * How fast the chair swings when the pilot switches to a station.
     * Slower than free look on purpose: it should read as turning to face
     * a workbench, not as the camera cutting.
     */
    swingSpeed: 6,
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
  /** the deckhead over the pilot's head, lit from the cabin lamp only */
  deckheadColour: 0x2b2118,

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
   * Kept under capsuleRadius minus FX.crackRadius, or the frames would erupt
   * through the shell the battle damage cracks are drawn on.
   */
  mullionThickness: 0.023,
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
    y: 0.175,
    z: -0.60,
    width: 0.46,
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
    /**
     * The amber hold lamp sits in the gap between the hold gauge and the
     * speedo. Outboard of the speedo it would be off the end of the five
     * panels the console is actually made of, floating in the cabin.
     */
    lampAngleScale: -1.58,
    /** and rides higher than its opposite number, to clear both bezels */
    lampLift: 0.05,
    colour: 0xe8c27a
  },

  /**
   * The climb gauge.
   *
   * The speedo's opposite number, outboard of the hull gauge on the port side,
   * the same size and at the same height so the console stays symmetrical.
   * Straight up is level flight; it leans the way she is going.
   *
   * The red hull lamp used to sit where this now stands, so it has come
   * inboard into the gap between the two dials, exactly as the amber hold
   * lamp did when the speedo arrived on the other side.
   */
  climbDial: {
    angleScale: 1.92,
    radiusScale: 0.78,
    lift: 0.052,
    lampAngleScale: 1.58,
    lampLift: 0.05,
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
     */
    speed: {
      bands: [[0, 0.12, '#3a3a3a'], [0.12, 1, '#2f5c46']],
      marks: [[0, '0'], [0.5, null], [1, null]]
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
     *
     * The bench radius is not free either. The outermost console panel reaches
     * radius 0.574 at yaw 42, and the canopy is only 0.739 across at bench
     * height, so the bench top has to thread between them: at 0.64 with a
     * 0.30 by 0.13 top its corners run 0.594 to 0.721, which clears the panel
     * by 20 mm and the glass by 18 mm.
     */
    benchRadius: 0.64,
    boardRadius: 0.72,
    benchY: -0.25,
    boardY: 0.06,
    boardWidth: 0.30,
    boardHeight: 0.205,
    benchWidth: 0.30,
    benchDepth: 0.13,
    /** bench top thickness, and the drop from its underside to the deck plate */
    benchThickness: 0.026,
    benchLegDrop: 0.112,

    /** the three recipe moulds, offset sideways along the bench */
    slotOffsetX: 0.095,
    mouldRadius: 0.032,
    mouldRingRadius: 0.040,
    /** how far the next up mould stands proud, and how it breathes */
    mouldLift: 0.010,
    mouldBobAmp: 0.003,
    mouldBobRate: 3,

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
   * Rates for everything in the cabin that moves or breathes, per second.
   * Anything in here that is decoration rather than information is stilled
   * under prefers-reduced-motion.
   */
  motion: {
    /** how fast a station takes and gives up the pilot's attention */
    focusEaseIn: 9,
    focusEaseOut: 16,
    /** the green flash after a successful craft or patch */
    flashDecay: 1.6,
    /** the arrow signs pulsing when their station has work */
    signPulseRate: 4.5,
    /** warning lamp blink */
    lampBlinkRate: 12,
    /** how far the destination projection steps back when the pilot turns away */
    hudDimWhenAway: 0.7,
    /** seconds between repeats of the toast that says where the work is */
    hintCooldown: 1.6
  },

  /** the three ore lamps on the centre panel, degrees apart */
  oreLampSpreadDeg: 5.2,

  /**
   * The on screen BUILD and PATCH controls, for players who cannot turn the
   * pilot's head: touch, which steers by dragging, and chase view, which has
   * no head to turn. Laid out in the injected stylesheet, not here, because
   * clearing the gauges and the manifest needs media queries and safe area
   * insets rather than arithmetic.
   */
  touchBar: {
    /** stacks under the VIEW button on screens too short for a bottom row */
    shortScreenMaxHeight: 420,
    /** moves above the gauges on screens too narrow for a bottom centre gap */
    narrowScreenMaxWidth: 620,
    /** z order: over the HUD plates, under the tutorial coach card at 60 */
    zIndex: 5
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
    /**
     * Damage only ever gets worse inside a leg, never better. A patch that
     * lifts the hull back across a threshold must not un-crack the glass:
     * a bolted plate does not mend a canopy, and letting the stage fall would
     * also have the crack web repainting itself every time a patch and a bolt
     * traded blows around a boundary. Cracks clear on refit, at leg start.
     */
    crackRadius: 0.755,
    crackOpacity: 0.55,
    /**
     * A cone around the reticle that cracks, and only cracks, are erased from.
     *
     * The brief says no death spiral. Without this the fourth stage of damage
     * puts a bright fracture web straight across the aiming point, so the more
     * hull you have lost the harder it is to avoid losing more.
     */
    clearConeDeg: 13,
    /** how soft the edge of that cone is, in degrees */
    clearConeFadeDeg: 5,
    /**
     * Impact sites in texture space: u is 0 hard right, 0.5 dead ahead, 1 hard
     * left, v is 0 top of the band, 1 bottom. Fixed, so a stage is always the
     * same picture and a refit always clears the same glass. Ordered so the
     * first hits land wide and only the later ones creep inward.
     */
    crackSites: [
      [0.15, 0.40, 190],
      [0.86, 0.58, 175],
      [0.30, 0.73, 150],
      [0.71, 0.26, 165]
    ],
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
 * The floating dock at the far end of the leg.
 *
 * The player flies at this thing for a minute and, until now, never saw it.
 * It fades up out of the murk in the last stretch and the ledger reads over
 * the moored view.
 */
export const DOCK = {
  /**
   * How much ground is left when the dock is put into the world, in units.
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
   * How far short of the berth the run in stops.
   *
   * The dock stands at the place the run is aimed at and she flies up to it,
   * so it grows on the approach with no code to grow it, and coming at it from
   * an angle looks like coming at it from an angle.
   */
  holdOff: 40,
  /** seconds to cover that last stretch once the leg ends */
  moorGlide: 1.3,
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
  /**
   * Station keeping drift, applied in every phase. While the dock is holding
   * short it is the only thing moving, which is what stops it reading as a
   * painted backdrop.
   */
  driftAmp: 0.9,
  driftRate: 0.35,
  driftYaw: 0.02,

  /** structure sizes, so the whole dock can be redrawn from this block */
  gantryCount: 4,
  gantryWidth: 1.1,
  gantryDepth: 2.4,
  collarTube: 0.8,
  cableRadius: 0.28,
  mastRadius: 0.5,
  mastHeight: 12,
  beaconRadius: 2.2,
  beaconHeight: 7,
  beaconTilt: 1.309,
  mooringRadius: 0.3,
  /** where the mooring lines leave the dock, in its own space */
  mooringFrom: { x: 7, y: -2.9, z: 6 },
  /** and where they land on the ship, in world space */
  mooringTo: { x: 0.9, y: 0.2, z: -2.2 },
  /** name board canvas, and the type that has to fit on it */
  boardCanvas: { w: 1024, h: 320 },
  boardNameSize: 118,
  boardNameMin: 48,
  boardNameMaxWidth: 900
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
   * How fast the belts on the dome turn. Stopped. The storm ovals in them are
   * the far landmarks a pilot takes a bearing on, and a landmark that creeps
   * round the sky by a quarter of a point every leg is not one.
   */
  spinRate: 0,

  /**
   * THE SEED. Every cloud in the sky is rolled from this and from where it
   * is, so the same piece of atmosphere holds the same weather every time,
   * on every machine. Change it and it is a different planet.
   */
  seed: 20261116,

  /**
   * The planet under all of it, as the radius of its curve.
   *
   * The curve is DRAWN, not built: everything in the sky is stored flat at
   * its true height and lowered on its way to the screen by how far it is
   * from the eye (sky/field.js). So this sets where the horizon falls and
   * nothing else. A deck 150 below the eye meets its horizon about 1400 units
   * out. Small enough that the curve is plain to see, large enough that the
   * deck under the keel still reads as flat.
   */
  planetRadius: 6500,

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
   * at the lens. Chosen once at boot in scene/setup.js; `?sky=lite` or
   * `?sky=full` in the address overrides it.
   */
  tiers: {
    full: { range: 1500, puffs: 6000, puffScale: 1, giantPuffs: 2400, giantScale: 1, motes: 1600 },
    lite: { range: 950, puffs: 1800, puffScale: 0.6, giantPuffs: 1000, giantScale: 0.45, motes: 600 }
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
    horizonSharpness: 3.2, horizonAmount: 0.88
  },
  /**
   * The fog's colour as a function of which way she is looking: brighter by
   * `sunGain` dead toward the sun (falling off as `sunPower`), lighter by `up`
   * straight overhead and darker by `down` straight below. This is the whole
   * of what the weather does to three's fog. Density is left alone.
   */
  haze: { sunPower: 5, sunGain: 0.42, up: 0.1, down: 0.42 },

  /**
   * The three colours every cloud is shaded from: lit top, shaded side and
   * underside. `litGain` pushes the lit colour past white before tone mapping,
   * which is what makes a sunlit cloud top glare the way one does and stops
   * the whole sky settling into one shade of amber.
   */
  cloud: { lit: 0xfff4de, shade: 0xdba470, under: 0x9a6638, litGain: 1.35 },

  /**
   * THE CLOUD DECKS.
   *
   * Weather in a gas giant is layered. It settles into decks at particular
   * heights, each running away flat to the horizon, and a pilot reads their
   * altitude off which decks are above them and which below.
   *
   * Decks are stacked every `cloudLayerGap` units for ever. `deckOffset`
   * slides the stack so that height nought, where the buoy and the dock both
   * are, is clear air between two of them: a level run from one to the other
   * never touches a deck.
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
    /** how far out each sheet reaches, and how finely it is cut */
    radius: 3400,
    rings: 28,
    spokes: 72,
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
     * Density above which there is cloud, and how soft that edge is. The
     * density runs from about 0.3 to 0.6 with its middle near 0.44, so this
     * leaves a little over half of every deck covered: a floor with holes in
     * it, not a lid and not a scatter.
     */
    cover: 0.42,
    soft: 0.08,
    /** how far toward the sun the relief is sampled, and how strongly it shades */
    lightStep: 34,
    relief: 4.5,
    /** fading into the distance: where it starts, where it is gone, and the haze */
    fadeFrom: 1200,
    fadeTo: 3200,
    hazeLength: 2200,
    /** within this height of a deck the sheet near her thins away */
    nearFade: 46,
    /** how deep a deck is to fly through, for the veil */
    thickness: 34,
    opacity: 0.9
  },

  /**
   * CLEAR AIR OVER THE BUOY AND THE DOCK, as a radius round each.
   *
   * The weather drifts, so without this a tower will sooner or later sit on
   * one or the other. Cloud thins to nothing inside the radius. The dock's
   * has to cover its whole reveal: the halo peaks at 210 units and the
   * approach begins at DOCK.approachDistance, 340.
   */
  keepClear: { buoy: 260, dock: 460 },

  /** side of a cell of sky, units. One cell holds at most one formation per deck. */
  cell: 260,

  /**
   * What stands in a cell.
   *
   * A cell is dressed where the deck itself is thick: a `bankAbove` margin
   * over the deck's own cover threshold gives a low bank, a `towerAbove`
   * margin gives a tower `towerChance` of the time. Where the deck is clear, a
   * cell has `strayChance` of a few small scraps adrift between the decks,
   * which are the clouds she actually passes close to.
   *
   * Every pair is a [least, most].
   */
  formation: {
    bankAbove: 0.0,
    towerAbove: 0.09,
    towerChance: 0.6,
    strayChance: 0.3,
    bankPuffs: [14, 26],
    bankRadius: [70, 150],
    bankHeight: [14, 30],
    towerPuffs: [24, 40],
    towerHeight: [140, 280],
    towerRadius: [80, 150],
    puffSize: [55, 115],
    straySize: [16, 38]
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
    /** how much a puff is lit by where it sits in its heap, against its own roundness */
    bulk: 1.3,
    /** the bright rim on cloud standing between her and the sun */
    rim: 0.9,
    hazeLength: 2600,
    opacity: 0.92
  },

  /**
   * THE STORM HEADS.
   *
   * Towers two kilometres tall on a coarse grid, standing up through every
   * deck and visible for kilometres. They are what a pilot takes a bearing
   * on: nothing else in the sky is both far enough away to hold still and
   * particular enough to recognise.
   *
   * `reach` is how many cells of the grid are dressed either side. The flash
   * is lightning inside them, a slow glow and never a strobe, and it is
   * switched off under reduced motion.
   */
  giant: {
    cell: 2300,
    reach: 2,
    chance: 0.45,
    base: -700,
    height: [1500, 2400],
    radius: [300, 480],
    /**
     * Enough of them, and big enough, to close up into one solid mass. At
     * half this a storm head was a column of separate smudges with sky
     * showing through, which reads as smoke from a fire, not as weather.
     */
    puffs: [130, 170],
    puffSize: [380, 640],
    fadeFrom: 3300,
    fadeTo: 4700,
    hazeLength: 4500,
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
  veil: { rate: 2.2, opacity: 0.72, fogTint: 0.55, colour: 0xf0d2a6 },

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
  /**
   * An instruction the player has not answered gives up after this and goes to
   * the back of the queue. Nothing may ever starve what is behind it: a child
   * who only holds the fire button must still be shown how to look around.
   */
  expirySec: 14,
  /** how many times an unanswered instruction comes back before it is dropped */
  maxTries: 2,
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
   * Simultaneous SOURCES, counted as oscillators and buffer players actually
   * started, not as sounds triggered. Low priority sounds are refused at
   * `soft`, important ones get through to `hard`, and the handful that a leg
   * is really about are never refused at all but still count against these.
   */
  voices: { soft: 22, hard: 34, fallbackDur: 0.25 },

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
   * Stereo placement of world events, taken from the x of whatever happened.
   * Never hard panned: a sound stuck in one ear is disorienting on headphones,
   * and half of players are on a phone speaker that cannot do it anyway.
   */
  space: { divisor: 18, max: 0.7 },

  /**
   * The diesel engine loop.
   *
   * A diesel is a train of firing impulses, so the sound is a source stack
   * amplitude modulated by a sawtooth AT the firing rate. An inverted saw is
   * an instant attack followed by a linear decay, which is the shape of a
   * cylinder going off. The firing rate IS the perceived pitch, which is why
   * `chugRatio` is 1: modulating at half the fundamental gives a drone that
   * flaps, and that reads as an outboard motor rather than an engine.
   *
   * VOICED FOR SMALL SPEAKERS. A phone rolls off hard below about 500 Hz and
   * a laptop below about 200, so a bed whose energy all sits at 30 to 90 Hz
   * is inaudible on the hardware this game is actually played on. The weight
   * down there is kept for headphones, but most of the gain budget goes to
   * the grind and clatter bands between 200 Hz and 1 kHz, where the AM chops
   * a broadband source into chuffs that a tablet can reproduce.
   */
  engine: {
    /** Bed level. Has to stay under the limiter threshold above. */
    gain: 0.3,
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
     */
    levelIdle: 0.2,
    levelCruise: 1,
    /** No engine at all on the title screen. You have not boarded yet. */
    levelTitle: 0,
    /** The chug. Base gain, modulation depth, and firings per pitch cycle. */
    chugBase: 0.55,
    chugDepth: 0.42,
    chugRatio: 1,
    /** Sub weight. Real on headphones, absent on a phone, hence the low gain. */
    bodyMul: 2,
    bodyGain: 0.16,
    bodyDetune: 9,
    /** Mechanical clatter. At 6x the pitch this lands at 200 to 350 Hz. */
    clatterMul: 6,
    clatterGain: 0.22,
    clatterQ: 1.2,
    /**
     * The mechanical grind, and the single most important part of the bed on
     * a tablet. Broadband, chopped into chuffs by the AM, right in the middle
     * of what a small speaker can actually move.
     */
    grindHz: 900,
    grindQ: 0.9,
    grindGain: 0.16,
    /** Exhaust hiss. */
    hissHz: 380,
    hissQ: 0.9,
    hissGain: 0.06,
    /**
     * Body filter. Q stays under 0.71 so this is a roll off and not a
     * resonance: a peak here would put a whistle on top of the engine.
     */
    lowpassHz: 1600,
    lowpassQ: 0.7,
    /** The filter opens as the engine works, which reads as effort. */
    lowpassStrainHz: 800,
    /** Idle sits darker still, so the deck gets a rumble and not a buzz. */
    lowpassIdleHz: 700,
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
    faultChugMul: 1.5,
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
    /**
     * A stinger winding up a shot.
     *
     * The audible half of the telegraph, and the half that works when the
     * thing about to shoot you is not on screen. A rising whine, because a
     * pitch climbing toward a point is the one sound shape everybody already
     * reads as "something is about to happen". It runs for the whole wind up,
     * so it stops exactly when the bolt leaves.
     */
    foeAim: {
      hz: 300, rise: 1250, dur: 0.6, bpHz: 1900, bpQ: 9, gain: 0.05,
      cooldown: 0.12
    },
    foeSpawn: {
      hz: 220, rise: 780, glide: 0.18, dur: 0.22, bpHz: 1500, bpQ: 6, gain: 0.075,
      /** A cluster climbs in pitch, so a wave reads as a swarm not a stutter. */
      streakStep: 1.12, streakMax: 4, streakResetAfter: 1.2,
      cooldown: 0.16
    },

    /** Hostile got past. Quiet, receding, no drama. */
    foeEscape: {
      hz: 1400, drop: 300, dur: 0.5, gain: 0.05, cooldown: 0.3,
      /** Something that big leaving has to sound like something leaving. */
      haulerHz: 500, haulerDrop: 90, haulerDur: 1.3, haulerGain: 0.13,
      haulerToneHz: 120, haulerToneDrop: 48, haulerToneDur: 1.1, haulerToneGain: 0.1
    },

    /**
     * Ore shatter. Pitch is the ore's own note, so a child learns the three
     * by ear. Ferrite is a dull iron crunch, cobalt sits in the middle, and
     * aetherite is bright and rings on.
     */
    ore: {
      /**
       * Keyed by ore id, and deliberately in its own object so the lookup can
       * be an own-property check. A bare `ORE[key] || fallback` on an object
       * literal is a prototype chain lookup: 'constructor', 'toString' and
       * '__proto__' all return something truthy, the fallback never fires and
       * every derived number comes out NaN.
       */
      byType: {
        ferrite:   { hz: 190, ring: 0.16, noiseHz: 900,  noiseQ: 1.1, tone: 0.55 },
        cobalt:    { hz: 285, ring: 0.24, noiseHz: 1500, noiseQ: 1.4, tone: 0.75 },
        aetherite: { hz: 430, ring: 0.42, noiseHz: 2300, noiseQ: 1.8, tone: 0.95 }
      },
      /** Fallback for an ore type that did not exist when this was written. */
      fallback:  { hz: 260, ring: 0.22, noiseHz: 1400, noiseQ: 1.3, tone: 0.7 },
      /** Where the crack sweeps to, as a fraction of where it started. */
      crackSweep: 0.45,
      /** Each partial rings shorter than the one below it, by this much. */
      partialDecay: 0.22,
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
      thudHz: 90, thudDrop: 38, thudDur: 0.3, thudGain: 0.3, thudAttack: 0.002,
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
      grab:  { hz: 160, drop: 120, dur: 0.09, gain: 0.12, lowpassHz: 800 }
    },

    /** Hull is getting low. Fires once per leg, on the way down only. */
    hullAlarm: {
      at: 0.25, hz: 720, dur: 0.16, gap: 0.2, reps: 3, gain: 0.09,
      /** Held back so it lands after the hit, not on top of it. */
      delay: 0.35, lowpassHz: 2200
    },

    /** Repairs. Warm, and quiet enough to be a nice surprise. */
    heal: { notes: [440, 554, 659], dur: 0.18, gap: 0.09, gain: 0.07 },

    /**
     * Run aborted. There is no hard fail in this game, so this is a heavy
     * sigh and a turn for home, not a death.
     */
    abort: {
      groanHz: 200, groanDrop: 42, groanDur: 1.2, groanLowpassHz: 500, groanGain: 0.2,
      boomHz: 400, boomDur: 0.9, boomGain: 0.22,
      bellHz: 180, bellRatio: 1.41, bellIndex: 2, bellDur: 1.6, bellDelay: 0.9,
      bellGain: 0.1, groanLowpassQ: 1,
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
      /**
       * A roll off, not a resonance. Q must stay at or under 0.71: at Q 3 a
       * lowpass puts a +9.5 dB peak AT the cutoff, and 1250 Hz is exactly the
       * third harmonic of the high blast, so the "hard lowpass" was in fact
       * amplifying the single most piercing partial in the sound.
       */
      lowpassHz: 950, lowpassQ: 0.7,
      gain: 0.2, subGain: 0.4,
      duck: 0.45,
      cooldown: 2
    },

    /** Wave landing, when the klaxon already sounded the warning. */
    waveStart: {
      hz: 55, dur: 0.7, gain: 0.16, attack: 0.02,
      noiseHz: 200, noiseDur: 0.8, noiseGain: 0.1, noiseAttack: 0.03
    },

    /** Wave cleared. Rising bells, longer and fuller for the last one. */
    waveClear: {
      notes: [523, 659, 784], lastNote: 1046,
      ratio: 1.41, index: 3, dur: 0.9, lastDur: 1.4, gap: 0.11, gain: 0.11
    },

    /** Cast off. A ship's horn: low, warm, and nothing like the klaxon. */
    legStart: {
      hz: 98, fifthMul: 1.5, fifthGain: 0.45, dur: 0.7, attack: 0.05,
      lowpassHz: 600, lowpassQ: 1, gain: 0.22,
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
      steamHz: 2600, steamDrop: 900, steamQ: 0.8, steamDur: 0.5, steamGain: 0.07, steamAttack: 0.03,
      pipHz: 440, pipRise: 660, pipDur: 0.2, pipDelay: 0.1, pipGain: 0.08
    },
    job:    {
      thunkHz: 160, thunkDrop: 80, thunkDur: 0.14, thunkGain: 0.18,
      bedHz: 900, bedDur: 0.09, bedGain: 0.1,
      pipHz: 660, pipRatio: 1.41, pipIndex: 2, pipDur: 0.5, pipDelay: 0.08, pipGain: 0.1
    },
    buy:    {
      pips: [400, 500, 620], pipDur: 0.05, pipGap: 0.05, pipGain: 0.07, pipLowpassHz: 2600,
      bellHz: 880, bellRatio: 3.5, bellIndex: 3, bellDur: 0.5, bellDelay: 0.16, bellGain: 0.12
    },
    /** Swapping the camera. A physical clunk, because it is a real lever. */
    view:   { hz: 220, drop: 140, dur: 0.08, gain: 0.1, bedHz: 1400, bedDur: 0.05, bedGain: 0.06, cooldown: 0.12 },

    /* ---------- the grabber ---------- */

    /** Wind up. A rising servo whir that says "shoot me, quickly". */
    latch: {
      clankHz: 900, clankQ: 1.5, clankDur: 0.09, clankGain: 0.13,
      /** Q at or under 0.71 again. A peak here turns the whir into a whistle. */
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
     * The hauler. Everything about it is bigger, lower and slower than a
     * drifter, including the sound of shooting its armour and missing.
     */
    hauler: {
      spawnHz: 70, spawnDrop: 46, spawnDur: 1.4, spawnLowpassHz: 500, spawnGain: 0.22,
      /** An octave under the horn, for the weight a phone speaker cannot do. */
      spawnSubMul: 0.5, spawnSubGain: 0.5, spawnCooldown: 4, dieCooldown: 2,
      /** A hauler shell is fat, so it gets a roll off of its own. */
      shellLowpassHz: 1100, shellLowpassQ: 1,
      /** Armour. A dead clang that says plainly that nothing happened. */
      blockHz: 260, blockQ: 2.5, blockDur: 0.12, blockGain: 0.14,
      blockPipHz: 300, blockPipDrop: 220, blockPipDur: 0.09, blockPipGain: 0.09,
      blockPipLowpassHz: 700,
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
      upHz: 330, upRise: 660, upDur: 0.28, upGain: 0.1,
      duck: 0.3, duckHold: 0.25
    },

    /** Repairs made in flight. Steam, a spanner, and the hull coming back. */
    patch: {
      hissHz: 1800, hissDrop: 500, hissQ: 0.8, hissDur: 0.45, hissGain: 0.09, hissAttack: 0.03,
      clankHz: 800, clankQ: 1.5, clankDur: 0.09, clankGain: 0.1
    },

    /** Ore lined up to hit us. Said once a leg, so it teaches and then stops. */
    rockNear: { hz: 640, dur: 0.1, gap: 0.13, reps: 2, gain: 0.1, lowpassHz: 2400, cooldown: 3 },

    /** Sold on the deck. Coin, and no ceremony. */
    sell: {
      notes: [660, 880], ratio: 3.5, index: 3, dur: 0.45, gap: 0.08, gain: 0.12,
      shimmerHz: 3400, shimmerQ: 2.5, shimmerDur: 0.2, shimmerGain: 0.05
    },

    /** Tutorial beats. Warm, small, and easy to stop noticing. */
    tutorial: {
      stepHz: 587, stepRatio: 1.41, stepIndex: 2, stepDur: 0.6, stepGain: 0.09,
      stepCooldown: 0.4,
      rewardNotes: [659, 880], rewardRatio: 3.5, rewardIndex: 3,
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
 * The waypoint hanging out in the sky where the dock actually is.
 *
 * Distances are world units. `holdAt` is the only slightly odd one: the dock
 * can be two and a half thousand units away at cast off, which is far beyond
 * the fog and would render as nothing, so the marker is pinned at this range
 * until the real distance falls inside it and then closes honestly.
 */
export const WAYPOINT = {
  colour: 0x7fd1a6,
  /** how far ahead the marker is held while the dock is still over the horizon */
  holdAt: 240,
  /** a little above the flight line, so it does not sit under the nose */
  height: 3.2,

  coreSize: 7,
  ringInner: 3.1,
  ringOuter: 3.6,

  armLength: 2.6,
  armThick: 0.34,
  /** bracket spread, far out and close in */
  armSpreadFar: 7.4,
  armSpreadNear: 4.6,

  labelWidth: 26,
  labelDrop: 8.5,

  baseScale: 1,
  /** how much bigger it gets across the whole run */
  growth: 0.55,
  pulseRate: 2.2,
  pulseAmp: 0.045
};
