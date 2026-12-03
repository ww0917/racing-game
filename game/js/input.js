// Ember Circuit: input. Keyboard (arrows or WASD, Space to confirm, P to pause,
// R to restart) and mouse (click buttons, and the canvas reports where the
// pointer is for hover states). One module, no game logic inside.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'confirm',
  Enter: 'confirm',
  KeyP: 'pause',
  Escape: 'pause',
  KeyR: 'restart',
};

export function createInput(canvas) {
  const keys = new Set();
  const actions = { bits: 0 };
  const mouse = { x: 0, y: 0, clicked: false, clickX: 0, clickY: 0 };

  function onKeyDown(event) {
    const action = KEYMAP[event.code];
    if (action === undefined) return;
    event.preventDefault();
    if (event.repeat) return;
    keys.add(action);
    if (action === 'confirm') actions.bits |= ACTION_CONFIRM;
    if (action === 'pause') actions.bits |= ACTION_PAUSE;
    if (action === 'restart') actions.bits |= ACTION_RESTART;
  }
  function onKeyUp(event) {
    const action = KEYMAP[event.code];
    if (action !== undefined) keys.delete(action);
  }
  function onMouseMove(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    mouse.y = ((event.clientY - rect.top) / rect.height) * canvas.height;
  }
  function onMouseDown(event) {
    onMouseMove(event);
    mouse.clicked = true;
    mouse.clickX = mouse.x;
    mouse.clickY = mouse.y;
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);

  return {
    /** Steering and pedals this frame: { steer: -1..1, throttle: 0..1, brake }. */
    control() {
      const left = keys.has('left') ? 1 : 0;
      const right = keys.has('right') ? 1 : 0;
      return {
        steer: right - left,
        throttle: keys.has('up') ? 1 : 0,
        brake: keys.has('down'),
      };
    },
    /** One-shot actions since the last call (confirm/pause/restart bits). */
    takeActions() {
      const bits = actions.bits;
      actions.bits = 0;
      return bits;
    },
    /** One-shot mouse click since the last call, in canvas pixels, or null. */
    takeClick() {
      if (!mouse.clicked) return null;
      mouse.clicked = false;
      return { x: mouse.clickX, y: mouse.clickY };
    },
    mouse,
    keys,
  };
}

/** True when a point is inside a rectangle (for canvas buttons). */
export function hitRect(point, rect) {
  return point !== null && point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
}
