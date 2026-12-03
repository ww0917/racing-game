// Ember Circuit: the track. A closed loop built from a Catmull-Rom spline through
// hand-placed control points, sampled into a dense centreline. Everything else asks
// this module where the road is: nearest point, progress around a lap, tangent, and
// whether a position is on the asphalt or off in the grass.

export const TRACK_HALF_WIDTH = 58;
export const LAP_CHECKPOINTS = [0.25, 0.5, 0.75];

// Control points of the "Ember Ridge" circuit: a long start straight, a hairpin,
// a fast S, a tightening right-hander and a sweeping final corner back onto the
// straight. World units are pixels; the world is about 2600 x 1900.
const CONTROL_POINTS = [
  [300, 1450],
  [300, 900],
  [420, 480],
  [850, 330],
  [1350, 380],
  [1750, 300],
  [2150, 480],
  [2350, 900],
  [2200, 1350],
  [1750, 1520],
  [1250, 1400],
  [900, 1620],
  [550, 1650],
];

const SAMPLE_COUNT = 720;

/** One Catmull-Rom segment between p1 and p2, with p0 and p3 as neighbours. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

function buildCentreline() {
  const points = [];
  const n = CONTROL_POINTS.length;
  const perSegment = Math.floor(SAMPLE_COUNT / n);
  for (let i = 0; i < n; i += 1) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let j = 0; j < perSegment; j += 1) points.push(catmullRom(p0, p1, p2, p3, j / perSegment));
  }
  // Cumulative arc length, so progress is measured in metres along the road.
  const cumulative = [0];
  for (let i = 1; i <= points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i % points.length];
    cumulative.push(cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { points, cumulative, length: cumulative[points.length] };
}

export const TRACK = buildCentreline();

/** World bounds of the whole circuit, for the camera and the minimap. */
export function trackBounds() {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of TRACK.points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

/** Centreline point and tangent at lap progress `p` in [0, 1). */
export function pointAtProgress(p) {
  const target = ((p % 1) + 1) % 1 * TRACK.length;
  const pts = TRACK.points;
  const cum = TRACK.cumulative;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  const j = (i + 1) % pts.length;
  const segLen = cum[i + 1] - cum[i] || 1;
  const t = (target - cum[i]) / segLen;
  const x = pts[i][0] + (pts[j][0] - pts[i][0]) * t;
  const y = pts[i][1] + (pts[j][1] - pts[i][1]) * t;
  const angle = Math.atan2(pts[j][1] - pts[i][1], pts[j][0] - pts[i][0]);
  return { x, y, angle, index: i };
}

/**
 * Nearest centreline sample to (x, y), starting the search near `hintIndex` (the
 * caller's last answer) so a moving car costs a small local scan, not a full loop.
 * Returns the sample index, the distance to the centreline and the lap progress.
 */
export function nearestOnTrack(x, y, hintIndex) {
  const pts = TRACK.points;
  const n = pts.length;
  const hint = Number.isInteger(hintIndex) ? hintIndex : 0;
  let best = -1;
  let bestDist = Infinity;
  // Coarse pass over a window around the hint, not the whole track: sections
  // of the loop run parallel, and a global search can snap the car onto the
  // wrong one when it goes off the asphalt. The car cannot travel a sixth of
  // the track in one step, so a +/-128-sample window always contains it.
  for (let k = -128; k <= 128; k += 4) {
    const i = (hint + k + n) % n;
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  for (let k = -8; k <= 8; k += 1) {
    const i = (best + k + n) % n;
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return { index: best, distance: Math.sqrt(bestDist), progress: TRACK.cumulative[best] / TRACK.length };
}

/** True when (x, y) is on the asphalt (a little past the white edge line). */
export function isOnTrack(x, y, hintIndex) {
  return nearestOnTrack(x, y, hintIndex).distance <= TRACK_HALF_WIDTH + 4;
}

/** Signed lateral offset from the centreline: positive is to the left of travel. */
export function lateralOffset(x, y, hintIndex) {
  const near = nearestOnTrack(x, y, hintIndex);
  const at = pointAtProgress(near.progress);
  const dx = x - at.x;
  const dy = y - at.y;
  const nx = -Math.sin(at.angle);
  const ny = Math.cos(at.angle);
  return dx * nx + dy * ny;
}

/** Curvature ahead of a progress point: mean turn per metre over the next `look` metres. */
export function curvatureAhead(progress, look) {
  const a0 = pointAtProgress(progress).angle;
  const a1 = pointAtProgress(progress + look / TRACK.length).angle;
  let d = a1 - a0;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d / Math.max(look, 1);
}
