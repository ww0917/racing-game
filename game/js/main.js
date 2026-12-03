// Ember Circuit: boot and the one loop. Input is read every frame, the race
// advances in fixed 1/60 s steps (several in a slow frame, none in a fast one),
// and the renderer paints what is there. The game moves between five screens:
// title, countdown, play, paused and finished.
//
// ?shot=cover|start|corner|finish (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady for a
// screenshot. ?seed=N fixes the race (AI lanes and decoration are seeded).

import { createAudio } from './audio.js';
import { driveAutopilot } from './ai.js';
import { STEP } from './car.js';
import { ACTION_CONFIRM, ACTION_PAUSE, ACTION_RESTART, createInput, hitRect } from './input.js';
import { createRace, formatTime, PHASE_COUNTDOWN, PHASE_FINISHED, PHASE_RACING, PHASE_TITLE, playerPosition, startRace, stepRace, toTitle } from './race.js';
import { createRenderer, SCREEN_COUNTDOWN, SCREEN_FINISHED, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, VIEW_H, VIEW_W } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;
const BEST_KEY = 'ember-circuit-best-lap-ms';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : 20261203;
// ?demo=1 is the attract mode: the player's car drives itself, so the whole
// race can be watched (and the full lap and finish flow exercised) hands-free.
const demo = params.get('demo') === '1';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const race = createRace();
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas);

function readBest() {
  try {
    return (Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0) / 1000;
  } catch {
    return 0;
  }
}

function saveBest(seconds) {
  try {
    window.localStorage.setItem(BEST_KEY, String(Math.round(seconds * 1000)));
  } catch {
    // Storage can be off: the best lap then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, race);
  // Snap the follow camera onto the player before the first paint, or the
  // frame shows wherever the camera started instead of the race.
  renderer.snapCamera(race.player);
  let painted = 0;
  function paint() {
    renderer.draw(race, scene.screen, race.bestLap || readBest());
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = SCREEN_TITLE;
  let best = readBest();
  let buttons = null;
  let accumulator = 0;
  let last = performance.now();
  let lastCountdownShown = -1;
  let lastLapShown = 1;
  let announcedFinish = false;

  function announce(message) {
    document.getElementById('status').textContent = message;
  }

  function beginRace() {
    audio.ensure();
    startRace(race);
    screen = SCREEN_COUNTDOWN;
    lastCountdownShown = 4;
    lastLapShown = 1;
    announcedFinish = false;
    announce('Lights out soon. Three laps of Ember Ridge.');
  }

  function endRace() {
    screen = SCREEN_FINISHED;
    if (race.bestLap > 0 && (best === 0 || race.bestLap < best)) {
      best = race.bestLap;
      saveBest(best);
    }
    audio.finish();
    announce(`Finished ${playerPosition(race)} of 4. Best lap ${formatTime(race.bestLap)}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (click !== null) audio.ensure();
    if (screen === SCREEN_TITLE) {
      if ((actions & ACTION_CONFIRM) || (click !== null && buttons && buttons.race && hitRect(click, buttons.race))) beginRace();
      return;
    }
    if (screen === SCREEN_FINISHED) {
      if (actions & ACTION_RESTART) beginRace();
      else if (click !== null && buttons) {
        if (buttons.again && hitRect(click, buttons.again)) beginRace();
        else if (buttons.title && hitRect(click, buttons.title)) {
          toTitle(race);
          screen = SCREEN_TITLE;
        }
      } else if (actions & ACTION_CONFIRM) {
        toTitle(race);
        screen = SCREEN_TITLE;
      }
      return;
    }
    if (actions & ACTION_RESTART) {
      beginRace();
      return;
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY || screen === SCREEN_COUNTDOWN) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = race.phase === PHASE_COUNTDOWN ? SCREEN_COUNTDOWN : SCREEN_PLAY;
        announce('Racing.');
      }
    }
  }

  function step() {
    if (screen === SCREEN_TITLE || screen === SCREEN_PAUSED || screen === SCREEN_FINISHED) return;
    if (race.phase === PHASE_COUNTDOWN) {
      stepRace(race, { steer: 0, throttle: 0, brake: false }, STEP);
      if (race.countdownShown !== lastCountdownShown) {
        lastCountdownShown = race.countdownShown;
        if (race.countdownShown > 0) audio.countdown(false);
        else audio.countdown(true);
      }
      if (race.phase === PHASE_RACING) screen = SCREEN_PLAY;
      return;
    }
    stepRace(race, demo ? driveAutopilot(race.player, race.player.totalProgress) : input.control(), STEP);
    const player = race.player;
    audio.update(player.speed, player.topSpeed, player.throttle, player.drifting);
    if (player.lap !== lastLapShown) {
      lastLapShown = player.lap;
      if (player.lap <= 3) audio.lap();
    }
    if (race.phase === PHASE_FINISHED && !announcedFinish) {
      announcedFinish = true;
      endRace();
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    while (accumulator >= STEP && screen !== SCREEN_TITLE && screen !== SCREEN_PAUSED && screen !== SCREEN_FINISHED) {
      step();
      accumulator -= STEP;
    }
    if (screen === SCREEN_TITLE || screen === SCREEN_PAUSED || screen === SCREEN_FINISHED) accumulator = 0;
    buttons = renderer.draw(race, screen, best);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  // The M key toggles sound without leaving the game.
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyM' && !event.repeat) audio.toggle();
  });

  // A read-only handle for testing and for the attract-mode overlay.
  window.__ember = { race, get screen() { return screen; }, get best() { return best; } };

  announce('Ember Circuit. Press Enter or click RACE to start.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
