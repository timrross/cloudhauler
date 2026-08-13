/**
 * Boot, mode switching and the animation loop.
 *
 * Modes: title, dock, flight, arrival. `S.mode` is the single source of truth
 * and only this module changes it.
 */

import { MAX_DELTA, ORE, GOOD_NAME } from './data.js';
import { S } from './state.js';
import { on, emit } from './bus.js';
import { loadGame, saveGame, writeSave, saveAvailable, clearSave } from './save.js';
import { rollJobs } from './economy.js';

import { initScene, renderer, scene, camera } from './scene/setup.js';
import { buildSky, updateSky } from './scene/sky.js';
import { buildShip, spinProps, idleFloat } from './scene/ship.js';
import { buildCockpit, updateCockpit } from './scene/cockpit.js';
import { updateIdleCamera, toggleView, setView } from './scene/camera.js';

import { initInput, releaseAll, clearPointerAim } from './flight/input.js';
import { startLeg, endLeg, currentLeg } from './flight/leg.js';
import { stepFlight, resetFlight, setLegEndHandler } from './flight/update.js';

import { $, show, setHud, toast, hitFlash } from './ui/screens.js';
import { syncHUD, resetHUD } from './ui/hud.js';
import { renderDock, setCastOffHandler } from './ui/dock.js';
import { renderArrival } from './ui/arrival.js';

/** Frame timing. THREE.Clock is deprecated, so we keep our own. */
let lastFrame = 0;
let elapsed = 0;

/* ============================================================
   BOOT
   ============================================================ */

function boot() {
  initScene(document.body);
  buildSky();
  buildShip();
  buildCockpit();
  initInput();
  setView(S.view);

  wireBus();
  wireScreens();

  lastFrame = performance.now();
  renderer.setAnimationLoop(tick);

  // A recovered logbook drops the player straight onto the deck.
  const recovered = loadGame();
  if (recovered) {
    setView(S.view);
    if (!S.jobs.length && !S.mission) rollJobs();
    goDock();
    const runs = S.runs === 1 ? '1 run flown.' : S.runs + ' runs flown.';
    toast('LOGBOOK RECOVERED');
    const note = $('d_resume');
    if (note) {
      note.textContent = 'Logbook recovered. ' + runs;
      note.style.display = 'block';
    }
  } else {
    S.mode = 'title';
    show('s_title');
  }

  // Development hook. Handy for poking at the scene from the console, and
  // harmless in the shipped build.
  window.CH = { S, scene, camera, bus: { on, emit } };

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
  if (!S.mission) { toast('TAKE A JOB FIRST', 'bad'); return; }
  resetFlight();
  resetHUD();
  startLeg();
  S.mode = 'flight';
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

function tick() {
  const now = performance.now();
  // Clamped, so a tab that was backgrounded does not teleport the world.
  const dt = Math.min((now - lastFrame) / 1000, MAX_DELTA);
  lastFrame = now;
  elapsed += dt;

  const t = elapsed;
  const flying = S.mode === 'flight';

  updateSky(dt, flying);
  spinProps(dt);

  if (flying) {
    stepFlight(dt, t);
    // stepFlight may have ended the leg, in which case we are no longer flying.
    if (S.mode === 'flight') syncHUD(currentLeg());
  } else {
    idleFloat(t);
    updateIdleCamera(t);
    updateCockpit(t, null, 0);
  }

  renderer.render(scene, camera);
}

/* ============================================================
   WIRING
   ============================================================ */

function wireBus() {
  setLegEndHandler(finishLeg);
  setCastOffHandler(castOff);

  on('view:toggle', () => {
    const v = toggleView();
    toast(v === 'cockpit' ? 'COCKPIT VIEW' : 'CHASE VIEW');
    saveGame();
  });

  /* Player facing feedback. Gameplay emits facts, the UI decides the words. */

  on('wave:start', p => toast('WAVE ' + p.wave + ' INBOUND', 'bad'));

  on('wave:clear', p => toast(p.last ? 'SKIES CLEAR — RUN IT IN' : 'WAVE CLEAR', 'good'));

  on('rock:mine', p => toast('+' + p.amount + ' ' + ORE[p.ore].name.toUpperCase(), 'good'));

  on('hold:full', () => toast('HOLD FULL'));

  on('ship:damage', () => hitFlash());

  on('grabber:steal', p => {
    if (p.kind === 'ore') toast('DRIFTER TOOK ' + p.amount + ' ' + ORE[p.ore].name.toUpperCase(), 'bad');
    else if (p.kind === 'good') toast('DRIFTER TOOK A ' + GOOD_NAME[p.good].toUpperCase(), 'bad');
    else toast('DRIFTER FOUND NOTHING', 'bad');
  });

  /* Persistence at every safe point. */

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
  window.location.reload();
}

boot();
