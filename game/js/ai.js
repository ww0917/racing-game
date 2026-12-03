// Ember Circuit: the AI driver. Each opponent chases a point ahead on the racing
// line (the centreline, shifted sideways by that car's own offset), brakes for
// the bend it is about to reach, and rubber-bands a little toward the player so
// the field stays close for the whole race instead of spreading out.

import { cornerSpeed } from './car.js';
import { TRACK, nearestOnTrack, pointAtProgress } from './track.js';

/** Per-car racing line: how far left of the centreline this driver likes to sit. */
export function createDriver(car, laneOffset, skill) {
  return { car, laneOffset, skill, targetSpeed: car.topSpeed };
}

/**
 * Steering and throttle for one AI car this step. `playerProgress` is the
 * player's total progress, used only for the rubber band.
 */
export function driveAI(driver, playerProgress) {
  const car = driver.car;
  // Off the asphalt, aim at a point as far along the track as the car is far
  // from it: that makes the car rejoin at a shallow angle instead of driving
  // straight at the nearest point and crossing the road perpendicularly.
  const near = nearestOnTrack(car.x, car.y, car.trackIndex);
  const look = car.offTrack ? Math.max(30, Math.min(300, near.distance)) : 90 + car.speed * 0.55;
  const aim = pointAtProgress(car.progress + look / TRACK.length);
  // Aim at the racing line: the centreline point shifted sideways by laneOffset.
  const nx = -Math.sin(aim.angle);
  const ny = Math.cos(aim.angle);
  const tx = aim.x + nx * driver.laneOffset;
  const ty = aim.y + ny * driver.laneOffset;
  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  let diff = wantAngle - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  // Gentle gain: a hard gain saturates the wheel, and at speed a saturated
  // wheel used to spin the car clean around on a gentle bend.
  const steer = Math.max(-1, Math.min(1, diff * 1.5));

  // How far the nose is from the direction the track runs here.
  const tan = pointAtProgress(car.progress).angle;
  let headingErr = tan - car.angle;
  while (headingErr > Math.PI) headingErr -= 2 * Math.PI;
  while (headingErr < -Math.PI) headingErr += 2 * Math.PI;
  // Wrong way: pure pursuit cannot fix this (the aim point sits behind the
  // car and the wheel just flips), so turn the nose back toward the track
  // direction at a crawl instead of chasing the aim point. Only when the car
  // is actually near the road: far out in the grass the tangent points along
  // a track the car is nowhere near, and steering toward it fights the drive
  // back to the road, so the two cancel out and the car goes straight.
  if (Math.abs(headingErr) > 1.75 && near.distance < 150) {
    return { steer: Math.max(-1, Math.min(1, headingErr * 1.5)), throttle: 0.35, brake: false };
  }

  // Target speed: brake for the bend ahead, and slow right down when off the
  // road or pointing across it, so the car rejoins at a speed it can hold
  // instead of sliding straight across the asphalt and off the other side.
  let target = cornerSpeed(car, look) * driver.skill;
  if (car.offTrack) target = Math.min(target, 130);
  if (Math.abs(headingErr) > 0.7) target = Math.min(target, 110);
  // Rubber band: a car far behind the player gets a little extra pace, a car
  // far ahead eases off, so the field stays within sight of each other. It
  // only ever lifts the target a little, never past the corner speed. (Gap is
  // in laps, so 0.08 is about 470 units of road.)
  const gap = playerProgress - car.totalProgress;
  if (gap > 0.08) target = Math.min(car.topSpeed, target * 1.15);
  if (gap < -0.08) target = Math.min(target, car.topSpeed * 0.82);
  let throttle = 1;
  let brake = false;
  if (car.speed > target) {
    throttle = 0;
    brake = car.speed > target * 1.12;
  }
  return { steer, throttle, brake };
}

/**
 * The same driver, used for the player's car in screenshot scenes: it drives
 * the racing line cleanly so a staged frame looks like a real race.
 */
export function driveAutopilot(car, playerProgress) {
  return driveAI({ car, laneOffset: 0, skill: 1 }, playerProgress);
}
