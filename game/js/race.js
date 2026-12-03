// Ember Circuit: the race. One module owns the race state machine — countdown,
// laps, checkpoints, positions and times — and the four-car field. It steps the
// cars, works out who crossed what, and tells the renderer what to show.

import { createCar, placeOnGrid, separateCars, stepCar, STEP } from './car.js';
import { createDriver, driveAI } from './ai.js';
import { LAP_CHECKPOINTS } from './track.js';

export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3;

export const PHASE_TITLE = 'title';
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_FINISHED = 'finished';

const FIELD = [
  { name: 'YOU', color: '#ff5a2a', dark: '#a32e10', type: 'wedge', topSpeed: 430, accel: 300, grip: 5.2, lane: 0, skill: 1 },
  { name: 'VIOLET', color: '#8b5cf6', dark: '#4c2a9e', type: 'hatch', topSpeed: 424, accel: 295, grip: 5.4, lane: -22, skill: 0.99 },
  { name: 'TEAL', color: '#14b8a6', dark: '#0a6e63', type: 'longtail', topSpeed: 436, accel: 285, grip: 5.0, lane: 22, skill: 0.98 },
  { name: 'LIME', color: '#84cc16', dark: '#4d7c0f', type: 'compact', topSpeed: 418, accel: 310, grip: 5.6, lane: 10, skill: 1 },
];

export function createRace() {
  const cars = FIELD.map((spec, i) => {
    const car = createCar(spec);
    car.number = String(i + 1);
    return car;
  });
  const drivers = cars.slice(1).map((car, i) => createDriver(car, FIELD[i + 1].lane, FIELD[i + 1].skill));
  return {
    phase: PHASE_TITLE,
    cars,
    drivers,
    player: cars[0],
    countdown: 0,
    countdownShown: 0,
    time: 0,
    bestLap: 0,
    positions: [0, 1, 2, 3],
    message: '',
    messageTime: 0,
    raceOver: false,
  };
}

/** Set the grid and start the lights. */
export function startRace(race) {
  race.cars.forEach((car, i) => placeOnGrid(car, i, race.cars.length));
  race.phase = PHASE_COUNTDOWN;
  race.countdown = COUNTDOWN_SECONDS;
  race.countdownShown = COUNTDOWN_SECONDS + 1;
  race.time = 0;
  race.bestLap = 0;
  race.raceOver = false;
  race.message = '';
  race.messageTime = 0;
}

/** Back to the title screen. */
export function toTitle(race) {
  race.phase = PHASE_TITLE;
  race.message = '';
}

/** Lap progress of a car, counting completed laps, for ranking the field. */
export function totalProgressOf(car) {
  return (car.lap - 1) + car.progress;
}

/** Rank the cars by total progress; returns car indexes in race order. */
export function rankCars(cars) {
  return cars
    .map((car, i) => ({ i, score: totalProgressOf(car) + (car.finished ? 10 : 0) }))
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.i);
}

/** Format seconds as M:SS.mmm for lap times. */
export function formatTime(seconds) {
  if (!seconds || seconds <= 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

function showMessage(race, text) {
  race.message = text;
  race.messageTime = 2.5;
}

/** One fixed step of the race. `playerControl` is { steer, throttle, brake }. */
export function stepRace(race, playerControl, dt) {
  if (race.phase === PHASE_COUNTDOWN) {
    race.countdown -= dt;
    const shown = Math.ceil(race.countdown);
    if (shown !== race.countdownShown) {
      race.countdownShown = shown;
      if (shown <= 0) {
        race.phase = PHASE_RACING;
        race.time = 0;
        race.cars.forEach((car) => {
          car.lapStart = 0;
        });
      }
    }
    return;
  }
  if (race.phase !== PHASE_RACING) return;

  race.time += dt;
  if (race.messageTime > 0) race.messageTime -= dt;

  // Player first, then the AI field.
  const player = race.player;
  if (!player.finished) stepCar(player, playerControl, dt);
  for (const driver of race.drivers) {
    const car = driver.car;
    if (!car.finished) stepCar(car, driveAI(driver, totalProgressOf(player)), dt);
  }
  // Keep cars from driving through each other.
  for (let i = 0; i < race.cars.length; i += 1) {
    for (let j = i + 1; j < race.cars.length; j += 1) separateCars(race.cars[i], race.cars[j]);
  }

  // Lap and checkpoint bookkeeping for every car. Checkpoints are marked only
  // when the car drives forward past them (never on the wrap step, and never
  // from the grid, which sits just behind the line at progress near 1).
  for (const car of race.cars) {
    if (car.finished) continue;
    const prevLocal = car.prevProgress;
    const curLocal = car.progress;
    car.prevProgress = curLocal;
    car.totalProgress = totalProgressOf(car);
    if (curLocal >= prevLocal) {
      for (let c = 0; c < LAP_CHECKPOINTS.length; c += 1) {
        if (!car.checkpoints[c] && prevLocal < LAP_CHECKPOINTS[c] && curLocal >= LAP_CHECKPOINTS[c]) {
          car.checkpoints[c] = true;
        }
      }
    }
    // Crossing the start line: progress wrapped from near 1 to near 0.
    if (prevLocal > 0.9 && curLocal < 0.08 && car.checkpoints.every(Boolean)) {
      const lapTime = race.time - car.lapStart;
      car.lapTimes.push(lapTime);
      if (car === player) {
        if (race.bestLap === 0 || lapTime < race.bestLap) race.bestLap = lapTime;
        if (car.lap === TOTAL_LAPS - 1) showMessage(race, 'FINAL LAP');
        else if (car.lap < TOTAL_LAPS) showMessage(race, `LAP ${car.lap + 1}/${TOTAL_LAPS}`);
      }
      car.lap += 1;
      car.lapStart = race.time;
      car.checkpoints = [false, false, false];
      car.totalProgress = totalProgressOf(car);
      if (car.lap > TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = race.time;
        if (car === player) {
          race.phase = PHASE_FINISHED;
          race.raceOver = true;
          // Project the rest of the field's finish from their own lap pace, so
          // the results board shows times instead of dashes. They are a few
          // seconds behind, not laps, so the projection is close to the truth.
          for (const other of race.cars) {
            if (other === player || other.finishTime > 0) continue;
            const pace = other.lapTimes.length > 0
              ? other.lapTimes.reduce((a, b) => a + b, 0) / other.lapTimes.length
              : race.bestLap || 22;
            const remaining = TOTAL_LAPS - totalProgressOf(other);
            other.finishTime = race.time + Math.max(0, remaining) * pace;
          }
        }
      }
    }
  }

  race.positions = rankCars(race.cars);
}

/** The player's current position (1-4). */
export function playerPosition(race) {
  return race.positions.indexOf(0) + 1;
}
