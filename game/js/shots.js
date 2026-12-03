// Ember Circuit: the screenshot scenes behind ?shot=cover|start|corner|finish.
// Each one plays the real race forward from a fresh grid for a fixed, seeded
// run, steered by the same autopilot that drives the AI field, so the frame is
// what a real race looks like and the same seed always gives the same frame.

import { driveAutopilot } from './ai.js';
import { STEP } from './car.js';
import { curvatureAhead } from './track.js';
import { PHASE_FINISHED, PHASE_RACING, startRace, stepRace } from './race.js';
import { SCREEN_COUNTDOWN, SCREEN_FINISHED, SCREEN_PLAY } from './render.js';

/** Drive the player's car with the autopilot for one fixed step. */
function autoStep(race) {
  stepRace(race, driveAutopilot(race.player, race.player.totalProgress), STEP);
}

/** Run the countdown down to its last light (all three lamps lit). */
function stageStart(race) {
  startRace(race);
  let guard = 0;
  while (race.countdown > 1 && guard < 600) {
    stepRace(race, { steer: 0, throttle: 0, brake: false }, STEP);
    guard += 1;
  }
  return { screen: SCREEN_COUNTDOWN };
}

/**
 * Cover: race on until the player is on lap 2 and closing on the start/finish
 * line — the line, the lap counter, the speed and the bunched field all in view.
 */
function stageCover(race) {
  startRace(race);
  let guard = 0;
  while (guard < 60 * 240) {
    autoStep(race);
    guard += 1;
    if (race.player.lap === 2 && race.player.progress > 0.88) break;
  }
  return { screen: SCREEN_PLAY };
}

/** Corner: race on until the player is hard into a bend, skid marks and all. */
function stageCorner(race) {
  startRace(race);
  let guard = 0;
  while (guard < 60 * 60) {
    autoStep(race);
    guard += 1;
    if (Math.abs(curvatureAhead(race.player.progress, 120)) > 0.002 && race.player.speed > 240) break;
  }
  return { screen: SCREEN_PLAY };
}

/** Finish: race the whole 3 laps out to the results screen. */
function stageFinish(race) {
  startRace(race);
  let guard = 0;
  while (race.phase !== PHASE_FINISHED && guard < 60 * 400) {
    autoStep(race);
    guard += 1;
  }
  return { screen: SCREEN_FINISHED };
}

/**
 * Set `race` to the named scene (cover, start, corner or finish; any other name
 * is the cover) and return the screen to draw over it.
 */
export function stageShot(name, race) {
  if (name === 'start') return stageStart(race);
  if (name === 'corner') return stageCorner(race);
  if (name === 'finish') return stageFinish(race);
  return stageCover(race);
}

export { PHASE_RACING };
