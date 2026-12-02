/**
 * Exits. A surface that has just been closed stays on screen for a moment to go the way it came.
 *
 * Closing itself is as immediate as before: the dialog is closed, the panel is hidden, focus has
 * moved on. Only its picture lingers, marked `data-leaving`, so the stylesheet can keep it laid
 * out where it was and fade it away. Which surfaces leave like this, and how, is decided there:
 * a surface whose leaving state has no animation is let go at once.
 */
const reducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const pending = new WeakMap();

/** Stop a surface's exit, for instance because it has been opened again. */
export function settle(node) {
  const exit = pending.get(node);
  if (exit) {
    clearTimeout(exit.timer);
    node.removeEventListener('animationend', exit.end);
    exit.dim?.remove();
    pending.delete(node);
  }
  node.removeAttribute('data-leaving');
}

/**
 * A modal dialog's dimmed surround goes the instant the dialog closes. This puts a layer with the
 * same look under the leaving dialog and lets it fade over the same time. A dialog that fills the
 * window had nothing showing around it, and gets none.
 */
function dimFor(node, backdrop, duration) {
  const box = node.getBoundingClientRect();
  const fills = box.width >= globalThis.innerWidth - 1 && box.height >= globalThis.innerHeight - 1;
  // A backdrop here is a veil. A browser that reports a solid colour is describing something else
  // (the dialog itself, where it cannot read a backdrop's style), and a solid layer would flash.
  const veil = /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0?\.\d+\s*\)$/.test(backdrop?.background || '');
  if (fills || !veil) return null;
  const dim = document.createElement('div');
  dim.className = 'leaving-dim';
  dim.setAttribute('aria-hidden', 'true');
  dim.style.background = backdrop.background;
  if (backdrop.filter && backdrop.filter !== 'none') dim.style.backdropFilter = backdrop.filter;
  dim.style.animationDuration = duration;
  node.before(dim);
  return dim;
}

/**
 * Let a surface that is already closed play its exit. `kind` is written into `data-leaving`
 * ("modal" for a dialog that was modal, which the stylesheet then keeps where the browser had put it).
 * Returns false when nothing will be seen, so the caller need not wait for it.
 */
export function leave(node, kind = '', backdrop = null) {
  if (!node || reducedMotion()) return false;
  settle(node);
  node.setAttribute('data-leaving', kind);
  const style = globalThis.getComputedStyle?.(node);
  // No picture, or no exit defined for this surface in this layout: there is nothing to wait for.
  if (!style || style.display === 'none' || !style.animationName || style.animationName === 'none') {
    node.removeAttribute('data-leaving');
    return false;
  }
  const end = event => {
    if (!event || event.target === node) settle(node);
  };
  node.addEventListener('animationend', end);
  const duration = style.animationDuration.split(',')[0].trim();
  pending.set(node, {
    end,
    dim: kind === 'modal' ? dimFor(node, backdrop, duration) : null,
    // The timer covers an animation that never reports its end (a hidden tab, a detached node).
    timer: setTimeout(end, (parseFloat(duration) || 0) * 1000 + 80),
  });
  return true;
}

/**
 * Watch dialogs (the `open` attribute) and other surfaces (the `hidden` attribute) and let each
 * play its exit when it closes. Nothing here delays or changes the closing.
 */
export function watchLeaving(nodes) {
  const surfaces = [...nodes].filter(Boolean);
  if (typeof MutationObserver !== 'function' || !surfaces.length) return;
  const isDialog = node => node.localName === 'dialog';
  const shown = node => (isDialog(node) ? node.hasAttribute('open') : !node.hidden);
  const wasModal = new WeakMap();
  // What surrounded each dialog while it was modal, read then because a closed dialog has no backdrop.
  const backdrops = new WeakMap();
  // The size each surface was last laid out at (its own box, not the scaled one it has while it
  // arrives). A surface that has already lost its content by the time it closes no longer has
  // that size, and is let go without an exit.
  const drawn = new WeakMap();
  const sizes =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(entries => {
          for (const { target } of entries) {
            if (!shown(target) || target.hasAttribute('data-leaving')) continue;
            drawn.set(target, [target.offsetWidth, target.offsetHeight]);
          }
        })
      : null;

  const observer = new MutationObserver(records => {
    // This runs before the browser draws again, so a surface closed in this step is never seen gone.
    const before = new Map();
    for (const record of records) {
      const node = record.target;
      if (record.attributeName !== (isDialog(node) ? 'open' : 'hidden') || before.has(node)) continue;
      before.set(node, isDialog(node) ? record.oldValue !== null : record.oldValue === null);
    }
    const closed = [];
    for (const [node, wasShown] of before) {
      if (shown(node)) {
        settle(node);
        if (!isDialog(node)) continue;
        const modal = node.matches(':modal');
        wasModal.set(node, modal);
        const backdrop = modal ? getComputedStyle(node, '::backdrop') : null;
        backdrops.set(node, backdrop && { background: backdrop.backgroundColor, filter: backdrop.backdropFilter });
      } else if (wasShown) closed.push(node);
    }
    if (!closed.length || reducedMotion()) return;
    // Mark them all before reading any style: a panel inside a sheet that is leaving is kept by the sheet's rule.
    for (const node of closed) node.setAttribute('data-leaving', wasModal.get(node) ? 'modal' : '');
    for (const node of closed) {
      const size = drawn.get(node);
      const intact = !size || (node.offsetWidth === size[0] && node.offsetHeight === size[1]);
      if (!intact || !leave(node, node.getAttribute('data-leaving'), backdrops.get(node)))
        node.removeAttribute('data-leaving');
    }
  });
  for (const node of surfaces) {
    observer.observe(node, { attributes: true, attributeFilter: ['open', 'hidden'], attributeOldValue: true });
    sizes?.observe(node);
  }
}
