import test from 'node:test';
import assert from 'node:assert/strict';
import { leave, settle, watchLeaving } from '../src/leaving.js';

const EXIT = { display: 'block', animationName: 'fade-out', animationDuration: '0.14s' };
const VEIL = { backgroundColor: 'rgba(52, 53, 58, 0.42)', backdropFilter: 'blur(4px)' };

/** Just enough of a page: one window size, a motion preference, and styles read off the fakes themselves. */
function page({ reduced = false } = {}) {
  const dims = [];
  globalThis.innerWidth = 1440;
  globalThis.innerHeight = 900;
  globalThis.matchMedia = () => ({ matches: reduced });
  globalThis.getComputedStyle = (node, pseudo) => (pseudo ? node.backdrop : node.computed);
  globalThis.document = {
    createElement() {
      const dim = {
        style: {},
        attributes: {},
        removed: false,
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        remove() {
          this.removed = true;
        },
      };
      dims.push(dim);
      return dim;
    },
  };
  return dims;
}

function surface({ name = 'div', computed = EXIT, box = [300, 200], backdrop = VEIL } = {}) {
  const attributes = new Map();
  const listeners = new Map();
  return {
    localName: name,
    computed,
    backdrop,
    attributes,
    listeners,
    modal: false,
    hidden: false,
    offsetWidth: box[0],
    offsetHeight: box[1],
    setAttribute: (key, value) => attributes.set(key, String(value)),
    getAttribute: key => attributes.get(key) ?? null,
    hasAttribute: key => attributes.has(key),
    removeAttribute: key => attributes.delete(key),
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: (type, listener) => listeners.get(type) === listener && listeners.delete(type),
    getBoundingClientRect() {
      return { width: this.offsetWidth, height: this.offsetHeight };
    },
    matches(selector) {
      return selector === ':modal' && this.modal;
    },
    before(node) {
      this.dim = node;
    },
  };
}

test('a closed surface is marked while its exit plays and unmarked when it ends', () => {
  page();
  const node = surface();
  assert.equal(leave(node), true);
  assert.equal(node.getAttribute('data-leaving'), '');
  // An animation ending on something inside it is not its own.
  node.listeners.get('animationend')({ target: {} });
  assert.equal(node.hasAttribute('data-leaving'), true);
  node.listeners.get('animationend')({ target: node });
  assert.equal(node.hasAttribute('data-leaving'), false);
  assert.equal(node.listeners.size, 0);
});

test('an exit whose animation never reports its end is ended by the clock', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  page();
  const node = surface();
  leave(node);
  t.mock.timers.tick(200);
  assert.equal(node.hasAttribute('data-leaving'), true, 'the animation still has its 140ms and a little grace');
  t.mock.timers.tick(40);
  assert.equal(node.hasAttribute('data-leaving'), false);
});

test('a surface with no exit in this layout, or that is not drawn, is let go at once', () => {
  page();
  for (const computed of [{ ...EXIT, animationName: 'none' }, { ...EXIT, display: 'none' }, {}]) {
    const node = surface({ computed });
    assert.equal(leave(node), false);
    assert.equal(node.hasAttribute('data-leaving'), false);
    assert.equal(node.listeners.size, 0);
  }
  assert.equal(leave(null), false);
});

test('nothing lingers for a visitor who asks for less motion', () => {
  page({ reduced: true });
  const node = surface();
  assert.equal(leave(node), false);
  assert.equal(node.hasAttribute('data-leaving'), false);
});

test('opening a surface again stops its exit, and a second close starts afresh', () => {
  page();
  const node = surface();
  leave(node);
  settle(node);
  assert.equal(node.hasAttribute('data-leaving'), false);
  assert.equal(node.listeners.size, 0);
  leave(node, 'open');
  leave(node, 'peek');
  assert.equal(node.getAttribute('data-leaving'), 'peek');
  assert.equal(node.listeners.size, 1);
  settle(node);
});

test('a modal dialog that leaves gets a fading stand-in for its dimmed surround', () => {
  const dims = page();
  const dialog = surface({ name: 'dialog', box: [680, 792] });
  leave(dialog, 'modal', { background: VEIL.backgroundColor, filter: VEIL.backdropFilter });
  assert.equal(dims.length, 1);
  assert.equal(dialog.dim, dims[0], 'it sits just under the dialog');
  assert.equal(dims[0].className, 'leaving-dim');
  assert.deepEqual(dims[0].style, {
    background: 'rgba(52, 53, 58, 0.42)',
    backdropFilter: 'blur(4px)',
    animationDuration: '0.14s',
  });
  settle(dialog);
  assert.equal(dims[0].removed, true);
});

test('no stand-in where nothing showed around the dialog, or where the backdrop cannot be trusted', () => {
  const dims = page();
  const veil = { background: VEIL.backgroundColor, filter: 'none' };
  // A dialog that fills the window, a surface that was not modal, and reported colours that are not a veil.
  leave(surface({ name: 'dialog', box: [1440, 900] }), 'modal', veil);
  leave(surface({ name: 'dialog' }), '', veil);
  leave(surface({ name: 'dialog' }), 'modal', null);
  for (const background of ['rgb(251, 252, 254)', 'rgba(0, 0, 0, 0)', '']) {
    leave(surface({ name: 'dialog' }), 'modal', { background, filter: 'none' });
  }
  assert.equal(dims.length, 0);
});

/** The two observers the watcher uses, with their callbacks in hand. */
function observers() {
  const calls = {};
  globalThis.MutationObserver = class {
    constructor(callback) {
      calls.mutated = callback;
    }
    observe() {}
  };
  globalThis.ResizeObserver = class {
    constructor(callback) {
      calls.resized = callback;
    }
    observe() {}
  };
  return calls;
}

test('a dialog that closes plays its exit as the kind of dialog it was; reopened in the same step it does not', () => {
  const dims = page();
  const calls = observers();
  const dialog = surface({ name: 'dialog', box: [680, 792] });
  watchLeaving([dialog, null]);

  // Opened as a modal dialog, then closed.
  dialog.setAttribute('open', '');
  dialog.modal = true;
  calls.mutated([{ target: dialog, attributeName: 'open', oldValue: null }]);
  assert.equal(dialog.hasAttribute('data-leaving'), false);
  dialog.removeAttribute('open');
  calls.mutated([{ target: dialog, attributeName: 'open', oldValue: '' }]);
  assert.equal(dialog.getAttribute('data-leaving'), 'modal');
  assert.equal(dims.length, 1);

  // Opened again while leaving: the exit stops and its stand-in goes.
  dialog.setAttribute('open', '');
  calls.mutated([{ target: dialog, attributeName: 'open', oldValue: null }]);
  assert.equal(dialog.hasAttribute('data-leaving'), false);
  assert.equal(dims[0].removed, true);

  // Closed and opened within one step: it is open, so nothing leaves.
  calls.mutated([
    { target: dialog, attributeName: 'open', oldValue: '' },
    { target: dialog, attributeName: 'open', oldValue: null },
  ]);
  assert.equal(dialog.hasAttribute('data-leaving'), false);

  // Shown as a card rather than a modal dialog, it leaves without a stand-in.
  dialog.modal = false;
  calls.mutated([{ target: dialog, attributeName: 'open', oldValue: null }]);
  dialog.removeAttribute('open');
  calls.mutated([{ target: dialog, attributeName: 'open', oldValue: '' }]);
  assert.equal(dialog.getAttribute('data-leaving'), '');
  assert.equal(dims.length, 1);
  settle(dialog);
});

test('a hidden panel plays its exit, unless its content went in the same step', () => {
  page();
  const calls = observers();
  const panel = surface({ box: [380, 812] });
  watchLeaving([panel]);
  calls.resized([{ target: panel }]);

  panel.hidden = true;
  calls.mutated([{ target: panel, attributeName: 'hidden', oldValue: null }]);
  assert.equal(panel.getAttribute('data-leaving'), '');
  settle(panel);

  // Shown again, then emptied and hidden together: it no longer has the size it was drawn at.
  panel.hidden = false;
  calls.mutated([{ target: panel, attributeName: 'hidden', oldValue: '' }]);
  panel.offsetHeight = 120;
  panel.hidden = true;
  calls.mutated([{ target: panel, attributeName: 'hidden', oldValue: null }]);
  assert.equal(panel.hasAttribute('data-leaving'), false);

  // Attributes it does not watch for this kind of surface change nothing.
  calls.mutated([{ target: panel, attributeName: 'open', oldValue: '' }]);
  assert.equal(panel.hasAttribute('data-leaving'), false);
});
