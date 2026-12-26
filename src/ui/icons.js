// Line icons for the controls: one stroke style, drawn on a 24px grid in the text colour,
// so they stay crisp at any size and look the same on every phone (unlike emoji).
const PATHS = {
  chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L3.5 20l1.4-4.6A8 8 0 1 1 20.5 11.5z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  micOff: '<path d="M15 9.5V6a3 3 0 0 0-5.8-1.1M9 9v2a3 3 0 0 0 4.6 2.5M18.5 11a6.5 6.5 0 0 1-1 3.4M5.5 11a6.5 6.5 0 0 0 10.4 5.2M12 17.5V21M3.5 3.5l17 17"/>',
  music: '<path d="M9 18V5.5l11-2V16"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.6 6.4a8.2 8.2 0 0 1 0 11.2"/>',
  soundOff: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
  log: '<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 3.8M12 17h.01"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5"/>',
  edit: '<path d="M4 20h4L19.5 8.5l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  shuffle: '<path d="M3.5 7h3.6c2.6 0 4 1.4 5.4 5s2.8 5 5.4 5h2.6M3.5 17h3.6c1.5 0 2.6-.5 3.5-1.5M14.4 8.5c.9-1 2-1.5 3.5-1.5h2.6M18 4l2.5 3L18 10M18 14l2.5 3L18 20"/>',
  restart: '<path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5"/>',
  leave: '<path d="M10 4H6.5A2.5 2.5 0 0 0 4 6.5v11A2.5 2.5 0 0 0 6.5 20H10M15 8l4 4-4 4M19 12H9"/>',
  back: '<path d="M14.5 18l-6-6 6-6"/>',
  next: '<path d="M9.5 6l6 6-6 6"/>',
  link: '<path d="M10 13.5a4 4 0 0 0 5.7.4l3-3a4 4 0 0 0-5.7-5.7l-1.6 1.6M14 10.5a4 4 0 0 0-5.7-.4l-3 3a4 4 0 0 0 5.7 5.7l1.6-1.6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bot: '<rect x="4.5" y="8" width="15" height="11" rx="3"/><path d="M12 4.5V8M9 13h.01M15 13h.01M2.5 12.5v2.5M21.5 12.5v2.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18"/>',
};

// Nudges so each glyph's visual centre sits on the middle of its circle.
const SHIFT = { sound: -0.9, soundOff: -0.75, leave: 0.5, music: 0.5, log: -0.25 };

export function icon(name) {
  const dx = SHIFT[name];
  const paths = dx ? `<g transform="translate(${dx} 0)">${PATHS[name]}</g>` : PATHS[name] ?? '';
  return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`;
}

// An icon and a label, for a button whose text is set from code.
export function iconLabel(name, text) {
  const span = document.createElement('span');
  span.textContent = text;
  return `${icon(name)}<span class="lbl">${span.innerHTML}</span>`;
}
