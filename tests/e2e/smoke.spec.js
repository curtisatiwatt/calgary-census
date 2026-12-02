import { test, expect } from '@playwright/test';

const HAN = /[一-鿿]/;

/** Load the map and fail the test on any page error or console error. */
async function openMap(page, hash = '') {
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto(`./${hash ? `#${hash}` : ''}`);
  await expect(page.locator('#loading-overlay')).toBeHidden();
  await expect(page.locator('#composition-map path[data-community]')).toHaveCount(313);
  return errors;
}

/** Visible text and labels outside elements intentionally marked as Chinese. */
async function untranslatedText(page) {
  return page.evaluate(source => {
    const han = new RegExp(source);
    const found = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
      if (!element || element.closest('script, style, noscript, [lang^="zh"], #language-preference')) continue;
      const values =
        node.nodeType === Node.TEXT_NODE
          ? [node.nodeValue]
          : ['aria-label', 'title', 'placeholder', 'alt'].map(name => node.getAttribute(name)).filter(Boolean);
      for (const value of values) if (han.test(value) || /\{\w+\}/.test(value)) found.push(value.trim().slice(0, 80));
    }
    return found;
  }, HAN.source);
}

// Every helper below drives the controls the way a person does (real pointer and
// keyboard input through locators), so a control that is hidden, covered by a
// panel or disabled fails the test instead of being clicked through script.

/** Phones keep the view tabs, filters and preferences in the menu; desktop shows them in the rail. */
async function openMenu(page, isMobile) {
  if (isMobile) await page.locator('#mobile-more').click();
}

async function switchView(page, isMobile, view) {
  await openMenu(page, isMobile);
  await page.locator(`#${view}-tab`).click();
  await expect(page.locator(`#${view}-view`)).toBeVisible();
}

async function setLayer(page, isMobile, layer, on) {
  await openMenu(page, isMobile);
  await page.locator('#layers-button').click();
  await page.locator(`#${layer}-toggle`).setChecked(on);
  await page.locator('#close-layers').click();
  await expect(page.locator('#layers-panel')).toBeHidden();
}

/**
 * Watch the page for `ms`, reading `probe` (run in the page) on every frame. Start it before the
 * action under test and await it afterwards: it resolves to every value seen, in order.
 */
function eachFrame(page, probe, ms = 1500) {
  return page.evaluate(
    ([source, duration]) =>
      new Promise(resolve => {
        const read = new Function(`return (${source})()`);
        const seen = [];
        const start = performance.now();
        (function tick() {
          seen.push(read());
          if (performance.now() - start < duration) requestAnimationFrame(tick);
          else resolve(seen);
        })();
      }),
    [probe.toString(), ms],
  );
}

/** Change the language or appearance select (`language-preference` / `theme-preference`). */
async function setPreference(page, isMobile, id, value) {
  await openMenu(page, isMobile);
  await page.locator(`#${id}`).selectOption(value);
  if (isMobile) await page.locator('#close-mobile-more').click();
}

/** Select the five largest groups through the real controls on either layout. */
async function chooseTopFive(page, isMobile) {
  await openMenu(page, isMobile);
  await page.locator('#groups-button').click();
  await page.locator('#default-groups').click();
  await expect(page.locator('#group-count')).toHaveText('5');
  if (isMobile) await page.locator('#close-groups').click();
  else await page.keyboard.press('Escape');
  // Escape must work even while the desktop legend card (a non-modal dialog) is open.
  await expect(page.locator('#groups-panel')).toBeHidden();
}

test('the census map loads in English with no errors or untranslated text', async ({ page }) => {
  const errors = await openMap(page);
  await expect(page.locator('#search')).toHaveAttribute('placeholder', 'Search Calgary communities');
  expect(await untranslatedText(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a first visit gets a one-line hint that leaves at the first choice and stays away', async ({
  page,
  isMobile,
}) => {
  await openMap(page);
  const hint = page.locator('#first-hint');
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText('Select any community for details, or choose population groups first');
  // Choosing a community on the map is a first real action.
  const box = await page.locator('#composition-map path[data-community="CRA"]').boundingBox();
  const point = [box.x + box.width / 2, box.y + box.height / 2];
  if (isMobile) await page.touchscreen.tap(...point);
  else await page.mouse.click(...point);
  await expect(page).toHaveURL(/#CRA$/);
  await expect(hint).toBeHidden();
  // A later visit with nothing chosen is not told again.
  await page.goto('about:blank');
  await openMap(page);
  await expect(hint).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('census-atlas-hint-seen'))).toBe('1');
});

test('a link that already chooses a community opens without the hint and does not use it up', async ({ page }) => {
  await openMap(page, 'ASP');
  await expect(page.locator('#community-name')).toHaveText('Aspen Woods');
  await expect(page.locator('#first-hint')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('census-atlas-hint-seen'))).toBeNull();
});

test('optional layers load on demand', async ({ page, isMobile }) => {
  const requested = [];
  page.on('request', request => requested.push(new URL(request.url()).pathname.split('/').pop()));
  await openMap(page);
  await expect.poll(() => requested.includes('basemap.geojson')).toBe(true);
  expect(requested).not.toContain('ctrain-operating.geojson');
  expect(requested).not.toContain('geographic-context.geojson');
  await setLayer(page, isMobile, 'transit', true);
  await expect(page.locator('[data-station-id]').first()).toBeAttached();
  expect(requested).toContain('ctrain-operating.geojson');
});

test('a layer that fails to load is named in a readable warning until it is switched off', async ({
  page,
  isMobile,
}) => {
  await page.route('**/ctrain-operating.geojson', route => route.fulfill({ status: 404, body: 'missing' }));
  // The 404 is logged by the browser, so this test does not use openMap's error check.
  await page.goto('./#?groups=chinese&layers=transit');
  await expect(page.locator('#loading-overlay')).toBeHidden();
  const warning = page.locator('#map-warning');
  await expect(warning).toHaveText('CTrain lines & stations could not load. Community statistics are still available.');
  // Nothing (the legend card in particular) lies on top of the message.
  const covered = await warning.evaluate(node => {
    const box = node.getBoundingClientRect();
    let hidden = 0;
    for (let x = box.left + 8; x < box.right - 8; x += 16)
      if (document.elementFromPoint(x, box.top + box.height / 2) !== node) hidden++;
    return hidden;
  });
  expect(covered).toBe(0);
  await setLayer(page, isMobile, 'transit', false);
  await expect(warning).toBeHidden();
});

test('English visitors get English loading text before the application script runs', async ({ page }) => {
  let release;
  const held = new Promise(resolve => {
    release = resolve;
  });
  await page.route(/\/assets\/index-[^/]+\.js$/, async route => {
    await held;
    await route.continue();
  });
  await page.goto('./', { waitUntil: 'commit' });
  await expect(page.locator('#loading-overlay strong')).toHaveText('Opening Calgary');
  await expect(page.locator('#loading-overlay span')).toHaveText('Loading official boundaries and population data');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  release();
  await expect(page.locator('#loading-overlay')).toBeHidden();
  expect(await untranslatedText(page)).toEqual([]);
});

test('a failed data request is explained in the current language', async ({ page, isMobile }) => {
  await page.route('**/communities.geojson', route => route.abort());
  await page.goto('./');
  const overlay = page.locator('#loading-overlay');
  await expect(page.locator('#retry')).toBeVisible();
  // Not the browser's raw "Failed to fetch".
  await expect(overlay).toContainText('Could not load communities.geojson (network connection failed)');
  await expect(overlay).toContainText('The map could not load');
  await setPreference(page, isMobile, 'language-preference', 'zh');
  await expect(overlay).toContainText('无法载入 communities.geojson（网络连接失败）');
  await expect(overlay).toContainText('地图暂时无法载入');
});

test('search selects a community and records it in the URL', async ({ page }) => {
  await openMap(page);
  await page.locator('#search').fill('aspen');
  await page.locator('#search').press('Enter');
  await expect(page.locator('#community-name')).toHaveText('Aspen Woods');
  await expect(page).toHaveURL(/#ASP$/);
});

test('a search result sets the matched part of the name apart, or names the code that matched', async ({ page }) => {
  await openMap(page);
  const search = page.locator('#search');
  // Search skips spaces and punctuation; the marked part still covers them.
  await search.fill('mountp');
  await expect(page.locator('.search-result strong').first()).toHaveText('Mount Pleasant');
  await expect(page.locator('.search-result strong mark').first()).toHaveText('Mount P');
  // A community code appears in no name, so the result shows the code instead.
  await search.fill('bln');
  await expect(page.locator('.search-result strong mark')).toHaveCount(0);
  await expect(page.locator('.search-result small mark').first()).toHaveText('BLN');
});

test('the search list tracks its active option and closes when focus leaves', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page);
  const search = page.locator('#search');
  await search.fill('a');
  await search.press('ArrowDown');
  await search.press('ArrowDown');
  await expect(search).toHaveAttribute('aria-activedescendant', 'search-option-1');
  // Typing rebuilds the list: the previously active option no longer exists.
  await search.pressSequentially('s');
  await expect(search).not.toHaveAttribute('aria-activedescendant', /.+/);
  await expect(page.locator('.search-result[aria-selected="true"]')).toHaveCount(0);
  // A mouse click on a result still works (focus stays in the box while it is pressed).
  await page.locator('.search-result').first().click();
  await expect(page.locator('#search-results')).toBeHidden();
  await expect(page).toHaveURL(/#[A-Z0-9]+$/);
  // Tabbing away closes the list; options are reached with the arrow keys, not Tab.
  await search.fill('park');
  await expect(page.locator('.search-result').first()).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.locator('#search-results')).toBeHidden();
  await expect(search).toHaveAttribute('aria-expanded', 'false');
});

test('groups, compare view and URL state work together', async ({ page, isMobile }) => {
  await openMap(page, 'ASP');
  await chooseTopFive(page, isMobile);
  await switchView(page, isMobile, 'distribution');
  await expect(page.locator('#comparison-map path[data-community]')).toHaveCount(313);
  // The single comparison map spans the whole viewport on both layouts.
  const mapBox = await page.locator('#comparison-map').boundingBox();
  expect(mapBox.width).toBe(page.viewportSize().width);
  await expect(page.locator('#comparison-page')).toHaveText('1 / 5');
  await expect(page.locator('#comparison-select option:checked')).toHaveText('South Asian');
  await page.locator('#next-groups').click();
  await expect(page.locator('#comparison-page')).toHaveText('2 / 5');
  await expect(page.locator('#comparison-select option:checked')).toHaveText('Chinese');
  await expect(page).toHaveURL(/view=compare/);
  await expect(page).toHaveURL(/compare=chinese/);
  expect(await untranslatedText(page)).toEqual([]);

  // The same link restores the view in a fresh page.
  const url = page.url();
  const copy = await page.context().newPage();
  await copy.goto(url);
  await expect(copy.locator('#comparison-select option:checked')).toHaveText('Chinese');
  await expect(copy.locator('#community-name')).toHaveText('Aspen Woods');
});

test('switching view fades one map into the other and ends with a single map', async ({ page, isMobile }) => {
  await openMap(page, '?groups=south_asian,chinese');
  const frames = eachFrame(
    page,
    () => [...document.querySelectorAll('.map-view')].filter(view => getComputedStyle(view).display !== 'none').length,
    2000,
  );
  await switchView(page, isMobile, 'distribution');
  const drawn = await frames;
  // For a few frames both maps are drawn, the outgoing one fading above the incoming one.
  expect(drawn.filter(count => count === 2).length).toBeGreaterThan(2);
  expect(drawn.at(-1)).toBe(1);
  await expect(page.locator('#composition-view')).toBeHidden();
});

test('a closed panel fades out where it stood and is then gone', async ({ page, isMobile }) => {
  await openMap(page);
  await openMenu(page, isMobile);
  await page.locator('#groups-button').click();
  // The groups are a panel beside the rail on desktop and a modal sheet on a phone.
  const id = isMobile ? 'mobile-filter-dialog' : 'groups-panel';
  const surface = page.locator(`#${id}`);
  await expect(surface).toBeVisible();
  // Measure it once it has finished arriving.
  await surface.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)));
  const open = await surface.boundingBox();
  const frames = eachFrame(
    page,
    () => {
      const node = document.querySelector('[data-leaving]:is(#groups-panel, #mobile-filter-dialog)');
      const box = node?.getBoundingClientRect();
      return {
        leaving: Boolean(node),
        left: box ? Math.round(box.x) : null,
        width: box ? Math.round(box.width) : null,
        opacity: node ? Number(getComputedStyle(node).opacity) : null,
        dims: document.querySelectorAll('.leaving-dim').length,
      };
    },
    1200,
  );
  await page.locator('#close-groups').click();
  const seen = await frames;
  const exit = seen.filter(frame => frame.leaving);
  expect(exit.length).toBeGreaterThan(3);
  // It leaves from exactly where it was, and fades as it goes.
  expect(exit[0].left).toBe(Math.round(open.x));
  expect(exit[0].width).toBe(Math.round(open.width));
  expect(exit.at(-1).opacity).toBeLessThan(exit[0].opacity);
  // A modal sheet's dimmed surround fades with it; a panel beside the rail has none.
  expect(Math.max(...seen.map(frame => frame.dims))).toBe(isMobile ? 1 : 0);
  expect(seen.at(-1)).toEqual({ leaving: false, left: null, width: null, opacity: null, dims: 0 });
  await expect(surface).toBeHidden();
  // Closing is as immediate as before for everything else: the control says so at once.
  await expect(page.locator('#groups-button')).toHaveAttribute('aria-expanded', 'false');
});

test('the camera travels to a searched community and arrives where a link lands', async ({ page }) => {
  await openMap(page);
  const place = target => target.locator('#composition-map path[data-community="CRA"]').boundingBox();
  const frames = eachFrame(
    page,
    () =>
      Math.round(document.querySelector('#composition-map path[data-community="CRA"]').getBoundingClientRect().width),
    1500,
  );
  await page.locator('#search').fill('cranston');
  await page.locator('#search').press('Enter');
  // Cranston grows through many sizes on the way instead of changing once.
  expect(new Set(await frames).size).toBeGreaterThan(5);
  await expect(page.locator('.map-travelling')).toHaveCount(0);
  // A link to the same community opens there in one step: both end with the same framing.
  const linked = await page.context().newPage();
  await linked.setViewportSize(page.viewportSize());
  await openMap(linked, 'CRA');
  const [flown, jumped] = [await place(page), await place(linked)];
  for (const side of ['x', 'y', 'width', 'height']) expect(Math.abs(flown[side] - jumped[side])).toBeLessThan(1.5);
  await linked.close();
});

/** Poll a community's box until it is large and has stopped moving: the camera has arrived. */
async function arrived(page, code) {
  const place = () => page.locator(`.map-view:not([hidden]) path[data-community="${code}"]`).boundingBox();
  let last;
  await expect
    .poll(async () => {
      const previous = last;
      last = await place();
      return Boolean(previous && last) && last.width > 100 && previous.x === last.x && previous.width === last.width;
    })
    .toBe(true);
  return last;
}

test('a flight still ends at its community when the window changes size on the way', async ({ page }) => {
  const size = page.viewportSize();
  // An on-screen keyboard leaving, or a window being resized, lands in the middle of the flight.
  const searchThenResize = async target => {
    await openMap(target);
    await target.locator('#search').fill('beltline');
    await target.locator('#search').press('Enter');
    await target.setViewportSize({ width: size.width, height: size.height - 120 });
    return arrived(target, 'BLN');
  };
  const flown = await searchThenResize(page);
  await expect(page.locator('.map-travelling')).toHaveCount(0);
  // The same steps without motion jump there first and are resized after: both end with the same framing.
  const jumping = await page.context().newPage();
  await jumping.setViewportSize(size);
  await jumping.emulateMedia({ reducedMotion: 'reduce' });
  const jumped = await searchThenResize(jumping);
  for (const side of ['x', 'y', 'width', 'height']) expect(Math.abs(flown[side] - jumped[side])).toBeLessThan(2);
  await jumping.close();
});

test('a view switched in mid-flight opens where the flight was going', async ({ page, isMobile }) => {
  await openMap(page, '?groups=chinese');
  await page.locator('#search').fill('beltline');
  await page.locator('#search').press('Enter');
  // The other map takes the shared camera: that is the destination, not wherever the flight had got to.
  await switchView(page, isMobile, 'distribution');
  const compared = await arrived(page, 'BLN');
  await switchView(page, isMobile, 'composition');
  const composed = await arrived(page, 'BLN');
  expect(Math.abs(compared.x - composed.x) + Math.abs(compared.width - composed.width)).toBeLessThan(4);
  await expect(page.locator('.map-travelling')).toHaveCount(0);
});

test('visitors who ask for less motion get every change in one step', async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMap(page, '?groups=south_asian,chinese');
  const frames = eachFrame(
    page,
    () => ({
      moving: document.querySelectorAll('[data-leaving], .leaving-dim, .map-travelling, .glide-highlight').length,
      maps: [...document.querySelectorAll('.map-view')].filter(view => getComputedStyle(view).display !== 'none')
        .length,
      width: Math.round(
        document.querySelector('.map-view:not([hidden]) path[data-community="CRA"]')?.getBoundingClientRect().width ??
          0,
      ),
    }),
    3500,
  );
  // A flight, an exit and a view change, all of which would otherwise take a moment.
  await page.locator('#search').fill('cranston');
  await page.locator('#search').press('Enter');
  await expect(page.locator('#community-name')).toHaveText('Cranston');
  await page.locator(isMobile ? '#mobile-sheet-close' : '#desktop-detail-close').click();
  await switchView(page, isMobile, 'distribution');
  const seen = await frames;
  expect(Math.max(...seen.map(frame => frame.moving))).toBe(0);
  expect(Math.max(...seen.map(frame => frame.maps))).toBe(1);
  // The camera is at the city view, then at Cranston: no sizes in between (0 while the maps swap).
  expect(new Set(seen.map(frame => frame.width).filter(Boolean)).size).toBeLessThanOrEqual(2);
});

test('both views share one camera, also when the comparison map is shown again', async ({ page, isMobile }) => {
  await openMap(page, '?groups=chinese');
  // Create the comparison map at the city view, then go back and zoom to a community.
  await switchView(page, isMobile, 'distribution');
  await switchView(page, isMobile, 'composition');
  await page.locator('#search').fill('beltline');
  await page.locator('#search').press('Enter');
  await expect(page).toHaveURL(/#BLN/);
  const place = () => page.locator('.map-view:not([hidden]) path[data-community="BLN"]').boundingBox();
  // The camera travels to the community: measure once it has arrived.
  const zoomed = await arrived(page, 'BLN');
  // Leaflet rounds each map's origin to whole pixels, so allow a pixel either way.
  const drift = async () => {
    const box = await place();
    return box
      ? Math.abs(box.x - zoomed.x) + Math.abs(box.y - zoomed.y) + Math.abs(box.width - zoomed.width)
      : Infinity;
  };
  await switchView(page, isMobile, 'distribution');
  await expect.poll(drift).toBeLessThan(4);
  await switchView(page, isMobile, 'composition');
  await expect.poll(drift).toBeLessThan(4);
});

test('the compare switcher hides while empty and shows a long group name in full', async ({ page, isMobile }) => {
  await openMap(page, '?view=compare');
  await expect(page.locator('#comparison-empty')).toBeVisible();
  await expect(page.locator('.comparison-pager')).toBeHidden();
  test.skip(isMobile, 'the phone switcher is a full-width row of its own');
  await page.evaluate(() => {
    location.hash = '#?view=compare&groups=not_visible_minority';
  });
  const select = page.locator('#comparison-select');
  await expect(select.locator('option:checked')).toHaveText('Not a visible minority (Census category)');
  const { text, room } = await select.evaluate(node => {
    const canvas = document.createElement('canvas').getContext('2d');
    canvas.font = getComputedStyle(node).font;
    return { text: canvas.measureText(node.selectedOptions[0].textContent).width, room: node.clientWidth };
  });
  // Room for the name plus the control's own padding and arrow.
  expect(room).toBeGreaterThan(text + 24);
});

test('links keep every layer toggle, and a link without a community deselects', async ({ page }) => {
  await openMap(page, 'ASP?groups=chinese&hide=roads,labels');
  await expect(page.locator('#roads-toggle')).not.toBeChecked();
  await expect(page.locator('#labels-toggle')).not.toBeChecked();
  await expect(page).toHaveURL(/#ASP\?groups=chinese&hide=roads,labels$/);
  const outline = page.locator('#composition-map .community-selected-outline');
  await expect(outline).not.toHaveCount(0);

  // A bare #CODE keeps the rest of the view, and the address is completed again.
  await page.evaluate(() => {
    location.hash = '#ASP';
  });
  await expect(page).toHaveURL(/#ASP\?groups=chinese&hide=roads,labels$/);
  await expect(page.locator('#roads-toggle')).not.toBeChecked();

  // Editing the address to a link with no community code restores "nothing selected".
  await page.evaluate(() => {
    location.hash = '#?groups=chinese';
  });
  await expect(outline).toHaveCount(0);
  await expect(page.locator('#roads-toggle')).toBeChecked();
  await expect(page).toHaveURL(/#\?groups=chinese$/);
});

test('switching language updates the interface and returns cleanly', async ({ page, isMobile }) => {
  await openMap(page, 'ASP');
  await setPreference(page, isMobile, 'language-preference', 'zh');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(page.locator('#search')).toHaveAttribute('placeholder', '搜索 Calgary 社区');
  await setPreference(page, isMobile, 'language-preference', 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#language-preference')).toHaveValue('en');
  expect(await untranslatedText(page)).toEqual([]);
});

test('no-data areas are hatched, names pick a readable ink and the legend shows the drawn colours', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openMap(page, '?view=compare&groups=not_visible_minority');
  const map = page.locator('#comparison-map');
  // 107 of the 313 areas publish no population table.
  await expect(map.locator('path[data-community][fill="url(#no-data-hatch)"]')).toHaveCount(107);
  // Most of the city is in the brightest dark-theme step, where names switch to dark ink.
  await expect(map.locator('.community-label.ink-dark').first()).toBeAttached();
  await expect(map.locator('.community-label.ink-light').first()).toBeAttached();
  const { drawn, legend, inks } = await page.evaluate(() => {
    const rgb = value =>
      value
        .match(/\d+(\.\d+)?/g)
        .slice(0, 3)
        .map(Number);
    const container = document.getElementById('comparison-map');
    const ground = rgb(getComputedStyle(container).backgroundColor);
    const drawn = new Set();
    for (const path of container.querySelectorAll('path[data-community]')) {
      if (path.getAttribute('fill').startsWith('url')) continue;
      const opacity = Number(path.getAttribute('fill-opacity'));
      const fill = rgb(getComputedStyle(path).fill);
      drawn.add(fill.map((value, i) => Math.round(value * opacity + ground[i] * (1 - opacity))).join(','));
    }
    const legend = [...document.querySelectorAll('#population-legend .population-bin-labels > span')].map(swatch =>
      rgb(getComputedStyle(swatch, '::before').backgroundColor).join(','),
    );
    const inks = [...container.querySelectorAll('.community-label')].map(label => ({
      dark: label.classList.contains('ink-dark'),
      color: rgb(getComputedStyle(label).color).join(','),
    }));
    return { drawn: [...drawn], legend, inks };
  });
  expect(legend).toHaveLength(6);
  expect(drawn.length).toBeGreaterThan(1);
  for (const color of drawn) expect(legend).toContain(color);
  for (const ink of inks) expect(ink.color).toBe(ink.dark ? '23,26,29' : '245,247,250');
});

test('switching theme restyles the basemap straight away', async ({ page, isMobile }) => {
  await openMap(page);
  // Mean brightness of the road canvas: white roads in the light theme, grey-blue in the dark one.
  // The road layer is fetched after the census map is usable, so its canvas may not exist yet.
  const roadBrightness = () =>
    page.evaluate(() => {
      const canvas = document.querySelector('#composition-map .leaflet-roads-pane canvas');
      if (!canvas) return 0;
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      let sum = 0;
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] > 200) {
          sum += data[i] + data[i + 1] + data[i + 2];
          count++;
        }
      return count ? sum / count / 3 : 0;
    });
  await expect.poll(roadBrightness).toBeGreaterThan(200);
  await setPreference(page, isMobile, 'theme-preference', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(roadBrightness).toBeLessThan(180);
});

test('communities are reachable from the keyboard', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page);
  const stop = page.locator('#composition-map path[data-community][tabindex="0"]');
  await expect(stop).toHaveCount(1);
  await stop.focus();
  await page.keyboard.press('ArrowRight');
  const focused = await page.evaluate(() => document.activeElement.dataset.community);
  expect(focused).toBeTruthy();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`#${focused}$`));
  await expect(stop).toHaveCount(1);
});

test('tabbing to a community that was panned away brings it back into view', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page, 'DNC');
  await page.locator('#desktop-details-toggle').click();
  // Drag the selected community far outside the window.
  for (let i = 0; i < 2; i++) {
    await page.mouse.move(900, 500);
    await page.mouse.down();
    await page.mouse.move(250, 120, { steps: 5 });
    await page.mouse.up();
  }
  const stop = page.locator('#composition-map path[data-community="DNC"]');
  await expect(stop).not.toBeInViewport();
  await page.locator('#composition-map').focus();
  await page.keyboard.press('Tab');
  await expect(stop).toBeFocused();
  await expect(stop).toBeInViewport();
  // Its tooltip, opened by the same focus, is still there after the map moved.
  await expect(page.locator('.community-tooltip')).toBeVisible();
});

test('the comparison map keeps a single tab stop while moving between communities', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page, '?view=compare&groups=chinese');
  const stop = page.locator('#comparison-map path[data-community][tabindex="0"]');
  await expect(stop).toHaveCount(1);
  await stop.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(stop).toHaveCount(1);
  await expect(stop).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(stop).toHaveCount(1);
});

test('stations on unfunded Green Line extensions are drawn muted', async ({ page }) => {
  await openMap(page, '?layers=transit');
  await expect(page.locator('[data-station-id]').first()).toBeAttached();
  const strokes = await page.evaluate(async () => {
    const data = await (await fetch('./data/ctrain-green.geojson')).json();
    const stations = data.features.filter(feature => feature.properties.kind === 'transit_station');
    const colours = unfunded => [
      ...new Set(
        stations
          .filter(feature => (feature.properties.funding === 'unfunded') === unfunded)
          .map(feature =>
            document.querySelector(`[data-station-id="${feature.properties.id}"]`).getAttribute('stroke'),
          ),
      ),
    ];
    return { unfunded: colours(true), funded: colours(false) };
  });
  expect(strokes.unfunded).toEqual(['#65a17b']);
  expect(strokes.funded).toEqual(['#22834b']);
});

test('CTrain stations share one tab stop and are reached with arrow keys', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page, '?layers=transit');
  const stop = page.locator('#composition-map [data-station-id][tabindex="0"]');
  await expect(stop).toHaveCount(1);
  // Tab from the community stop lands on the single station stop, then leaves the map.
  await page.locator('#composition-map path[data-community][tabindex="0"]').focus();
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => document.activeElement.dataset.stationId);
  expect(first).toBeTruthy();
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => document.activeElement.dataset.stationId);
  expect(second).toBeTruthy();
  expect(second).not.toBe(first);
  await expect(stop).toHaveCount(1);
  await expect(stop).toBeFocused();
  await page.keyboard.press('Enter');
  const popup = page.locator('.station-popup');
  await expect(popup).toBeVisible();
  // Focus moves into the popup: its source link and close button are the next stops.
  await expect(popup.locator('.leaflet-popup-content')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(popup.locator('a.station-source')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(popup.locator('.leaflet-popup-close-button')).toBeFocused();
  await expect(popup.locator('.leaflet-popup-close-button')).toHaveAttribute('aria-label', 'Close station details');
  // Escape closes it and returns focus to the station it belongs to.
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await expect(stop).toBeFocused();
  expect(await page.evaluate(() => document.activeElement.dataset.stationId)).toBe(second);
});

test('keyboard focus is not lost when a control hides or disables itself', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard navigation is a desktop interaction');
  await openMap(page, '?groups=south_asian,chinese');
  // Collapsing the legend and reopening it from the keyboard.
  await page.locator('#close-mobile-legend').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#mobile-legend-button')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#close-mobile-legend')).toBeFocused();
  // Choosing a search result keeps focus in the search box.
  await page.locator('#search').fill('aspen');
  await page.locator('#search').press('Enter');
  await expect(page.locator('#community-name')).toHaveText('Aspen Woods');
  await expect(page.locator('#search')).toBeFocused();
  // The switcher arrow that reaches the last group disables itself.
  await page.locator('#distribution-tab').click();
  await page.locator('#next-groups').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#next-groups')).toBeDisabled();
  await expect(page.locator('#previous-groups')).toBeFocused();
});

test('keyboard shortcuts keep working while the desktop legend card is open', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard shortcuts are a desktop interaction');
  await openMap(page);
  await chooseTopFive(page, isMobile);
  await expect(page.locator('#mobile-legend-dialog')).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.locator('#search')).toBeFocused();
});

test('nothing is highlighted until a community is chosen, and closing the details deselects', async ({
  page,
  isMobile,
}) => {
  await openMap(page);
  await chooseTopFive(page, isMobile);
  const outline = page.locator('#composition-map .community-selected-outline');
  await expect(page.locator('.population-donut').first()).toBeAttached();
  await expect(page.locator('.selected-donut')).toHaveCount(0);
  await expect(page.locator('.focus-label')).toHaveCount(0);
  await expect(outline).toHaveCount(0);

  await page.locator('#search').fill('aspen');
  await page.locator('#search').press('Enter');
  await expect(outline).not.toHaveCount(0);
  await expect(page).toHaveURL(/#ASP\?/);

  await page.locator(isMobile ? '#mobile-sheet-close' : '#desktop-detail-close').click();
  await expect(outline).toHaveCount(0);
  await expect(page.locator('.selected-donut')).toHaveCount(0);
  await expect(page).not.toHaveURL(/ASP/);
  if (isMobile) await expect(page.locator('.sidebar')).toHaveAttribute('data-sheet-snap', 'closed');
  else await expect(page.locator('#desktop-details-toggle')).toBeDisabled();
});

test('ring segments follow the legend order, whatever order the groups were ticked in', async ({ page, isMobile }) => {
  await openMap(page);
  await openMenu(page, isMobile);
  await page.locator('#groups-button').click();
  for (const id of ['filipino', 'chinese', 'south_asian']) await page.locator(`#group-${id}`).check();
  await page.locator('#close-groups').click();
  const ringColours = () =>
    page
      .locator('.population-donut svg')
      .first()
      .evaluate(svg => [...svg.querySelectorAll('circle[stroke]')].slice(0, 3).map(c => c.getAttribute('stroke')));
  // South Asian, Chinese, Filipino: the order of the legend and of a reloaded link.
  const expected = ['#518a7b', '#c29b4d', '#5c8eac'];
  await expect.poll(ringColours).toEqual(expected);
  await page.reload();
  await expect(page.locator('#loading-overlay')).toBeHidden();
  await expect.poll(ringColours).toEqual(expected);
});

test('a chosen community is framed clear of the desktop legend card', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the persistent legend card is a desktop feature');
  await page.setViewportSize({ width: 1024, height: 768 });
  await openMap(page, '?groups=south_asian,chinese,black,filipino,latin_american&income=1&layers=transit');
  const legend = page.locator('#mobile-legend-dialog');
  await expect(legend).toBeVisible();
  for (const name of ['aspen woods', 'beltline', 'cranston']) {
    await page.locator('#search').fill(name);
    await page.locator('#search').press('Enter');
    // Its ring and its name are drawn, which they are not when the card covers them.
    await expect(page.locator('.selected-donut')).toHaveCount(1);
    await expect(page.locator('.focus-label')).toHaveCount(1);
    const card = await legend.boundingBox();
    const ring = await page.locator('.selected-donut').boundingBox();
    const centre = { x: ring.x + ring.width / 2, y: ring.y + ring.height / 2 };
    expect(centre.x > card.x + card.width || centre.y < card.y).toBe(true);
  }
});

test('on a narrow desktop window the legend and the switcher stay clear of other controls', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'this is about the desktop layout at tablet width');
  await page.setViewportSize({ width: 768, height: 900 });
  const overlap = async (first, second) => {
    const a = await page.locator(first).boundingBox();
    const b = await page.locator(second).boundingBox();
    const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    return x > 0 && y > 0;
  };
  // Details drawer, wide menu and a full legend at once: the tightest case.
  await openMap(page, 'ASP?groups=south_asian,chinese,black,filipino,latin_american&income=1&layers=transit');
  await page.locator('#desktop-menu-toggle').click();
  await expect(page.locator('body')).toHaveClass(/desktop-menu-expanded/);
  await expect(page.locator('#close-mobile-legend')).toBeInViewport({ ratio: 1 });
  expect(await overlap('#mobile-legend-dialog', '.map-tools')).toBe(false);
  await page.locator('#fit-city').click();

  await page.locator('#distribution-tab').click();
  await expect(page.locator('.comparison-pager')).toBeVisible();
  expect(await overlap('.search-wrap', '.comparison-pager')).toBe(false);
  await expect(page.locator('#next-groups')).toBeInViewport({ ratio: 1 });
  await page.locator('#next-groups').click();
  await expect(page.locator('#comparison-select option:checked')).toHaveText('Chinese');
});

test('a hover tooltip near the top of the map opens where it can be read', async ({ page, isMobile }) => {
  test.skip(isMobile, 'tooltips are a pointer-hover feature');
  await page.setViewportSize({ width: 1280, height: 620 });
  await openMap(page, '?groups=south_asian,chinese,black,filipino,latin_american');
  // Livingston is at the northern edge of the city view: a tooltip above it would leave the window.
  await page.locator('#composition-map path[data-community="LIV"]').hover();
  const tooltip = page.locator('.community-tooltip');
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText('Livingston');
  await expect(tooltip).toBeInViewport({ ratio: 1 });
  await expect(tooltip).toHaveClass(/leaflet-tooltip-bottom/);
});

test('group search matches the label shown in the current language', async ({ page, isMobile }) => {
  await openMap(page);
  await openMenu(page, isMobile);
  await page.locator('#groups-button').click();
  // "Census category" is only in the displayed English label, not in the short source name.
  await page.locator('#group-search').fill('census cat');
  await expect(page.locator('.group-option')).toHaveCount(1);
  await expect(page.locator('.group-option')).toContainText('Not a visible minority (Census category)');
  await page.locator('#group-search').fill('zzzz');
  await expect(page.locator('#group-list')).toHaveText('No matching group.');
});

test('the legend lists "Other groups" only while some group is unselected', async ({ page, isMobile }) => {
  await openMap(page);
  await openMenu(page, isMobile);
  await page.locator('#groups-button').click();
  await page.locator('#default-groups').click();
  const key = page.locator('#donut-key');
  await expect(key).toContainText('Other groups');
  await page.locator('#all-groups').click();
  await expect(page.locator('#group-count')).toHaveText('13');
  await expect(key).not.toContainText('Other groups');
  await expect(key).toContainText('Source-table discrepancy');
});

test('an untouched city view is fitted again when the desktop window is resized', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone keeps its camera while the keyboard resizes the viewport');
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openMap(page);
  const cityFits = async () => {
    const { height } = page.viewportSize();
    return page.evaluate(height => {
      const boxes = [...document.querySelectorAll('#composition-map path[data-community]')]
        .map(path => path.getBoundingClientRect())
        .filter(box => box.width > 0);
      return Math.min(...boxes.map(box => box.top)) >= 0 && Math.max(...boxes.map(box => box.bottom)) <= height;
    }, height);
  };
  expect(await cityFits()).toBe(true);
  await page.setViewportSize({ width: 900, height: 600 });
  await expect.poll(cityFits).toBe(true);
  // Once the user has zoomed, resizing keeps their zoom instead of fitting the city again.
  const scale = async () => (await page.locator('#composition-map path[data-community="BLN"]').boundingBox()).width;
  const fitted = await scale();
  await page.locator('#zoom-in').click();
  await expect.poll(scale).toBeGreaterThan(fitted * 1.3);
  // Measure only once the zoom animation has finished.
  await expect(page.locator('#composition-map .leaflet-zoom-anim')).toHaveCount(0);
  const zoomed = await scale();
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.waitForTimeout(500);
  expect(Math.abs((await scale()) - zoomed)).toBeLessThan(1);
});

test('desktop keeps a legend card; mobile opens it on demand', async ({ page, isMobile }) => {
  await openMap(page);
  await chooseTopFive(page, isMobile);
  const legend = page.locator('#mobile-legend-dialog');
  if (isMobile) {
    await expect(legend).toBeHidden();
    await page.locator('#mobile-legend-button').click();
    await expect(legend).toBeVisible();
    expect(await legend.evaluate(dialog => dialog.matches(':modal'))).toBe(true);
  } else {
    await expect(legend).toBeVisible();
    expect(await legend.evaluate(dialog => dialog.matches(':modal'))).toBe(false);
    await expect(page.locator('#mobile-legend-button')).toBeHidden();
  }
});

test('a community tapped low on a phone stays visible above the details sheet', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the bottom sheet only exists on small screens');
  await openMap(page);
  // Cranston sits in the lower half of the city view, where the half-height sheet opens.
  const community = page.locator('#composition-map path[data-community="CRA"]');
  const before = await community.boundingBox();
  await page.touchscreen.tap(before.x + before.width / 2, before.y + before.height / 2);
  await expect(page.locator('.sidebar')).toHaveAttribute('data-sheet-snap', 'half');
  await expect(page).toHaveURL(/#CRA$/);
  // The sheet grows to half height with a short transition: wait for it to settle.
  const top = async () => (await page.locator('.sidebar').boundingBox()).y;
  await expect.poll(top).toBeLessThan(page.viewportSize().height * 0.55);
  const sheetTop = await top();
  expect(before.y + before.height / 2).toBeGreaterThan(sheetTop);
  await expect
    .poll(async () => {
      const box = await community.boundingBox();
      return box.y + box.height / 2;
    })
    .toBeLessThan(sheetTop);
});

test('search results show above the fully expanded details sheet on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the bottom sheet only exists on small screens');
  await openMap(page, 'ASP');
  await page.locator('#mobile-detail-handle').click();
  await expect(page.locator('.sidebar')).toHaveAttribute('data-sheet-snap', 'full');
  await page.locator('#search').fill('saddle ridge');
  // A real tap: it fails if the sheet covers the result.
  await page.locator('.search-result').first().click();
  await expect(page.locator('#community-name')).toHaveText('Saddle Ridge');
});

test('the mobile details sheet opens for a linked community', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the bottom sheet only exists on small screens');
  await openMap(page, 'ASP');
  await expect(page.locator('.sidebar')).toHaveAttribute('data-sheet-snap', 'half');
  await expect(page.locator('#community-name')).toHaveText('Aspen Woods');
});
