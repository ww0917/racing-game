// Ember Circuit: the car. One module owns how a car moves and how it looks:
// arcade physics (forward drive, speed-sensitive steering, drift with lateral
// slip, off-track drag) and a top-down body drawn from its silhouette type, so
// the four cars are told apart by shape as well as colour.

import { TRACK_HALF_WIDTH, curvatureAhead, lateralOffset, nearestOnTrack, pointAtProgress } from './track.js';

export const STEP = 1 / 60;

// Car silhouettes: wedge (pointed nose, big spoiler), hatch (short, upright roof),
// longtail (long rear deck), compact (short and boxy). Each has its own colour.
export const CAR_TYPES = {
  wedge: { length: 46, width: 24, nose: 10, spoiler: true, roof: 0.42 },
  hatch: { length: 42, width: 25, nose: 6, spoiler: false, roof: 0.55 },
  longtail: { length: 52, width: 23, nose: 7, spoiler: true, roof: 0.34 },
  compact: { length: 38, width: 24, nose: 5, spoiler: false, roof: 0.5 },
};

export function createCar(spec) {
  return {
    name: spec.name,
    color: spec.color,
    dark: spec.dark,
    type: CAR_TYPES[spec.type],
    topSpeed: spec.topSpeed,
    accel: spec.accel,
    grip: spec.grip,
    x: 0,
    y: 0,
    angle: 0,
    vx: 0,
    vy: 0,
    speed: 0,
    steer: 0,
    throttle: 0,
    braking: false,
    offTrack: false,
    drifting: false,
    lap: 1,
    progress: 0,
    totalProgress: 0,
    trackIndex: 0,
    finished: false,
    finishTime: 0,
    lapTimes: [],
    lapStart: 0,
    checkpoints: [false, false, false],
    prevProgress: 0,
    skid: 0,
    dust: 0,
  };
}

/** Place a car on the grid: behind the start line, offset across the road. */
export function placeOnGrid(car, slot, slots) {
  const start = pointAtProgress(0);
  // Grid slots sit 40 across and 60 between rows: comfortably wider than the
  // 34-unit car-separation distance, so no car starts inside another's push
  // radius (at exactly 34 the separation damp fired every step and the whole
  // field crawled at ~12 u/s).
  const across = (slot - (slots - 1) / 2) * 40;
  const behind = Math.floor(slot / 2) * 60 + 30;
  const nx = -Math.sin(start.angle);
  const ny = Math.cos(start.angle);
  car.x = start.x + nx * across - Math.cos(start.angle) * behind;
  car.y = start.y + ny * across - Math.sin(start.angle) * behind;
  car.angle = start.angle;
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.lap = 1;
  car.progress = 0;
  car.totalProgress = 0;
  car.trackIndex = 0;
  // The grid sits just behind the line, so lap-local progress starts near 1:
  // record it, so the first start-line crossing is not mistaken for a lap.
  const near = nearestOnTrack(car.x, car.y, 0);
  car.progress = near.progress;
  car.prevProgress = near.progress;
  car.trackIndex = near.index;
  // Point along the tangent where the car actually sits, not the start-line
  // tangent: the grid is on the final corner, and the two differ.
  car.angle = pointAtProgress(near.progress).angle;
  car.finished = false;
  car.finishTime = 0;
  car.lapTimes = [];
  car.lapStart = 0;
  car.checkpoints = [false, false, false];
}

/** Speed in km/h for the HUD (1 world unit is treated as 0.25 m). */
export function speedKmh(car) {
  return Math.round(car.speed * 0.25 * 3.6);
}

/**
 * Advance one car a fixed step. `control` is { steer: -1..1, throttle: 0..1,
 * brake: boolean }. Returns nothing; the car's skid/dust timers are for render.
 */
export function stepCar(car, control, dt) {
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;
  let forward = car.vx * fx + car.vy * fy;
  let lateral = car.vx * rx + car.vy * ry;

  const near = nearestOnTrack(car.x, car.y, car.trackIndex);
  car.trackIndex = near.index;
  car.progress = near.progress;
  car.offTrack = near.distance > TRACK_HALF_WIDTH + 4;

  // Drive: throttle pushes forward, brake sheds speed fast, reverse is slow.
  const top = car.offTrack ? car.topSpeed * 0.42 : car.topSpeed;
  if (control.throttle > 0 && forward < top) {
    forward += car.accel * (car.offTrack ? 0.45 : 1) * control.throttle * dt;
    if (forward > top) forward = top;
  }
  if (control.brake) {
    if (forward > 0) forward -= car.accel * 2.4 * dt;
    else forward = Math.max(forward - car.accel * 0.8 * dt, -car.topSpeed * 0.28);
  }
  // Rolling drag and grass drag bleed speed away.
  forward -= forward * (car.offTrack ? 0.55 : 0.12) * dt;
  if (Math.abs(forward) < 2 && control.throttle === 0) forward = 0;

  // Steering: sharper at low speed, gentle at full speed; reversing flips it.
  // The turn rate is bounded (1.5 rad/s) and only ramps with speed at the low
  // end, so a crawling car can still rotate. Scaling the rate with speed made
  // a small wheel input turn the car far faster than the bend needed, so it
  // over-rotated through every corner and spun.
  const steerAuthority = 2.0 / (1 + Math.abs(forward) / 260);
  const steerTarget = control.steer * steerAuthority * (forward < 0 ? -1 : 1);
  car.steer += (steerTarget - car.steer) * Math.min(1, dt * 10);
  const speedFactor = Math.max(0.3, Math.min(1, Math.abs(forward) / 120));
  const turn = Math.max(-1.5, Math.min(1.5, car.steer * 1.5 * speedFactor));
  car.angle += turn * dt * (forward < 0 ? -1 : 1);

  // Drift: hard steering at speed keeps lateral slip alive; grip kills it.
  // The grip penalty for drifting is mild on purpose: a heavy penalty fed
  // back into more slide and spun the car on gentle bends.
  const driftFactor = Math.min(1, Math.abs(car.steer) * Math.abs(forward) / 320);
  const grip = car.offTrack ? car.grip * 0.35 : car.grip * (1 - driftFactor * 0.3);
  lateral -= lateral * Math.min(1, grip * dt);
  car.drifting = Math.abs(lateral) > 55 && Math.abs(forward) > 120;
  if (car.drifting) car.skid = 0.35;
  else car.skid = Math.max(0, car.skid - dt);
  if (car.offTrack && Math.abs(forward) > 60) car.dust = 0.3;
  else car.dust = Math.max(0, car.dust - dt);

  car.vx = fx * forward + rx * lateral;
  car.vy = fy * forward + ry * lateral;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  car.throttle = control.throttle;
  car.braking = control.brake;
}

/** Push two overlapping cars apart so the field never drives through itself. */
export function separateCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = 34;
  if (dist === 0 || dist >= min) return;
  const push = (min - dist) / 2;
  const nx = dx / dist;
  const ny = dy / dist;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  // Only bleed speed on a real overlap: a hair's-width touch (floating-point
  // noise at the threshold) must not damp both cars every step.
  if (min - dist <= 1) return;
  const damp = 0.85;
  a.vx *= damp;
  a.vy *= damp;
  b.vx *= damp;
  b.vy *= damp;
}

/** How fast this car should go through the bend ahead (for the AI driver). */
export function cornerSpeed(car, lookAhead) {
  const curve = Math.abs(curvatureAhead(car.progress, lookAhead));
  const base = car.topSpeed;
  if (curve < 0.0004) return base;
  if (curve < 0.0012) return base * 0.82;
  if (curve < 0.0025) return base * 0.62;
  return base * 0.46;
}

/** Draw one car top-down: body silhouette, roof, spoiler, wheels, number. */
export function drawCar(ctx, car, isPlayer) {
  const t = car.type;
  const L = t.length;
  const W = t.width;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);
  // Soft shadow under the car.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  roundRect(ctx, -L / 2 + 2, -W / 2 + 3, L, W, 7);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#14161a';
  const wheelW = 9;
  const wheelH = 5;
  ctx.fillRect(L * 0.28, -W / 2 - 2, wheelW, wheelH);
  ctx.fillRect(L * 0.28, W / 2 - 3, wheelW, wheelH);
  ctx.fillRect(-L * 0.32, -W / 2 - 2, wheelW, wheelH);
  ctx.fillRect(-L * 0.32, W / 2 - 3, wheelW, wheelH);
  // Body: pointed nose for the wedge, flat for the rest.
  ctx.fillStyle = car.color;
  ctx.beginPath();
  ctx.moveTo(-L / 2, -W / 2 + 3);
  ctx.lineTo(L / 2 - t.nose, -W / 2);
  ctx.lineTo(L / 2, -W / 2 + 6);
  ctx.lineTo(L / 2, W / 2 - 6);
  ctx.lineTo(L / 2 - t.nose, W / 2);
  ctx.lineTo(-L / 2, W / 2 - 3);
  ctx.closePath();
  ctx.fill();
  // Roof and windshield.
  ctx.fillStyle = car.dark;
  roundRect(ctx, -L * t.roof * 0.5, -W * 0.32, L * t.roof, W * 0.64, 5);
  ctx.fill();
  ctx.fillStyle = 'rgba(180,220,255,0.55)';
  ctx.fillRect(L * 0.08, -W * 0.3, 7, W * 0.6);
  // Spoiler for the racy silhouettes.
  if (t.spoiler) {
    ctx.fillStyle = car.dark;
    ctx.fillRect(-L / 2 - 3, -W / 2 - 1, 5, W + 2);
  }
  // Racing number on the roof.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(car.number || '', 0, 0);
  // Player marker: a small chevron above the car.
  if (isPlayer) {
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.moveTo(0, -W / 2 - 14);
    ctx.lineTo(-7, -W / 2 - 24);
    ctx.lineTo(7, -W / 2 - 24);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export { lateralOffset, pointAtProgress };
