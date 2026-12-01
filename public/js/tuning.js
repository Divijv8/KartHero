// Live sliders for the physics numbers (press T). Changes are kept in this browser;
// "Copy" puts them on the clipboard so they can go into TUNING in shared/kart.js.
import { TUNING } from './shared/kart.js';

const STORE = 'karthero-tuning-2';
const defaults = { ...TUNING };

export function createTuning(panel) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    for (const k of Object.keys(defaults)) if (Number.isFinite(saved[k])) TUNING[k] = saved[k];
  } catch {
    // No storage: use the defaults.
  }
  const save = () => {
    const changed = Object.fromEntries(Object.entries(TUNING).filter(([k, v]) => v !== defaults[k]));
    try {
      localStorage.setItem(STORE, JSON.stringify(changed));
    } catch {
      // Not kept after a reload.
    }
    return changed;
  };

  function render() {
    panel.replaceChildren();
    for (const key of Object.keys(defaults)) {
      const label = document.createElement('label');
      const range = document.createElement('input');
      const out = document.createElement('output');
      range.type = 'range';
      range.min = 0;
      range.max = defaults[key] * 2.5;
      range.step = defaults[key] / 50;
      range.value = TUNING[key];
      const show = () => (out.textContent = String(+TUNING[key].toFixed(2)));
      range.oninput = () => {
        TUNING[key] = +range.value;
        show();
        save();
      };
      range.onchange = () => range.blur(); // give the arrow keys back to driving
      show();
      label.append(key, range, out);
      panel.append(label);
    }
    const copy = document.createElement('button');
    copy.textContent = 'Copy changes';
    copy.onclick = async () => {
      copy.blur();
      const text = JSON.stringify(save(), null, 2);
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = 'Copied';
      } catch {
        prompt('Copy these values:', text);
      }
    };
    const reset = document.createElement('button');
    reset.textContent = 'Reset all';
    reset.onclick = () => {
      Object.assign(TUNING, defaults);
      save();
      render();
    };
    panel.append(copy, reset);
  }
  let own = null;
  return {
    /** Online everyone drives with the normal numbers. */
    suspend() {
      own ??= { ...TUNING };
      Object.assign(TUNING, defaults);
      panel.hidden = true;
    },
    resume() {
      if (own) Object.assign(TUNING, own);
      own = null;
    },
    toggle() {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) render();
    },
  };
}
