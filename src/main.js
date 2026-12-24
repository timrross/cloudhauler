/**
 * Boot, mode switching and the animation loop.
 *
 * Modes: title, dock, flight, arrival. `S.mode` is the single source of truth
 * and only this module changes it.
 */

import { LEG, MAX_DELTA, ORE, GOOD_NAME, SHIP } from './data.js';
import { S } from './state.js';
import { on, emit } from './bus.js';
import { stand } from './flight/solid.js';
import { loadGame, saveGame, writeSave, saveAvailable, clearSave, stopSaving, cutShort } from './save.js';
import { rollJobs, resetFlightWork, sanitiseState } from './economy.js';
import { initAudio } from './audio.js';

import { initScene, renderer, scene, camera } from './scene/setup.js';
import { buildSky, updateSky, setWeather, setRivers, skyDebug } from './scene/sky.js';
import { buildShip, spinProps, moveFlaps, setThrust, idleFloat } from './scene/ship.js';
import { buildCockpit, updateCockpit } from './scene/cockpit.js';
import { buildStation, updateStation } from './scene/station.js';
import { buildWaypoint, updateWaypoint, hideWaypoint } from './scene/waypoint.js';
import { buildThreats, updateThreats, hideThreats } from './scene/threats.js';
import { buildFx } from './scene/fx.js';
import { buildBeam, updateBeam, hideBeam } from './scene/beam.js';
import { buildReticle, updateReticle, resetReticle } from './scene/reticle.js';
import { buildPost, renderPost } from './scene/post.js';
import { buildSights, updateSights, hideSights } from './scene/sights.js';
import { warmStep, finishWarming, warmLeft } from './scene/warm.js';
import { updateIdleCamera, toggleView, setView } from './scene/camera.js';

import { initInput, releaseAll, clearPointerAim } from './flight/input.js';
import { startLeg, endLeg, currentLeg, setCourse } from './flight/leg.js';
import * as pose from './flight/pose.js';
import * as places from './flight/places.js';
import { sights } from './flight/sights.js';
import { distanceWords } from './flight/guide.js';
import { nextNews } from './flight/air.js';
import { stepFlight, resetFlight, setLegEndHandler, airspeed, groundSpeed, throttleFrac, beam, callTow } from './flight/update.js';

import { $, show, setHud, toast, radio, hitFlash } from './ui/screens.js';
import { syncHUD, resetHUD, newsFits } from './ui/hud.js';
import { initWorkshop, syncWorkshop } from './ui/workshop.js';
import { initChart, isChartOpen } from './ui/chart.js';
import { renderDock, setCastOffHandler } from './ui/dock.js';
import { renderArrival } from './ui/arrival.js';
import { Tutorial } from './ui/tutorial.js';

/** Frame timing. THREE.Clock is deprecated, so we keep our own. */
let lastFrame = 0;
let elapsed = 0;
/** Frames drawn since the chart went up over the flight. */
let chartFrames = 0;

/* ============================================================
   BOOT
   ============================================================ */

function boot() {
  initScene(document.body);
  buildSky();
  setRivers(places.rivers.map(w => w.points));
  buildShip();
  buildCockpit();
  buildStation();
  buildWaypoint();
  buildThreats();
  buildSights();
  buildBeam();
  buildFx();
  buildReticle();
  buildPost();
  initInput();
  setView(S.view);
  // A pure subscriber. It listens to the bus and owns its own mute control.
  // The airspeed is handed to it because the engine note is built on it, and
  // audio is not allowed to reach into the flight simulation for anything.
  initAudio({ airspeed: throttleFrac, beam: () => beam, leg: currentLeg });

  wireBus();
  wireScreens();
  initWorkshop();
  initChart({ tow: callTow });
  // Listening before the first mode change, so it can teach from the deck on.
  Tutorial.init();

  lastFrame = performance.now();
  renderer.setAnimationLoop(tick);

  // A recovered logbook drops the player straight onto the deck.
  const recovered = loadGame();
  sanitiseState();
  if (recovered) {
    setView(S.view);
    if (!S.jobs.length) rollJobs();
    goDock();
    const runs = S.runs === 1 ? '1 run flown.' : S.runs + ' runs flown.';
    // Closed in the air, she is back where she cast off, and is told so.
    const cut = cutShort();
    toast(cut ? 'FLIGHT CUT SHORT, BACK AT ' + S.at.toUpperCase() : 'LOGBOOK RECOVERED', cut ? 'bad' : undefined);
    const note = $('d_resume');
    if (note) {
      note.textContent = 'Logbook recovered. ' + runs + (cut
        ? ' The flight' + (cut.to ? ' to ' + cut.to : '') + ' was cut short: she was towed back to ' + S.at + ', hold and hull as they were.'
        : '');
      note.style.display = 'block';
    }
  } else {
    S.mode = 'title';
    show('s_title');
  }

  // Development hook. Handy for poking at the scene from the console, and
  // harmless in the shipped build.
  window.CH = {
    S, scene, camera, renderer, warmLeft, bus: { on, emit }, tutorial: Tutorial,
    leg: currentLeg, airspeed, throttleFrac, setCourse, callTow, pose, places, sights, dock: stand,
    sky: { setWeather, setRivers, skyDebug }
  };

  emit('boot', {});
}

/* ============================================================
   MODES
   ============================================================ */

function startGame() {
  rollJobs();
  goDock();
}

export function goDock() {
  S.mode = 'dock';
  setHud(false);
  releaseAll();
  clearPointerAim();
  renderDock();
  show('s_dock');
  saveGame();
}

function castOff() {
  finishWarming();
  resetFlight();
  resetHUD();
  resetReticle();
  resetFlightWork();
  startLeg();
  S.mode = 'flight';
  // So that a logbook closed any way at all from here on knows she was flying.
  saveGame();
  show(null);
  setHud(true);
  syncHUD(currentLeg());
}

/**
 * The flight simulation asks us to end the leg. It has already stopped
 * touching the world by the time this runs.
 * @param {boolean} crashed
 */
function finishLeg(crashed) {
  S.mode = 'arrival';
  setHud(false);
  releaseAll();
  clearPointerAim();
  const result = endLeg(crashed);
  renderArrival(result);
}

/* ============================================================
   LOOP
   ============================================================ */

const air = { menace: 0, wind: 0, dir: null };

/**
 * What the air round her is like, for the sky to show. The flight knows where
 * the drifters and the winds are, and the sky only what a bad place looks like.
 */
function tellSky() {
  const leg = S.mode === 'flight' ? currentLeg() : null;
  air.menace = leg ? Math.max(leg.danger, leg.pressure * 0.6) : 0;
  air.wind = leg ? leg.wind : 0;
  air.dir = air.wind > 0 ? places.windAt(pose.shipPos).way : null;
  setWeather(air);
}

function tick() {
  const now = performance.now();
  // Clamped, so a tab that was backgrounded does not teleport the world.
  const dt = Math.min((now - lastFrame) / 1000, MAX_DELTA);
  lastFrame = now;
  elapsed += dt;

  const t = elapsed;
  const flying = S.mode === 'flight';
  /*
   * WITH THE CHART UP THE FLIGHT HOLDS STILL. The world is still drawn, but
   * nothing in it is moved on. It is stepped once more first, because the
   * chart has just taken the hands off her and it is that step that hears the
   * trigger and the beam being let go. Without it the beam would hang there,
   * humming, for as long as she read the map.
   */
  chartFrames = flying && isChartOpen() ? chartFrames + 1 : 0;
  const paused = chartFrames > 1;

  // The propellers and the burners both follow her way through the air, so
  // from astern the throttle can be read off the back of the ship.
  const way = flying ? throttleFrac() : 0;
  spinProps(dt, SHIP.propIdle + (SHIP.propFull - SHIP.propIdle) * way);
  moveFlaps(dt);
  setThrust(way, t);
  // The dock reads the leg clock itself, so it needs no help from the modes.
  updateStation(t);
  // A real point in the sky rather than a number on the glass.
  if (flying) updateWaypoint(t); else hideWaypoint();

  if (flying) {
    if (!paused) stepFlight(dt, t);
    // stepFlight may have ended the leg, in which case we are no longer flying.
    if (S.mode === 'flight' && !paused) {
      syncHUD(currentLeg(), groundSpeed() / LEG.forwardSpeed);
      const news = nextNews(currentLeg(), dt, newsFits);
      if (news) toast(news.msg, news.tone);
      syncWorkshop();
    }
  } else {
    idleFloat(t);
    updateIdleCamera(t);
    // Moored, so the speedo reads zero rather than whatever the last leg left.
    updateCockpit(t, null, 0, 0);
  }

  // Marks on the hostiles and arrows to the ones off the glass. After the
  // flight step, so they sit on where things are now, and read again from
  // the mode because that step may have ended the leg.
  if (S.mode === 'flight') updateThreats(t); else hideThreats();
  if (S.mode === 'flight') updateSights(t, sights, currentLeg(), distanceWords); else hideSights();
  // The mining beam, drawn from what the flight step says it is doing.
  if (S.mode === 'flight') updateBeam(t); else hideBeam();
  // The cross, on the place the flight step says the tools are pointing at.
  if (S.mode === 'flight') updateReticle();

  /*
   * THE SKY GOES LAST, after she has moved and the camera has followed.
   *
   * It is hung on the eye, so it has to be told where the eye is NOW. Run at
   * the top of the frame, as it used to be, it dressed the sky around where
   * the camera was a frame ago: the dome sat a frame astern of the lens and
   * the vapour ran down the line she had been flying rather than the one she
   * was on. Too small to see while the sky was a backdrop, and exactly the
   * kind of slip that shows the moment anything in it is near enough to pass.
   *
   * The mode is read again rather than reusing `flying`, because the flight
   * step above may have ended the leg.
   *
   * It reads her AIRSPEED, not the throttle lever: no way on, no vapour
   * tearing past the glass.
   */
  tellSky();
  updateSky(dt, S.mode === 'flight' && !paused, throttleFrac());

  // While there is nothing to fly, have the next leg's things ready.
  if (S.mode !== 'flight') warmStep();

  renderer.render(scene, camera);
  // Sun shafts and bloom, added to the picture just drawn. Does nothing on
  // the lite tier or with ?post=off. See scene/post.js.
  renderPost();
}

/* ============================================================
   WIRING
   ============================================================ */

function wireBus() {
  setLegEndHandler(finishLeg);
  setCastOffHandler(castOff);

  on('view:toggle', () => {
    const v = toggleView();
    toast(v === 'cockpit' ? 'COCKPIT VIEW' : v === 'close' ? 'CLOSE VIEW' : 'FAR VIEW');
    saveGame();
  });

  /* Player facing feedback. Gameplay emits facts, the UI decides the words. */

  on('wave:start', p => toast(
    p.raid === 'trap' ? 'IT IS A TRAP, DRIFTERS BEHIND IT'
      : p.raid === 'rescue' ? 'SEE THE DRIFTERS OFF'
        : p.boss ? 'ORE BARGE AHEAD' : 'WAVE ' + p.wave + ' INBOUND', 'bad'));

  /* Things met on the way. See flight/sights.js. */

  on('sight:near', p => {
    if (p.kind === 'wreck') toast('A WRECK, CRATES ADRIFT');
    else if (p.kind === 'distress') toast('A SHIP IN TROUBLE');
    else if (p.kind === 'lode') toast('A MOTHER LODE', 'good');
  });

  on('sight:take', p => {
    const got = p.good ? 'A ' + GOOD_NAME[p.good].toUpperCase()
      : p.ore ? '+' + p.amount + ' ' + ORE[p.ore].name.toUpperCase() : '+' + p.scrip + ' SCRIP';
    toast(p.left ? got : got + ', THAT IS ALL OF IT', 'good');
  });

  on('sight:done', p => { if (p.pay) toast('THANK YOU! +' + p.pay + ' SCRIP', 'good'); });

  on('sight:hail', p => radio(p.from, p.words));
  on('leg:end', () => radio(''));

  // Bringing a barge down usually clears the sky in the same frame, and the
  // news about the cargo is the news worth having, so it is not talked over.
  let bargeDown = false;
  on('wave:clear', p => {
    if (bargeDown) { bargeDown = false; return; }
    // Never that the skies are clear: there may always be more of them.
    toast('WAVE CLEAR', 'good');
  });

  on('rock:mine', p => toast('+' + p.amount + ' ' + ORE[p.ore].name.toUpperCase(), 'good'));

  on('hold:full', () => toast('HOLD FULL'));

  on('ship:damage', p => {
    hitFlash();
    if (p.source === 'pressure') toast('THE DEEP TOOK A PLATE, CLIMB', 'bad');
  });

  // Chunks are the one hazard the game also asks the player to fly at, so the
  // first one that lines up with the ship gets said out loud, once a leg.
  on('rock:near', () => toast('CHUNKS BITE, MINE THEM', 'bad'));
  on('dock:bump', () => toast('BUMPED THE DOCK, STEER FOR THE MARK', 'bad'));

  on('rock:crash', p => { if (p.damaged) toast('CHUNK STRIKE', 'bad'); });

  on('ship:system', p => {
    if (p.system === 'engine') toast(p.down ? 'ENGINE HIT, SHE IS HEAVY' : 'ENGINE BACK', p.down ? 'bad' : 'good');
    else toast(p.down ? 'GUN JAMMED, KEEP FIRING' : 'GUN CLEAR', p.down ? 'bad' : 'good');
  });

  on('grabber:latch', () => toast('DRIFTER ON THE HULL, SHOOT IT OFF', 'bad'));

  on('grabber:shakeoff', () => toast('SHOOK IT OFF', 'good'));

  on('barge:pod', p => toast('ENGINE OUT, ' + p.left + ' TO GO', 'good'));

  on('foe:die', p => {
    if (p.kind !== 'barge') return;
    bargeDown = true;
    toast('BARGE DOWN, MINE THE CARGO', 'good');
  });

  on('foe:escape', p => { if (p.kind === 'barge') toast('THE BARGE GOT AWAY'); });

  on('grabber:steal', p => {
    if (p.kind === 'ore') toast('DRIFTER TOOK ' + p.amount + ' ' + ORE[p.ore].name.toUpperCase(), 'bad');
    else if (p.kind === 'good') toast('DRIFTER TOOK A ' + GOOD_NAME[p.good].toUpperCase(), 'bad');
    else toast('DRIFTER FOUND NOTHING', 'bad');
  });

  /* The workshop, in the air. Silent on the deck, because the deck redraws
     itself and a toast over it would be noise. */

  on('ui:craft', p => { if (S.mode === 'flight') toast('CRATED A ' + p.name.toUpperCase(), 'good'); });

  // "Kits", not "plates". The hull itself is counted in plates now, and the
  // workshop row counts its kits too, so a toast reading "2 PLATES LEFT"
  // beside a hull gauge measured in plates read as hull remaining.
  on('ship:patch', p => toast('PATCHED, ' + p.left + (p.left === 1 ? ' PATCH KIT LEFT' : ' PATCH KITS LEFT'), 'good'));

  on('ui:deny', p => {
    if (S.mode !== 'flight') return;
    if (p.reason === 'ore') {
      const what = p.ore && ORE[p.ore] ? ORE[p.ore].name.toUpperCase() : 'ORE';
      toast(p.need > 0 ? 'NEED ' + p.need + ' MORE ' + what : 'NEED MORE ' + what, 'bad');
    } else if (p.reason === 'full') toast('HULL IS SOUND', 'bad');
    else if (p.reason === 'spent') toast('NO PATCH KITS LEFT', 'bad');
    else if (p.reason === 'recipe') toast('THE BENCH CANNOT BUILD THAT', 'bad');
    // These two used to be refused without a word. Neither can be reached
    // from a row today, but a refusal with no reason is how a control comes
    // to be called broken, so they are given one against the day they can.
    else if (p.reason === 'none') toast('NOTHING THERE TO BUILD', 'bad');
    else if (p.reason === 'mode') toast('THAT IS A JOB FOR THE DECK', 'bad');
  });

  /* Persistence at every safe point. */

  on('course:set', saveGame);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') writeSave();
  });
  window.addEventListener('pagehide', writeSave);
}

function wireScreens() {
  $('t_start').addEventListener('click', startGame);
  $('a_back').addEventListener('click', goDock);

  const wipe = $('d_wipe');
  if (wipe) wipe.addEventListener('click', confirmWipe);

  // Touch players have no keyboard, so the view swap needs a button too.
  const viewBtn = $('viewbtn');
  if (viewBtn) viewBtn.addEventListener('click', e => {
    e.stopPropagation();
    emit('view:toggle');
  });
}

/**
 * Start a new logbook. Confirms twice, because a child should not be able to
 * lose everything by prodding a button.
 */
function confirmWipe() {
  if (!window.confirm('Start a new logbook? Everything you have earned will be gone.')) return;
  if (!window.confirm('Really start over? This cannot be undone.')) return;
  clearSave();
  // Nothing may write after this. The reload below fires `pagehide`, and that
  // handler exists to bank whatever is still in memory, which is the old
  // logbook we have just thrown away. Without this the wipe undid itself and
  // the player came back to everything they had asked to be rid of.
  stopSaving();
  window.location.reload();
}

boot();
