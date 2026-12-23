// Small motion helpers for the dialogs.
const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

// Changes what a dialog shows without a jump: the box eases from its old height to its new
// one, and the part that comes in slides in from the side (dir 1: from the right, -1: from
// the left, 0: fades in place). With no box yet, or reduced motion, it just makes the change.
export function morph(box, change, enter = null, dir = 0) {
  if (!box?.isConnected || REDUCED_MOTION.matches || typeof box.animate !== 'function') {
    change();
    return;
  }
  for (const a of box.getAnimations()) if (a.id === 'morph') a.cancel();
  const from = box.offsetHeight;
  change();
  const to = box.offsetHeight;
  if (Math.abs(to - from) > 2) {
    box.style.overflow = 'hidden';
    const a = box.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 300, easing: EASE });
    a.id = 'morph';
    const done = () => (box.style.overflow = '');
    a.onfinish = done;
    a.oncancel = done;
  }
  enter?.animate?.(
    [{ opacity: 0, transform: `translateX(${dir * 32}px)` }, { opacity: 1, transform: 'none' }],
    { duration: 280, easing: EASE },
  );
}
