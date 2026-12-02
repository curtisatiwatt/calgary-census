/**
 * Slide a selection highlight from one control to the sibling that was just chosen.
 *
 * The highlight is a temporary element drawn with the chosen control's own selected look.
 * When it lands it is removed and the control shows that look itself, in exactly the same
 * place, so nothing differs at rest. While it travels, the container carries the class
 * `gliding`; the stylesheet uses it to keep the controls' own fills out of the way.
 */
const running = new WeakMap();

export function glideHighlight(container, from, to, { duration = 220, easing = 'cubic-bezier(0.2, 0, 0, 1)' } = {}) {
  if (!container || !from || !to || from === to || typeof container.animate !== 'function') return;
  if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  // A glide that is still travelling hands over from wherever it has reached.
  const previous = running.get(container);
  const start = (previous?.ghost ?? from).getBoundingClientRect();
  previous?.animation.cancel();
  const end = to.getBoundingClientRect();
  const frame = container.getBoundingClientRect();
  if (!start.width || !end.width || !frame.width) return;

  // Read the chosen control's settled look, not a colour that is still easing in.
  container.classList.add('gliding-measure');
  const look = getComputedStyle(to);
  const ghost = document.createElement('span');
  ghost.className = 'glide-highlight';
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    left: `${end.left - frame.left - container.clientLeft}px`,
    top: `${end.top - frame.top - container.clientTop}px`,
    width: `${end.width}px`,
    height: `${end.height}px`,
    backgroundColor: look.backgroundColor,
    borderRadius: look.borderRadius,
    boxShadow: look.boxShadow,
  });
  container.classList.remove('gliding-measure');
  container.classList.add('gliding');
  container.prepend(ghost);

  const animation = ghost.animate(
    [
      {
        transform: `translate(${start.left - end.left}px, ${start.top - end.top}px) scale(${start.width / end.width}, ${start.height / end.height})`,
      },
      { transform: 'none' },
    ],
    { duration, easing },
  );
  const done = () => {
    ghost.remove();
    if (running.get(container)?.ghost === ghost) {
      running.delete(container);
      container.classList.remove('gliding');
    }
  };
  animation.onfinish = done;
  animation.oncancel = done;
  running.set(container, { ghost, animation });
}
