// The character builder: pick a colour, eyes, a mouth and a hat, or shuffle. Every
// choice is shown as a face (yours with that one part changed), so you pick by look.
// The preview shows it big and at the sizes it has in a game, down to the slim bar's.

import { FACE_COLOURS, EYES, MOUTHS, HATS, randomFace } from '../game/faces.js';
import { faceSVG } from '../render/face.js';
import { icon } from './icons.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// A face on its disc, as HTML: `size` in px (the CSS draws the disc in its colour).
export const faceDisc = (f, size, cls = '') => `<span class="face-disc ${cls}" style="--c: ${FACE_COLOURS[f.c]}; --s: ${size}px">${faceSVG(f)}</span>`;

const ROWS = [
  { key: 'c', label: 'Colour', names: FACE_COLOURS.map((_, i) => `Colour ${i + 1}`) },
  { key: 'e', label: 'Eyes', names: EYES },
  { key: 'm', label: 'Mouth', names: MOUTHS },
  { key: 'h', label: 'Hat', names: HATS },
];

// Opens the builder on `start`. Resolves with the new face, or null if closed without Done.
export function openFaceBuilder(start) {
  return new Promise((resolve) => {
    let face = { ...start };
    const layer = el('div', 'modal-backdrop top face-layer');
    const box = layer.appendChild(el('div', 'modal face-modal'));
    box.appendChild(el('h2', null, 'Your character'));
    const preview = box.appendChild(el('div', 'face-preview'));
    const rows = ROWS.map((r) => {
      const row = box.appendChild(el('div', 'face-row'));
      row.appendChild(el('div', 'face-row-label', r.label));
      const grid = row.appendChild(el('div', 'face-grid'));
      grid.setAttribute('role', 'radiogroup');
      grid.setAttribute('aria-label', r.label);
      const btns = r.names.map((name, i) => {
        const b = grid.appendChild(el('button', 'face-opt'));
        b.type = 'button';
        b.title = name;
        b.setAttribute('aria-label', name);
        b.setAttribute('role', 'radio');
        b.addEventListener('click', () => {
          face = { ...face, [r.key]: i };
          draw();
        });
        return b;
      });
      return { ...r, btns };
    });
    const actions = box.appendChild(el('div', 'confirm-row'));
    const shuffle = actions.appendChild(el('button', 'ghost'));
    shuffle.type = 'button';
    shuffle.innerHTML = `${icon('shuffle')}Shuffle`;
    const done = actions.appendChild(el('button', 'primary', 'Done'));
    done.type = 'button';

    function draw() {
      preview.innerHTML = `${faceDisc(face, 96, 'big')}<div class="face-sizes"><span class="muted small">In a game</span><div>${faceDisc(face, 36)}${faceDisc(face, 28)}${faceDisc(face, 22)}</div></div>`;
      for (const r of rows) {
        r.btns.forEach((b, i) => {
          const f = { ...face, [r.key]: i };
          // The colour row is plain swatches; the others show the whole face.
          b.innerHTML = r.key === 'c' ? `<span class="face-disc" style="--c: ${FACE_COLOURS[i]}; --s: 100%"></span>` : faceDisc(f, 0);
          const on = face[r.key] === i;
          b.classList.toggle('on', on);
          b.setAttribute('aria-checked', String(on));
        });
      }
    }
    draw();

    const close = (v) => {
      if (layer.classList.contains('leaving')) return;
      layer.classList.add('leaving');
      setTimeout(() => layer.remove(), 220);
      resolve(v);
    };
    shuffle.addEventListener('click', () => {
      face = randomFace();
      draw();
    });
    done.addEventListener('click', () => close(face));
    layer.addEventListener('pointerdown', (e) => e.target === layer && close(null));
    layer.addEventListener('keydown', (e) => e.key === 'Escape' && close(null));
    document.body.appendChild(layer);
    done.focus();
  });
}
