// Keyboard, gamepad and touch, merged into one { throttle, brake, steer, handbrake, back } input,
// plus one-off presses of the item buttons (use, swap).
const KEYS = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'brake', KeyS: 'brake',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  Space: 'use',
  ShiftLeft: 'handbrake', ShiftRight: 'handbrake', KeyX: 'handbrake',
  KeyQ: 'back',
  KeyE: 'swap', Tab: 'swap',
};

export const isTouch = matchMedia('(pointer: coarse)').matches;

/** onKey is called with the code of any other key pressed (reset, tuning). */
export function createInput(onKey) {
  const held = new Set(); // physical sources, so two keys for one action don't clash
  const actions = { up: 0, brake: 0, left: 0, right: 0, use: 0, handbrake: 0, back: 0, swap: 0 };
  let useWaiting = false; // one press of the item button
  let padUse = false;
  let swapWaiting = false; // one press of the swap button
  let padSwap = false;
  const set = (source, action, down) => {
    if (down === held.has(source)) return;
    if (down) held.add(source);
    else held.delete(source);
    actions[action] += down ? 1 : -1;
    if (down && action === 'use') useWaiting = true;
    if (down && action === 'swap') swapWaiting = true;
  };
  const releaseAll = () => {
    held.clear();
    for (const a of Object.keys(actions)) actions[a] = 0;
    for (const b of document.querySelectorAll('#touch .down')) b.classList.remove('down');
  };

  addEventListener('keydown', (e) => {
    if (e.target.closest?.('#tuning, .panel, #start, #join')) return;
    const action = KEYS[e.code];
    if (action) {
      e.preventDefault();
      if (!e.repeat) set(e.code, action, true);
    } else if (!e.repeat) onKey(e.code);
  });
  addEventListener('keyup', (e) => KEYS[e.code] && set(e.code, KEYS[e.code], false));
  addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', releaseAll);

  for (const button of document.querySelectorAll('#touch [data-key]')) {
    const action = button.dataset.key;
    const change = (down) => (e) => {
      e.preventDefault();
      if (down) button.setPointerCapture(e.pointerId);
      button.classList.toggle('down', down);
      set(`touch-${action}`, action, down);
    };
    button.addEventListener('pointerdown', change(true));
    button.addEventListener('pointerup', change(false));
    button.addEventListener('pointercancel', change(false));
    button.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  return {
    /** True once per press of the item button. */
    takeUse() {
      const use = useWaiting;
      useWaiting = false;
      return use;
    },
    holdUse() {
      useWaiting = true;
    },
    /** True once per press of the swap button. */
    takeSwap() {
      const swap = swapWaiting;
      swapWaiting = false;
      return swap;
    },
    holdSwap() {
      swapWaiting = true;
    },
    read() {
      const input = {
        throttle: actions.up || (isTouch && !actions.brake) ? 1 : 0,
        brake: actions.brake ? 1 : 0,
        steer: (actions.right ? 1 : 0) - (actions.left ? 1 : 0),
        handbrake: actions.handbrake > 0,
        back: actions.back > 0,
      };
      const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
      if (pad) {
        const stick = pad.axes[0];
        if (Math.abs(stick) > 0.15) input.steer = stick;
        input.throttle = Math.max(input.throttle, pad.buttons[7].value, pad.buttons[0].value);
        input.brake = Math.max(input.brake, pad.buttons[6].value, pad.buttons[1].value);
        input.handbrake ||= pad.buttons[4].pressed;
        input.back ||= pad.buttons[3].pressed;
        const using = pad.buttons[2].pressed || pad.buttons[5].pressed;
        if (using && !padUse) useWaiting = true;
        padUse = using;
        const swapping = pad.buttons[12]?.pressed || pad.buttons[13]?.pressed; // d-pad up or down
        if (swapping && !padSwap) swapWaiting = true;
        padSwap = swapping;
      }
      return input;
    },
  };
}
