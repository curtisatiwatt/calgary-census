import test from 'node:test';
import assert from 'node:assert/strict';
import { glideHighlight } from '../src/glide.js';

/** A strip of tabs with just enough of the page for the glide: boxes, classes and an element that can animate. */
function strip({ reduced = false } = {}) {
  const classes = new Set();
  const ghosts = [];
  globalThis.matchMedia = () => ({ matches: reduced });
  globalThis.getComputedStyle = () => ({
    backgroundColor: 'rgb(231, 232, 234)',
    borderRadius: '12px',
    boxShadow: 'none',
  });
  globalThis.document = {
    createElement() {
      const ghost = {
        style: {},
        attributes: {},
        removed: false,
        box: null,
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        getBoundingClientRect() {
          return this.box;
        },
        remove() {
          this.removed = true;
        },
        animate(frames, options) {
          this.frames = frames;
          this.options = options;
          this.animation = {
            cancel() {
              this.oncancel?.();
            },
          };
          return this.animation;
        },
      };
      ghosts.push(ghost);
      return ghost;
    },
  };
  const tab = (left, top, width, height) => ({ getBoundingClientRect: () => ({ left, top, width, height }) });
  const container = {
    ...tab(10, 20, 80, 200),
    clientLeft: 0,
    clientTop: 0,
    animate() {},
    classList: { add: name => classes.add(name), remove: name => classes.delete(name) },
    prepend(node) {
      this.first = node;
    },
  };
  return { container, classes, ghosts, tab };
}

test('the highlight starts on the tab that was left and lands on the one that was chosen', () => {
  const s = strip();
  const from = s.tab(14, 24, 72, 56);
  const to = s.tab(14, 84, 72, 56);
  glideHighlight(s.container, from, to);
  const [ghost] = s.ghosts;
  assert.equal(s.container.first, ghost, 'it sits under the tabs');
  // Laid out on the chosen tab, with that tab's own selected look.
  assert.deepEqual(
    { left: ghost.style.left, top: ghost.style.top, width: ghost.style.width, height: ghost.style.height },
    { left: '4px', top: '64px', width: '72px', height: '56px' },
  );
  assert.equal(ghost.style.backgroundColor, 'rgb(231, 232, 234)');
  assert.equal(ghost.style.borderRadius, '12px');
  // Drawn at the tab that was left, moving home.
  assert.deepEqual(ghost.frames, [{ transform: 'translate(0px, -60px) scale(1, 1)' }, { transform: 'none' }]);
  assert.equal(ghost.options.duration, 220);
  assert.deepEqual([...s.classes], ['gliding'], 'the tabs leave their own fill to it meanwhile');
  ghost.animation.onfinish();
  assert.equal(ghost.removed, true);
  assert.equal(s.classes.size, 0, 'and take it back when it lands');
});

test('a second choice takes over from wherever the highlight has reached', () => {
  const s = strip();
  const first = s.tab(14, 24, 72, 56);
  const second = s.tab(14, 84, 72, 56);
  glideHighlight(s.container, first, second);
  // Part of the way there when the visitor changes their mind.
  s.ghosts[0].box = { left: 14, top: 50, width: 72, height: 56 };
  glideHighlight(s.container, second, first);
  assert.equal(s.ghosts[0].removed, true);
  assert.equal(s.ghosts[1].frames[0].transform, 'translate(0px, 26px) scale(1, 1)');
  assert.deepEqual([...s.classes], ['gliding']);
  s.ghosts[1].animation.onfinish();
  assert.equal(s.classes.size, 0);
});

test('nothing glides for the same tab, a hidden strip, or a visitor who asks for less motion', () => {
  const s = strip();
  const tab = s.tab(14, 24, 72, 56);
  glideHighlight(s.container, tab, tab);
  glideHighlight(s.container, tab, s.tab(0, 0, 0, 0));
  glideHighlight(s.container, null, tab);
  assert.equal(s.ghosts.length, 0);
  assert.equal(s.classes.size, 0);
  const still = strip({ reduced: true });
  glideHighlight(still.container, still.tab(14, 24, 72, 56), still.tab(14, 84, 72, 56));
  assert.equal(still.ghosts.length, 0);
});
