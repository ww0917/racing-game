// Ember Circuit: the renderer. One module paints everything: grass and trees,
// the asphalt with kerbs and the chequered start line, skid marks and dust,
// the cars, speed lines, and the HUD (position, lap, speed, lap times, minimap)
// plus the title, pause and results screens. The HUD stays off the road in
// panels at the frame's edges.

import { drawCar, speedKmh } from './car.js';
import { TRACK, TRACK_HALF_WIDTH, pointAtProgress, trackBounds } from './track.js';
import { TOTAL_LAPS, formatTime, playerPosition } from './race.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_FINISHED = 'finished';

// Deterministic decoration: trees scattered off the road, fixed for every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scatterTrees() {
  const rng = mulberry32(20261203);
  const bounds = trackBounds();
  const trees = [];
  for (let i = 0; i < 260; i += 1) {
    const x = bounds.minX - 120 + rng() * (bounds.maxX - bounds.minX + 240);
    const y = bounds.minY - 120 + rng() * (bounds.maxY - bounds.minY + 240);
    let clear = true;
    for (let k = 0; k < TRACK.points.length; k += 6) {
      const [px, py] = TRACK.points[k];
      if (Math.hypot(px - x, py - y) < TRACK_HALF_WIDTH + 55) {
        clear = false;
        break;
      }
    }
    if (clear) trees.push({ x, y, r: 16 + rng() * 14 });
  }
  return trees;
}

const TREES = scatterTrees();

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const camera = { x: 0, y: 0, zoom: 0.85 };
  const skidMarks = [];
  const dust = [];
  let frame = 0;

  /** World-to-screen transform for the follow camera, centred on the player. */
  function applyCamera(player) {
    const lookX = player.x + player.vx * 0.25;
    const lookY = player.y + player.vy * 0.25;
    camera.x += (lookX - camera.x) * 0.12;
    camera.y += (lookY - camera.y) * 0.12;
    ctx.setTransform(camera.zoom, 0, 0, camera.zoom, VIEW_W / 2 - camera.x * camera.zoom, VIEW_H / 2 - camera.y * camera.zoom);
  }

  function snapCamera(player) {
    camera.x = player.x;
    camera.y = player.y;
  }

  function drawGrass() {
    ctx.fillStyle = '#3f7d3a';
    ctx.fillRect(-400, -400, 3400, 2700);
    // Mown stripes across the whole field for a kept-grounds look.
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = -400; y < 2300; y += 120) ctx.fillRect(-400, y, 3400, 60);
    // Trees, dark green blobs with a lighter crown.
    for (const tree of TREES) {
      ctx.fillStyle = '#2c5e2a';
      ctx.beginPath();
      ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a7a35';
      ctx.beginPath();
      ctx.arc(tree.x - tree.r * 0.2, tree.y - tree.r * 0.2, tree.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawKerbs() {
    const pts = TRACK.points;
    for (let i = 0; i < pts.length; i += 6) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const nx = -Math.sin(angle);
      const ny = Math.cos(angle);
      const red = Math.floor(i / 6) % 2 === 0;
      ctx.fillStyle = red ? '#d23b2e' : '#f2ede2';
      for (const side of [-1, 1]) {
        const cx = a[0] + nx * side * (TRACK_HALF_WIDTH + 7);
        const cy = a[1] + ny * side * (TRACK_HALF_WIDTH + 7);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.fillRect(-14, -7, 28, 14);
        ctx.restore();
      }
    }
  }

  function drawStartLine() {
    const at = pointAtProgress(0);
    const nx = -Math.sin(at.angle);
    const ny = Math.cos(at.angle);
    const cols = 8;
    for (let row = 0; row < 2; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        ctx.fillStyle = (row + col) % 2 === 0 ? '#111111' : '#f5f5f5';
        const across = -TRACK_HALF_WIDTH + (col / cols) * TRACK_HALF_WIDTH * 2;
        const along = row * 11 - 11;
        ctx.save();
        ctx.translate(at.x + nx * across + Math.cos(at.angle) * along, at.y + ny * across + Math.sin(at.angle) * along);
        ctx.rotate(at.angle);
        ctx.fillRect(0, 0, 11, (TRACK_HALF_WIDTH * 2) / cols);
        ctx.restore();
      }
    }
  }

  function drawTrack() {
    const pts = TRACK.points;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Asphalt.
    ctx.strokeStyle = '#3a3f46';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    // Inner tone.
    ctx.strokeStyle = '#41464e';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 26;
    ctx.stroke();
    // Edge lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    // Centre dashes.
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]);
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    drawKerbs();
    drawStartLine();
  }

  function updateMarks(cars) {
    for (const car of cars) {
      if (car.drifting) {
        const back = 14;
        const fx = Math.cos(car.angle);
        const fy = Math.sin(car.angle);
        const rx = -fy;
        const ry = fx;
        for (const side of [-1, 1]) {
          skidMarks.push({
            x1: car.x - fx * back + rx * side * 10,
            y1: car.y - fy * back + ry * side * 10,
            x2: car.x - fx * (back + 8) - car.vx * 0.03 + rx * side * 10,
            y2: car.y - fy * (back + 8) - car.vy * 0.03 + ry * side * 10,
            life: 1,
          });
        }
      }
      if (car.dust > 0) {
        dust.push({ x: car.x, y: car.y, r: 6, life: 0.8 });
      }
    }
    for (let i = skidMarks.length - 1; i >= 0; i -= 1) {
      skidMarks[i].life -= 0.004;
      if (skidMarks[i].life <= 0) skidMarks.splice(i, 1);
    }
    if (skidMarks.length > 900) skidMarks.splice(0, skidMarks.length - 900);
    for (let i = dust.length - 1; i >= 0; i -= 1) {
      dust[i].life -= 0.03;
      dust[i].r += 0.9;
      if (dust[i].life <= 0) dust.splice(i, 1);
    }
  }

  function drawMarks() {
    ctx.lineCap = 'round';
    for (const mark of skidMarks) {
      ctx.strokeStyle = `rgba(20,20,22,${0.5 * mark.life})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(mark.x1, mark.y1);
      ctx.lineTo(mark.x2, mark.y2);
      ctx.stroke();
    }
    for (const puff of dust) {
      ctx.fillStyle = `rgba(200,180,140,${0.35 * puff.life})`;
      ctx.beginPath();
      ctx.arc(puff.x, puff.y, puff.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSpeedLines(player) {
    if (player.speed < player.topSpeed * 0.78) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    const cx = VIEW_W / 2;
    const cy = VIEW_H / 2;
    for (let i = 0; i < 14; i += 1) {
      const angle = ((i * 97 + frame * 7) % 360) * (Math.PI / 180);
      const r0 = 300 + ((i * 53 + frame * 9) % 120);
      const r1 = r0 + 60;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
      ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  function panel(x, y, w, h) {
    ctx.fillStyle = 'rgba(12,16,22,0.72)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawMinimap(race) {
    const x = VIEW_W - 216;
    const y = VIEW_H - 166;
    const w = 200;
    const h = 150;
    panel(x, y, w, h);
    const bounds = trackBounds();
    const scale = Math.min((w - 24) / (bounds.maxX - bounds.minX), (h - 24) / (bounds.maxY - bounds.minY));
    const ox = x + 12 + ((w - 24) - (bounds.maxX - bounds.minX) * scale) / 2;
    const oy = y + 12 + ((h - 24) - (bounds.maxY - bounds.minY) * scale) / 2;
    const map = (wx, wy) => [ox + (wx - bounds.minX) * scale, oy + (wy - bounds.minY) * scale];
    ctx.strokeStyle = '#8a8f98';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    TRACK.points.forEach(([px, py], i) => {
      const [mx, my] = map(px, py);
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of race.cars) {
      const [mx, my] = map(car.x, car.y);
      ctx.fillStyle = car === race.player ? '#ffd23e' : car.color;
      ctx.beginPath();
      ctx.arc(mx, my, car === race.player ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0c1016';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('EMBER RIDGE', x + 12, y + h - 8);
  }

  function drawHud(race, screen) {
    const player = race.player;
    const pos = playerPosition(race);
    const lap = Math.min(player.lap, TOTAL_LAPS);
    // Top-left: position and lap.
    panel(16, 16, 216, 92);
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(`${pos}${pos === 1 ? 'st' : pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'}`, 32, 56);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`LAP ${lap}/${TOTAL_LAPS}`, 32, 88);
    ctx.fillStyle = '#9aa3ad';
    ctx.font = '15px sans-serif';
    ctx.fillText('/ 4', 96, 56);
    // Top-right: speed and lap times.
    panel(VIEW_W - 232, 16, 216, 92);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(speedKmh(player)), VIEW_W - 64, 56);
    ctx.fillStyle = '#9aa3ad';
    ctx.font = '15px sans-serif';
    ctx.fillText('km/h', VIEW_W - 30, 56);
    ctx.textAlign = 'left';
    ctx.font = '14px sans-serif';
    ctx.fillStyle = '#c8cfd6';
    const lastLap = player.lapTimes.length > 0 ? player.lapTimes[player.lapTimes.length - 1] : 0;
    ctx.fillText(`LAST ${formatTime(lastLap)}`, VIEW_W - 216, 80);
    ctx.fillText(`BEST ${formatTime(race.bestLap)}`, VIEW_W - 216, 98);
    // Race clock, centred at the top.
    ctx.fillStyle = 'rgba(12,16,22,0.72)';
    ctx.beginPath();
    ctx.roundRect(VIEW_W / 2 - 70, 16, 140, 40, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(race.time), VIEW_W / 2, 45);
    // Message banner (FINAL LAP, LAP 2/3).
    if (race.messageTime > 0 && race.message) {
      ctx.font = 'bold 34px sans-serif';
      ctx.fillStyle = '#ffd23e';
      ctx.fillText(race.message, VIEW_W / 2, 150);
    }
    // Bottom-left: controls hint.
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Arrows / WASD drive · P pause · R restart · M sound', 18, VIEW_H - 16);
    drawMinimap(race);
    if (screen === SCREEN_COUNTDOWN) {
      const shown = race.countdownShown;
      for (let i = 0; i < 3; i += 1) {
        const lit = shown <= 3 - i && shown > 0;
        ctx.fillStyle = lit ? '#ff3b30' : '#3a2020';
        ctx.beginPath();
        ctx.arc(VIEW_W / 2 - 70 + i * 70, 260, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      if (shown <= 0) {
        ctx.fillStyle = '#7CFC66';
        ctx.font = 'bold 72px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('GO!', VIEW_W / 2, 300);
      }
    }
  }

  function drawTitle(race, best) {
    ctx.fillStyle = 'rgba(10,14,20,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 84px sans-serif';
    ctx.fillText('EMBER CIRCUIT', VIEW_W / 2, 220);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('Three laps around Ember Ridge. Beat the field, beat your best lap.', VIEW_W / 2, 268);
    // The field, four cars with their names.
    ctx.font = 'bold 18px sans-serif';
    const names = ['YOU — Comet wedge', 'VIOLET — hatch', 'TEAL — longtail', 'LIME — compact'];
    names.forEach((name, i) => {
      ctx.fillStyle = race.cars[i].color;
      ctx.beginPath();
      ctx.arc(VIEW_W / 2 - 210 + i * 140, 330, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '16px sans-serif';
      ctx.fillText(name, VIEW_W / 2 - 210 + i * 140, 362);
    });
    // Big race button.
    const button = { x: VIEW_W / 2 - 130, y: 420, w: 260, h: 64 };
    ctx.fillStyle = '#ff5a2a';
    ctx.beginPath();
    ctx.roundRect(button.x, button.y, button.w, button.h, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('RACE', VIEW_W / 2, 462);
    ctx.font = '16px sans-serif';
    ctx.fillStyle = '#c8cfd6';
    ctx.fillText('Arrows / WASD to drive · Space to brake · P to pause · R to restart', VIEW_W / 2, 520);
    ctx.fillText('Enter or click RACE to start', VIEW_W / 2, 546);
    if (best > 0) {
      ctx.fillStyle = '#ffd23e';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText(`BEST LAP ${formatTime(best)}`, VIEW_W / 2, 590);
    }
    return button;
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(10,14,20,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 64px sans-serif';
    ctx.fillText('PAUSED', VIEW_W / 2, 340);
    ctx.font = '20px sans-serif';
    ctx.fillStyle = '#c8cfd6';
    ctx.fillText('P or click to resume · R to restart the race', VIEW_W / 2, 386);
  }

  function drawFinished(race, best) {
    ctx.fillStyle = 'rgba(10,14,20,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const order = race.positions;
    const panelX = VIEW_W / 2 - 300;
    const panelY = 120;
    panel(panelX, panelY, 600, 380);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23e';
    ctx.font = 'bold 44px sans-serif';
    const pos = playerPosition(race);
    ctx.fillText(pos === 1 ? 'YOU WIN!' : `FINISHED ${pos}${pos === 2 ? 'nd' : pos === 3 ? 'rd' : 'th'}`, VIEW_W / 2, panelY + 62);
    ctx.font = 'bold 20px sans-serif';
    ctx.fillStyle = '#ffffff';
    order.forEach((carIndex, rank) => {
      const car = race.cars[carIndex];
      const y = panelY + 116 + rank * 40;
      ctx.textAlign = 'left';
      ctx.fillStyle = car.color;
      ctx.fillText(`${rank + 1}.`, panelX + 30, y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(car.name, panelX + 70, y);
      ctx.textAlign = 'right';
      const time = car.finishTime > 0 ? formatTime(car.finishTime) : '—';
      ctx.fillText(time, panelX + 570, y);
      if (car === race.player) {
        ctx.strokeStyle = '#ffd23e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(panelX + 12, y - 28, 576, 36, 8);
        ctx.stroke();
      }
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#c8cfd6';
    ctx.font = '18px sans-serif';
    ctx.fillText(`BEST LAP ${formatTime(best)}`, VIEW_W / 2, panelY + 300);
    // Buttons.
    const again = { x: VIEW_W / 2 - 260, y: panelY + 316, w: 240, h: 48 };
    const title = { x: VIEW_W / 2 + 20, y: panelY + 316, w: 240, h: 48 };
    ctx.fillStyle = '#ff5a2a';
    ctx.beginPath();
    ctx.roundRect(again.x, again.y, again.w, again.h, 10);
    ctx.fill();
    ctx.fillStyle = '#2b3442';
    ctx.beginPath();
    ctx.roundRect(title.x, title.y, title.w, title.h, 10);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('RACE AGAIN', VIEW_W / 2 - 140, panelY + 346);
    ctx.fillText('TITLE', VIEW_W / 2 + 140, panelY + 346);
    return { again, title };
  }

  return {
    /** Paint one frame. Returns clickable button rects for the current screen. */
    draw(race, screen, best) {
      frame += 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      ctx.fillStyle = '#3f7d3a';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      if (screen === SCREEN_TITLE) snapCamera(race.player);
      else applyCamera(race.player);
      drawGrass();
      drawTrack();
      updateMarks(race.cars);
      drawMarks();
      for (const car of race.cars) drawCar(ctx, car, car === race.player);
      drawSpeedLines(race.player);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      let buttons = null;
      if (screen === SCREEN_TITLE) {
        buttons = { race: drawTitle(race, best) };
      } else {
        drawHud(race, screen);
        if (screen === SCREEN_PAUSED) drawPaused();
        if (screen === SCREEN_FINISHED) buttons = drawFinished(race, best);
      }
      return buttons;
    },
    snapCamera,
  };
}
