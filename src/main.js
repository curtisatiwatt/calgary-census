import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
// Order matters: shared base, then the two mutually exclusive layout shells, then
// everything drawn on or over the map (see the header of each file).
import './styles/base.css';
import './styles/mobile.css';
import './styles/desktop.css';
import './styles/map.css';
import { initDesktopUI } from './desktop-ui.js';
import { initMobileUI, getMobileMapInsets } from './mobile-ui.js';
import { initCommunitySheet } from './community-sheet.js';
import { loadCoreData, loadLayerData } from './data.js';
import { t, currentLanguage, initLanguagePreference, applyStaticTranslations, localizeHtml } from './i18n.js';
import { initTheme, refreshThemeControl, isDarkTheme } from './theme.js';
import { createMapTooltip } from './map-tooltip.js';
import { createCommunityHighlight } from './community-highlight.js';
import { createContextLayers } from './context-layers.js';
import { createFirstHint } from './first-hint.js';
import { glideHighlight } from './glide.js';
import { watchLeaving } from './leaving.js';
import {
  INCOME_BINS,
  isNumber,
  colorFor,
  money,
  number,
  percent,
  searchFeatures,
  matchRange,
  summarize,
  escapeHtml as esc,
  safeUrl,
  parseHashState,
  buildHashState,
  MAP_GROUND,
  FILL_OPACITY,
  blendColor,
  displayedFill,
  labelInk,
  ARROW_DIRECTIONS,
  nearestInDirection,
} from './map-utils.js';
import {
  POPULATION_BINS,
  COMPOSITION_OTHER_COLOR,
  POPULATION_GROUP_COLORS,
  populationShare,
  populationColor,
  donutSvg,
} from './population-utils.js';

const $ = id => document.getElementById(id);
const mobile = () => window.matchMedia('(max-width: 760px)').matches;
const sidebar = document.querySelector('.sidebar');
const dialog = $('method-dialog');
const state = {
  features: [],
  byCode: new Map(),
  metadata: {},
  counts: {},
  data: null,
  basemap: null,
  roads: true,
  labels: true,
  transit: false,
  landmarks: false,
  groups: [],
  groupById: new Map(),
  selectedGroups: [],
  colors: {},
  selected: null,
  selectionActive: false,
  mode: 'composition',
  income: false,
  contexts: [],
  comparisonContexts: [],
  composition: null,
  view: null,
  wholeCity: true,
  compareStart: 0,
  searchMatches: [],
  activeSearch: -1,
  loadError: null,
};
let syncing = false;
let syncFrame = null;
let lastMobile = mobile();
let mobileUI;
let communitySheet;
let desktopUI;
let firstHint;
// Set once the page is on show: from then on, changes the visitor makes are animated.
let live = false;
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let observedTextSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
const labelMeasure = document.createElement('canvas').getContext('2d');

function localize(...roots) {
  roots.filter(Boolean).forEach(root => applyStaticTranslations(root));
}

/**
 * The community drawn as selected. Until the user picks one, state.selected only
 * seeds the (hidden) detail panel and the keyboard tab stop, so nothing is highlighted.
 */
function activeCode() {
  return state.selectionActive ? state.selected : null;
}
function selectedGroups() {
  return state.groups.filter(g => state.selectedGroups.includes(g.id));
}
function populationRecord(code) {
  return state.data?.communities[code] || null;
}
function activeContexts() {
  return state.mode === 'composition' ? [state.composition].filter(Boolean) : state.comparisonContexts;
}
function closeTooltips(closePopups = true) {
  state.contexts.forEach(context => {
    context.tooltip.close();
    context.highlights?.clearHover();
    if (closePopups) context.map.closePopup();
  });
}
function setCollapsed(collapsed) {
  if (mobile() && communitySheet && communitySheet.getState() !== 'closed')
    communitySheet.setSnap(collapsed ? 'peek' : 'half');
  mobileUI?.refresh();
}
function toggleGroups(open) {
  $('groups-panel').hidden = !open;
  $('groups-button').setAttribute('aria-expanded', String(open));
  if (open) {
    toggleLayers(false);
    if (!mobile()) $('group-search').focus();
  }
  mobileUI?.refresh();
}

function toggleLayers(open) {
  $('layers-panel').hidden = !open;
  $('layers-button').setAttribute('aria-expanded', String(open));
  if (open) {
    toggleGroups(false);
    closeTooltips();
  }
  mobileUI?.refresh();
}

/**
 * Where a map's camera is or, while it travels, where it is headed. Whatever keeps or shares the
 * camera (a resize, the other view, the address) uses this, so a flight overtaken by one of them
 * ends at its destination instead of being left part of the way there.
 */
function cameraOf(context) {
  return context.flight?.to ?? { center: context.map.getCenter(), zoom: context.map.getZoom() };
}

function resizeMapsKeepingView() {
  const contexts = activeContexts();
  const current = contexts[0];
  if (!current?.map._loaded) return;
  const { center, zoom } = cameraOf(current);
  cancelAnimationFrame(syncFrame);
  syncFrame = null;
  syncing = true;
  for (const context of contexts) {
    context.map.invalidateSize({ pan: false });
    // Leaflet's size change can shift the geographic centre even with pan disabled.
    context.map.setView(center, zoom, { animate: false });
  }
  syncing = false;
  syncMaps(current);
  renderOverlays(contexts);
}

function updateLayerVisibility() {
  closeTooltips();
  for (const context of state.contexts) {
    context.contextLayers?.setVisible({
      roads: state.roads,
      transit: state.transit,
      landmarks: state.landmarks,
      communityLabels: state.labels,
    });
    updateLabels(context);
  }
  $('transit-legend').hidden = state.mode !== 'composition' || !state.transit;
  mobileUI?.refresh();
}

function renderMetadata() {
  const m = state.metadata;
  $('data-edition').textContent = t('meta.edition', { population: m.populationYear, income: m.incomeYear });
  $('income-detail-label').textContent = t('meta.incomeLabel', { year: m.incomeYear });
  $('city-income').textContent = t('city.value', { value: money(m.cityIncomeMedian) });
  $('coverage-text').textContent = t('meta.coverageShort', { areas: state.counts.total, year: m.populationYear });
  $('year-definition').textContent = t('meta.years', { population: m.populationYear, income: m.incomeYear });
  $('income-definition').textContent = m.incomeDefinition || '';
  $('population-definition').textContent = m.populationDefinition || '';
  $('children-definition').textContent = m.childrenDefinition || '';
  $('household-definition').textContent = m.householdSizeDefinition || '';
  $('latest-census-note').textContent = m.latestCensusNote || '';
  if (m.populationGroupsDefinition) $('population-groups-definition').textContent = m.populationGroupsDefinition;
  $('coverage-definition').textContent = t('meta.coverage', {
    areas: state.counts.total,
    groups: Object.keys(state.data.communities).length,
    income: state.counts.income,
  });
  $('boundary-note').textContent = m.boundaryNote || '';
  $('prepared-note').textContent = m.preparedDate ? t('meta.prepared', { date: m.preparedDate }) : '';
  $('license-note').textContent = m.license || '';
  $('source-list').replaceChildren();
  for (const source of m.sources || []) {
    const url = safeUrl(source.url);
    if (!url) continue;
    const link = document.createElement('a');
    Object.assign(link, {
      href: url,
      textContent: t(source.label),
      target: '_blank',
      rel: 'noopener noreferrer',
    });
    $('source-list').append(link);
  }
  // Legend swatches carry the colours as drawn (bin colour over the map ground at
  // the fill's opacity) for each theme, so the legend matches the map exactly.
  const swatch = (kind, light, dark) =>
    `--bin-light:${displayedFill(kind, light, false)};--bin-dark:${displayedFill(kind, dark, true)}`;
  $('income-ramp').innerHTML = INCOME_BINS.map(
    bin => `<span style="${swatch('income', bin.color, bin.color)}" title="${esc(bin.label)}"></span>`,
  ).join('');
  document.querySelectorAll('.population-bin-labels>span').forEach((node, index) => {
    const bin = POPULATION_BINS[index];
    if (bin) node.style.cssText = swatch('population', bin.color, bin.dark);
  });
  localize(
    document.querySelector('.app-header'),
    dialog,
    $('income-legend'),
    $('population-legend'),
    document.querySelector('.map-status'),
  );
}

function refreshGroupControl() {
  const groups = selectedGroups();
  const english = currentLanguage() === 'en';
  const selection = groups.length === 1 ? t(groups[0].label) : english ? `${groups.length}` : `${groups.length} 类`;
  const label = $('group-selection-label');
  if (label)
    label.textContent = groups.length
      ? `${english ? 'Groups: ' : '人群：'}${selection}`
      : english
        ? 'Choose groups'
        : '选择人群';
  $('groups-button').setAttribute(
    'aria-label',
    `${english ? 'Choose population groups' : '选择人口群体'}${groups.length ? ` · ${selection}` : ''}`,
  );
}

function renderGroupList() {
  const query = $('group-search').value.trim().toLowerCase();
  // Match what is on screen too: the English label can be longer than the short English name.
  const groups = state.groups.filter(g => `${g.label} ${g.name} ${t(g.label)}`.toLowerCase().includes(query));
  $('group-list').innerHTML = groups.length
    ? groups
        .map(
          g =>
            `<label class="group-option" for="group-${g.id}"><input type="checkbox" id="group-${g.id}" data-group="${g.id}" ${state.selectedGroups.includes(g.id) ? 'checked' : ''}><span class="group-name">${esc(g.label)}<small>${esc(currentLanguage() === 'zh' ? g.name : '')}</small></span><span class="group-city">${percent(populationShare(state.data.city, g.id))}</span></label>`,
        )
        .join('')
    : '<p class="no-results">没有找到这个类别。</p>';
  $('filter-count').textContent = t('groups.selectedCount', {
    selected: state.selectedGroups.length,
    total: state.groups.length,
  });
  localize($('group-list'));
  refreshGroupControl();
}

/** Record a new group selection in state and in every control; the maps are redrawn by the caller. */
function setGroupSelection(ids, rerender = true) {
  const compared = selectedGroups()[state.compareStart]?.id;
  state.selectedGroups = [...new Set(ids)].filter(id => state.groupById.has(id));
  // compareStart is a position in the selected list: keep pointing at the same
  // group when one listed before it is added or removed.
  const position = selectedGroups().findIndex(g => g.id === compared);
  state.compareStart =
    position >= 0 ? position : Math.min(state.compareStart, Math.max(0, state.selectedGroups.length - 1));
  $('group-count').textContent = state.selectedGroups.length;
  mobileUI?.refresh();
  $('filter-count').textContent = t('groups.selectedCount', {
    selected: state.selectedGroups.length,
    total: state.groups.length,
  });
  if (rerender) renderGroupList();
  refreshGroupControl();
  renderDonutKey();
  renderDetail();
}

function updateGroupSelection(ids, rerender = true) {
  setGroupSelection(ids, rerender);
  renderOverlays();
  if (state.mode === 'distribution') rebuildComparison();
  writeUrlState();
}

function renderDonutKey() {
  const groups = selectedGroups();
  $('composition-key').hidden = !groups.length;
  // "Other groups" is only a ring segment while some category is left unselected.
  const other =
    groups.length < state.groups.length
      ? `<span><i style="background:${COMPOSITION_OTHER_COLOR}"></i>其余类别</span>`
      : '';
  $('donut-key').innerHTML =
    groups.map(g => `<span><i style="background:${state.colors[g.id]}"></i>${esc(g.label)}</span>`).join('') +
    (groups.length
      ? `${other}<span><i class="gap-swatch"></i>原表统计差额</span>`
      : '<span>未选择人口群体 · 点击“人群”添加</span>');
  localize($('donut-key'));
}

function renderDetail() {
  const feature = state.byCode.get(state.selected);
  if (!feature) return;
  const p = feature.properties;
  const record = populationRecord(p.code);
  $('community-name').textContent = p.name;
  $('community-meta').innerHTML = [p.sectorLabel, p.typeLabel]
    .filter(Boolean)
    .map(tag => `<span>${esc(tag)}</span>`)
    .join('');
  $('population').textContent = number(record?.population ?? p.population);
  $('collapsed-summary').textContent = t('detail.summary', {
    population: number(record?.population ?? p.population),
    income: money(p.income),
  });
  $('income-value').textContent = money(p.income);
  $('income-value').classList.toggle('missing', !isNumber(p.income));
  $('income-context').textContent = isNumber(p.income)
    ? t('detail.incomeContext', {
        ratio: (p.income / state.metadata.cityIncomeMedian).toFixed(2),
        rank: p.incomeRank,
        total: state.counts.income,
      })
    : '官方资料暂无同口径收入数值';
  $('children').textContent = percent(p.children);
  $('household').textContent = isNumber(p.householdSize)
    ? t('unit.people', { count: p.householdSize.toFixed(1) })
    : t('暂无数据');
  $('data-caveat').textContent = p.caveat || '';
  $('data-caveat').hidden = !p.caveat;
  const sourceUrl = safeUrl(record?.sourceUrl || p.sourceUrl);
  $('source-link').hidden = !sourceUrl;
  if (sourceUrl) $('source-link').href = sourceUrl;
  else $('source-link').removeAttribute('href');
  const groups = selectedGroups();
  if (!record) {
    $('composition-bars').innerHTML = '<p class="detail-empty">这个区域暂无可用的人口分类资料，不能当作 0 人。</p>';
    $('composition-basis').textContent = '';
    localize(sidebar);
    return;
  }
  if (!groups.length) {
    $('composition-bars').innerHTML = '<p class="detail-empty">点击“人群”选择想了解的类别。</p>';
    $('composition-basis').textContent = '';
    localize(sidebar);
    return;
  }
  const rows = groups.map(g => ({
    ...g,
    count: record.counts[g.id],
    share: populationShare(record, g.id),
    city: populationShare(state.data.city, g.id),
    color: state.colors[g.id],
  }));
  const remainder = state.groups.filter(g => !state.selectedGroups.includes(g.id));
  if (remainder.length)
    rows.push({
      id: 'other',
      label: '其余类别',
      count: remainder.reduce((sum, g) => sum + record.counts[g.id], 0),
      share: remainder.reduce((sum, g) => sum + record.counts[g.id], 0) / record.population,
      city: remainder.reduce((sum, g) => sum + state.data.city.counts[g.id], 0) / state.data.city.population,
      color: COMPOSITION_OTHER_COLOR,
    });
  $('composition-bars').innerHTML = rows
    .map(
      row =>
        `<div class="composition-row" data-detail-group="${row.id}"><div class="bar-heading"><span>${esc(row.label)}</span><span><small>${t('unit.people', { count: number(row.count) })}</small><strong>${percent(row.share)}</strong></span></div><div class="bar-track"><span class="bar-fill" style="width:${Math.min(100, Math.max(0, (row.share || 0) * 100))}%;background:${row.color}"></span><i class="city-reference" style="left:${Math.min(100, Math.max(0, (row.city || 0) * 100))}%" title="${esc(t('city.value', { value: percent(row.city) }))}"></i></div><span class="sr-only">${esc(t('city.share', { value: percent(row.city) }))}</span></div>`,
    )
    .join('');
  // Bars grow in when another community is opened, not when the same one is redrawn.
  const bars = $('composition-bars');
  bars.classList.toggle('arriving', bars.dataset.community !== String(p.code));
  bars.dataset.community = p.code;
  const sum = Object.values(record.counts).reduce((a, b) => a + b, 0);
  const difference = Math.abs(sum - record.population);
  const basis = [
    t('占比按人数 ÷ 同表私人住户人口计算。灰色为未勾选类别，留白为原表统计差额。'),
    difference > 35 || difference / record.population > 0.01
      ? t('detail.discrepancy', { sum: number(sum), population: number(record.population) })
      : t('原始人数经过统计取整。'),
  ];
  // Chinese sentences run together; English ones need a space after the full stop.
  $('composition-basis').textContent = basis.map(part => part.trim()).join(currentLanguage() === 'en' ? ' ' : '');
  localize(sidebar);
}

/** What a community is filled with: its statistic's colour, or nothing where the source has no value. */
function fillFor(context, feature, dark) {
  const p = feature.properties;
  const theme = dark ? 'dark' : 'light';
  if (context.groupId) {
    const share = populationShare(populationRecord(p.code), context.groupId);
    return share === null
      ? { missing: true }
      : { color: populationColor(share, dark), opacity: FILL_OPACITY.population[theme] };
  }
  if (state.income)
    return isNumber(p.income) ? { color: colorFor(p.income), opacity: FILL_OPACITY.income[theme] } : { missing: true };
  return { color: dark ? '#263b42' : '#e0e8dc', opacity: 0.72 };
}

function styleFor(context, feature) {
  const dark = isDarkTheme();
  const fill = fillFor(context, feature, dark);
  // "No data" is a diagonal hatch (the pattern in index.html) with a dashed edge:
  // a texture cannot be mistaken for the lowest step of a colour scale.
  return {
    color: fill.missing ? (dark ? '#6f868c' : '#a7b3ac') : dark ? '#5a7075' : '#fafbf5',
    weight: 0.75,
    opacity: 1,
    fillColor: fill.missing ? 'url(#no-data-hatch)' : fill.color,
    fillOpacity: fill.missing ? 1 : fill.opacity,
    dashArray: fill.missing ? '3 3' : null,
  };
}

/** The opaque colour a community appears in, used to pick a readable label ink. */
function shownFill(context, feature) {
  const dark = isDarkTheme();
  const ground = MAP_GROUND[dark ? 'dark' : 'light'];
  const fill = fillFor(context, feature, dark);
  return fill.missing ? ground : blendColor(fill.color, ground, fill.opacity);
}

function refreshStyles() {
  for (const context of state.contexts) {
    for (const layer of context.layers.values()) layer.setStyle(styleFor(context, layer.feature));
    context.highlights?.setSelected(activeCode());
    context.highlights?.refresh();
  }
}

/** One "label … value" line of the hover tooltip; `colour` adds the ring's dot for a population group. */
function tipRow(label, value, colour = '') {
  const dot = colour ? `<i style="background:${esc(colour)}"></i>` : '';
  return `<span class="tip-row"><span>${dot}${esc(label)}</span> <b>${esc(value)}</b></span>`;
}

function tooltipContent(feature, context) {
  const p = feature.properties;
  const record = populationRecord(p.code);
  if (context.groupId) {
    const group = state.groupById.get(context.groupId);
    const count = record?.counts[group.id];
    const share = percent(populationShare(state.data.city, group.id));
    // Without a published count, show only the city reference rather than "No data people".
    const rows = [
      tipRow(t(group.label), percent(populationShare(record, group.id))),
      isNumber(count) ? tipRow(t('tooltip.peopleLabel'), number(count)) : '',
      tipRow(t('tooltip.cityLabel'), share),
    ];
    return localizeHtml(
      `<strong>${esc(p.name)}</strong>${rows.join('')}<span class="tip-note">点击固定社区，查看完整构成</span>`,
    );
  }
  // An area with neither an income nor a population table says so once.
  if (!record && !isNumber(p.income) && !isNumber(p.population))
    return localizeHtml(
      `<strong>${esc(p.name)}</strong><span class="tip-row"><span>该区域暂无普查数据</span></span><span class="tip-note">点击查看社区详情</span>`,
    );
  const groups = record
    ? selectedGroups()
        .slice(0, 5)
        .map(g => tipRow(t(g.label), percent(populationShare(record, g.id)), state.colors[g.id]))
        .join('')
    : '<span class="tip-row"><span>人口分类暂无数据</span></span>';
  return localizeHtml(
    `<strong>${esc(p.name)}</strong>${tipRow(t('tooltip.incomeLabel'), money(p.income))}${tipRow(t('tooltip.populationLabel'), number(record?.population ?? p.population))}${groups}<span class="tip-note">点击查看社区详情</span>`,
  );
}

function createMap(element, groupId = null) {
  const map = L.map(element, {
    zoomControl: false,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    minZoom: 8,
    maxZoom: 17,
    attributionControl: false,
  });
  const context = {
    map,
    groupId,
    layers: new Map(),
    donuts: L.layerGroup(),
    labels: L.layerGroup(),
    donutCount: 0,
    // The community that currently holds this map's single tab stop.
    focusCode: state.selected,
  };
  context.tooltip = createMapTooltip({
    map,
    tooltip: L.tooltip({ className: 'community-tooltip', direction: 'top', opacity: 0.98 }),
    enabled: () => !mobile(),
    hoverEnabled: () => window.matchMedia('(any-hover: hover)').matches,
    // Stay inside the window and out from under the rail or the details drawer.
    area: () => {
      const frame = map.getContainer().getBoundingClientRect();
      return {
        left: frame.left + (desktopUI?.getInsets().left || 0),
        top: frame.top + 8,
        right: frame.right - 8,
      };
    },
  });
  for (const [name, zIndex] of [
    ['water', 410],
    ['roads', 420],
    ['donuts', 450],
    ['labels', 470],
  ]) {
    map.createPane(name);
    map.getPane(name).style.zIndex = zIndex;
    if (name !== 'donuts') map.getPane(name).style.pointerEvents = 'none';
  }
  context.highlights = createCommunityHighlight({
    L,
    map,
    features: state.features,
    isDark: isDarkTheme,
    hoverEnabled: () => !mobile() && window.matchMedia('(any-hover: hover)').matches,
  });
  context.highlights.setSelected(activeCode());
  context.donuts.addTo(map);
  context.labels.addTo(map);
  context.boundaries = L.geoJSON(
    { type: 'FeatureCollection', features: state.features },
    {
      style: feature => styleFor(context, feature),
      onEachFeature(feature, layer) {
        const code = feature.properties.code;
        context.layers.set(code, layer);
        layer.on('add', () => {
          const path = layer.getElement();
          if (!path) return;
          path.setAttribute('data-community', code);
          path.setAttribute('aria-label', feature.properties.name);
          path.setAttribute('role', 'button');
          // Roving tab stop: one community per map is tabbable; arrows move between them.
          path.setAttribute('tabindex', code === context.focusCode ? '0' : '-1');
        });
        layer.on('click', () => {
          selectCommunity(code, false);
          toggleGroups(false);
        });
        context.highlights.bind(layer, code);
        context.tooltip.bind(layer, {
          content: () => tooltipContent(feature, context),
          anchor: event => event?.latlng || layer.getBounds().getCenter(),
        });
      },
    },
  ).addTo(map);
  // One listener per map handles the keys for all of its community paths.
  map.getContainer().addEventListener('keydown', event => {
    const code = event.target.closest?.('path[data-community]')?.dataset.community;
    if (code) communityKeydown(context, code, event);
  });
  // Tabbing onto a community that was panned out of view brings it back. This
  // runs in the capture phase, before the outline and tooltip react to the focus.
  map.getContainer().addEventListener(
    'focus',
    event => {
      const path = event.target.closest?.('path[data-community]');
      const centroid = path?.matches(':focus-visible') && state.byCode.get(path.dataset.community)?.properties.centroid;
      if (centroid) map.panInside([centroid[1], centroid[0]], { ...fitPadding(map), animate: false });
    },
    true,
  );
  if (!groupId) {
    context.contextLayers = createContextLayers({
      context,
      visible: {
        roads: state.roads,
        transit: state.transit,
        landmarks: state.landmarks,
        communityLabels: state.labels,
      },
      getLabelObstacles: () => [...mapLabelObstacles(map), ...(context.donutBoxes || [])],
      getFocusPadding: () => fitPadding(map),
      onStationOpen: () => {
        closeTooltips();
        toggleGroups(false);
        toggleLayers(false);
        if (mobile()) setCollapsed(true);
      },
    });
  } else {
    renderComparisonBasemap(context);
  }
  state.contexts.push(context);
  map.on('popupopen', () => {
    context.popupOpen = true;
  });
  map.on('popupclose', () => {
    context.popupOpen = false;
  });
  map.on('movestart zoomstart', () => {
    context.tooltip.close();
    if (!syncing) closeTooltips(false);
  });
  map.on('dragstart', () => {
    state.wholeCity = false;
    endFlight(context);
  });
  map.on('move', () => {
    if (context.flight) keepDrawn(context);
  });
  map.on('moveend', () => endFlight(context));
  map.on('zoomstart', () => {
    if (syncing) return;
    state.wholeCity = false;
    endFlight(context);
  });
  map.on('move', () => {
    if (syncing || !activeContexts().includes(context)) return;
    cancelAnimationFrame(syncFrame);
    syncFrame = requestAnimationFrame(() => syncMaps(context));
  });
  map.on('moveend', () => {
    if (syncing || !activeContexts().includes(context)) return;
    syncMaps(context);
    renderOverlays();
  });
  return context;
}

// Context layers load after the census map is usable; transit and landmarks
// only when first switched on.
const layerData = {};
const layerRequests = {};
const layerFailures = new Set();
const LAYER_NAMES = { basemap: '道路与河流', railways: '铁路', transit: 'CTrain 线路与车站', landmarks: '地理地标' };
function ensureLayer(name) {
  if (layerData[name] || layerRequests[name]) return;
  layerFailures.delete(name);
  layerRequests[name] = loadLayerData(name)
    .then(data => {
      layerData[name] = data;
      attachLayers();
    })
    .catch(() => {
      layerFailures.add(name);
    })
    .finally(() => {
      delete layerRequests[name];
      renderLayerWarning();
    });
}
function attachLayers() {
  const layers = state.composition?.contextLayers;
  if (layers) {
    if (layerData.basemap) layers.setBasemap(layerData.basemap[0]);
    if (layerData.railways) layers.setRailways(layerData.railways[0]);
    if (layerData.landmarks) layers.setLandmarks(...layerData.landmarks);
    if (layerData.transit) layers.setTransit(...layerData.transit);
  }
  if (layerData.basemap && !state.basemap) {
    state.basemap = layerData.basemap[0];
    state.comparisonContexts.filter(context => !context.refreshBasemap).forEach(renderComparisonBasemap);
  }
  renderOverlays();
}
/** Names the layers that failed to load, as long as they are still switched on. */
function renderLayerWarning() {
  const wanted = { basemap: true, railways: state.roads, transit: state.transit, landmarks: state.landmarks };
  const failed = [...layerFailures].filter(name => wanted[name]).map(name => t(LAYER_NAMES[name]));
  const changed = $('map-warning').hidden !== !failed.length;
  $('map-warning').hidden = !failed.length;
  // Map labels and rings keep clear of the banner, so place them again when it comes or goes.
  if (changed) renderOverlays();
  if (!failed.length) return;
  const sentence = t('warning.layers', { layers: failed.join(t('list.separator')) });
  // The list opens the sentence, and some layer names are lower-case mid-sentence words.
  $('map-warning').textContent = sentence.charAt(0).toUpperCase() + sentence.slice(1);
}
function ensureVisibleLayers() {
  ensureLayer('basemap');
  if (state.roads) ensureLayer('railways');
  if (state.transit) ensureLayer('transit');
  if (state.landmarks) ensureLayer('landmarks');
}

const LAYER_TOGGLES = ['roads', 'labels', 'transit', 'landmarks'];
function setRovingCommunity(context, code) {
  if (!context.layers.has(code)) return;
  if (context.focusCode && context.focusCode !== code)
    context.layers.get(context.focusCode)?.getElement()?.setAttribute('tabindex', '-1');
  context.focusCode = code;
  context.layers.get(code).getElement()?.setAttribute('tabindex', '0');
}
/** Nearest community centre in the arrow's direction, favouring ones straight ahead. */
function neighbourInDirection(map, code, direction) {
  const point = feature => map.latLngToContainerPoint([feature.properties.centroid[1], feature.properties.centroid[0]]);
  const others = state.features.filter(feature => feature.properties.code !== code);
  return others[nearestInDirection(point(state.byCode.get(code)), others.map(point), direction)] || null;
}
function communityKeydown(context, code, event) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    selectCommunity(code, false);
    toggleGroups(false);
    return;
  }
  const direction = ARROW_DIRECTIONS[event.key];
  if (!direction) return;
  // Arrows move between communities instead of panning the map.
  event.preventDefault();
  event.stopPropagation();
  const next = neighbourInDirection(context.map, code, direction);
  if (!next) return;
  const nextCode = next.properties.code;
  setRovingCommunity(context, nextCode);
  context.map.panInside([next.properties.centroid[1], next.properties.centroid[0]], {
    ...fitPadding(context.map),
    animate: false,
  });
  context.layers.get(nextCode).getElement()?.focus({ preventScroll: true });
}

function renderComparisonBasemap(context) {
  if (!state.basemap?.features) return;
  // Light, non-interactive basemap on canvas; communities above stay SVG.
  const water = L.geoJSON(state.basemap, {
    filter: f => f.properties.kind === 'water',
    pane: 'water',
    renderer: L.canvas({ pane: 'water' }),
    interactive: false,
  }).addTo(context.map);
  const roadRenderer = L.canvas({ pane: 'roads' });
  const roadEdges = L.geoJSON(state.basemap, {
    filter: f => f.properties.kind === 'road',
    pane: 'roads',
    renderer: roadRenderer,
    interactive: false,
  }).addTo(context.map);
  const roads = L.geoJSON(state.basemap, {
    filter: f => f.properties.kind === 'road',
    pane: 'roads',
    renderer: roadRenderer,
    interactive: false,
  }).addTo(context.map);
  context.refreshBasemap = () => {
    const dark = isDarkTheme();
    water.setStyle({
      color: dark ? '#3e6976' : '#8bb8c1',
      weight: 0.55,
      fillColor: dark ? '#234958' : '#b5d3d8',
      fillOpacity: 0.75,
    });
    roadEdges.setStyle({ color: dark ? '#223239' : '#737b80', weight: 3, opacity: 0.8 });
    roads.setStyle({ color: dark ? '#a6b0b5' : '#ffffff', weight: 1.6, opacity: 0.95 });
  };
  context.refreshBasemap();
}

function syncMaps(source) {
  if (!state.contexts.includes(source) || !activeContexts().includes(source) || !source.map._loaded || syncing) return;
  syncing = true;
  const { center, zoom } = cameraOf(source);
  state.view = { center: [center.lat, center.lng], zoom };
  for (const context of activeContexts()) if (context !== source) context.map.setView(center, zoom, { animate: false });
  syncing = false;
}

function mapLabelObstacles(map) {
  const size = map.getSize();
  const mapRect = map.getContainer().getBoundingClientRect();
  const visible = node => node.offsetWidth && node.offsetHeight;
  const rectOf = node => {
    const r = node.getBoundingClientRect();
    return { x: r.left - mapRect.left - 5, y: r.top - mapRect.top - 5, w: r.width + 10, h: r.height + 10 };
  };
  const floating = ['.map-tools', '#mobile-legend-button', '#map-warning'];
  let bands;
  if (mobile()) {
    const { top, bottom, left, right } = getMobileMapInsets();
    bands = [
      { x: 0, y: 0, w: size.x, h: top },
      { x: 0, y: size.y - bottom, w: size.x, h: bottom },
      { x: 0, y: 0, w: left, h: size.y },
      { x: size.x - right, y: 0, w: right, h: size.y },
    ];
  } else {
    // Desktop only covers the map with a rail/details panel on the left and a
    // few floating boxes; the rest of the top edge stays available for labels.
    const { left } = desktopUI?.getInsets() || { left: 0 };
    bands = [{ x: 0, y: 0, w: left, h: size.y }];
    floating.push('.app-header', '.comparison-pager', '#mobile-legend-dialog[open]');
  }
  const controls = [...document.querySelectorAll(floating.join(','))].filter(visible).map(rectOf);
  return [...bands, ...controls];
}

function fitPadding(map) {
  if (!mobile()) {
    const inset = desktopUI?.getInsets() || { top: 24, right: 24, bottom: 24, left: 24 };
    const top = inset.top + 24;
    const right = inset.right + 24;
    let left = inset.left + 24;
    let bottom = Math.max(100, inset.bottom + 24);
    // The legend card covers the map's bottom-left corner. Leaflet pads whole
    // edges only, so stay clear of it by giving up either the strip beside it or
    // the strip above it, whichever leaves more of the map.
    const legend = $('mobile-legend-dialog');
    if (legend.open) {
      const size = map.getSize();
      const frame = map.getContainer().getBoundingClientRect();
      const card = legend.getBoundingClientRect();
      const beside = Math.max(left, card.right - frame.left + 16);
      const above = Math.max(bottom, frame.bottom - card.top + 16);
      const area = (l, b) => Math.max(0, size.x - l - right) * Math.max(0, size.y - top - b);
      if (area(beside, bottom) >= area(left, above)) left = beside;
      else bottom = above;
    }
    return { paddingTopLeft: [left, top], paddingBottomRight: [right, bottom] };
  }
  const { top, left, right } = getMobileMapInsets();
  // Fit to the destination stop, rather than the old height during its animation.
  const bottom = (communitySheet?.getTargetInset() || 0) + 14;
  const size = map.getSize();
  const available = Math.max(0, size.y - 120);
  const total = top + bottom + 32;
  const scale = total > available ? available / total : 1;
  return {
    paddingTopLeft: [Math.max(16, left || 0), (top + 16) * scale],
    paddingBottomRight: [Math.max(16, right || 0), (bottom + 16) * scale],
  };
}

/** Camera moves the visitor asks for travel there once the page is on show, unless they prefer less motion. */
function cameraTravels() {
  return live && !prefersReducedMotion.matches;
}

/** How long a flight may take: a short hop is quick, a trip across the city a little longer, nothing over 0.6s. */
function travelSeconds(map, center, zoom) {
  const size = map.getSize();
  const from = map.project(map.getCenter(), map.getZoom());
  const distance = from.distanceTo(map.project(center, map.getZoom())) / Math.hypot(size.x, size.y);
  return Math.min(0.6, 0.3 + 0.1 * distance + 0.06 * Math.abs(zoom - map.getZoom()));
}

/** The camera that frames `bounds` within the padding, worked out the way Leaflet's own fitBounds does. */
function framing(map, bounds, options) {
  const topLeft = L.point(options.paddingTopLeft || [0, 0]);
  const bottomRight = L.point(options.paddingBottomRight || [0, 0]);
  const zoom = Math.min(options.maxZoom ?? Infinity, map.getBoundsZoom(bounds, false, topLeft.add(bottomRight)));
  const middle = map.project(bounds.getSouthWest(), zoom).add(map.project(bounds.getNorthEast(), zoom)).divideBy(2);
  return { center: map.unproject(middle.add(bottomRight.subtract(topLeft).divideBy(2)), zoom), zoom };
}

/**
 * Take a map's camera to `bounds`: in one step, or as a short flight when `travel` is set.
 * A flight ends with the same events as a jump, so the map's own handlers redraw the overlays.
 */
function frameBounds(context, bounds, options, travel) {
  const map = context.map;
  if (travel && cameraTravels()) {
    const to = framing(map, bounds, options);
    const here = map.project(map.getCenter(), map.getZoom());
    const far = here.distanceTo(map.project(to.center, map.getZoom())) > 2 || Math.abs(to.zoom - map.getZoom()) > 0.01;
    if (far) {
      beginFlight(context, to);
      map.flyTo(to.center, to.zoom, { duration: travelSeconds(map, to.center, to.zoom) });
      return;
    }
  }
  map.fitBounds(bounds, { ...options, animate: false });
}

/**
 * Leaflet only rescales what it had drawn until a flight ends, which leaves bare ground wherever
 * the camera pulls back or travels on. While a flight lasts, the map is redrawn each time the view
 * has left what was drawn, and rings and names step back until the ones for the new view arrive.
 */
function beginFlight(context, to) {
  context.flight = { to, drawn: context.map.getBounds().pad(0.08), next: performance.now() + 90 };
  context.map.getContainer().classList.add('map-travelling');
}
function keepDrawn(context) {
  const { map, flight } = context;
  const now = performance.now();
  if (now < flight.next || flight.drawn.contains(map.getBounds())) return;
  map.fire('viewreset');
  flight.drawn = map.getBounds().pad(0.08);
  // A redraw is cheap on a laptop and costs several frames on a slow phone, so the next one
  // waits four times as long as this one took: the flight stays mostly in motion on any device.
  flight.next = performance.now() + Math.max(90, (performance.now() - now) * 4);
}
function endFlight(context) {
  if (!context.flight) return;
  context.flight = null;
  context.map.getContainer().classList.remove('map-travelling');
}

function fitCity(travel = false) {
  const contexts = activeContexts();
  if (!contexts.length) return;
  closeTooltips();
  syncing = true;
  const first = contexts[0];
  frameBounds(first, first.boundaries.getBounds(), fitPadding(first.map), travel === true);
  syncing = false;
  syncMaps(first);
  state.wholeCity = true;
  renderOverlays(contexts);
}

function fitCommunity(code, collapse = true) {
  const contexts = activeContexts();
  const layer = contexts[0]?.layers.get(code);
  if (!layer) return;
  if (mobile() && collapse) setCollapsed(true);
  syncing = true;
  frameBounds(contexts[0], layer.getBounds(), { ...fitPadding(contexts[0].map), maxZoom: 14 }, true);
  syncing = false;
  state.wholeCity = false;
  syncMaps(contexts[0]);
  renderOverlays(contexts);
}

/** Keep the shareable URL in step with the view (community, view, groups, layers). */
function writeUrlState() {
  if (!state.data) return;
  // Every change of selection, view, groups or layers passes through here: the visitor has found their way.
  firstHint?.dismiss();
  const hash = buildHashState({
    // Canonical (display) order, so the first listed group is the compare view's default.
    code: state.selectionActive ? state.selected : null,
    view: state.mode,
    groups: selectedGroups().map(g => g.id),
    compare: selectedGroups()[state.compareStart]?.id,
    income: state.income,
    transit: state.transit,
    landmarks: state.landmarks,
    roads: state.roads,
    labels: state.labels,
  });
  try {
    history.replaceState(null, '', hash || `${location.pathname}${location.search}`);
  } catch {
    /* embedded preview */
  }
}
function readUrlState() {
  return parseHashState(
    location.hash,
    state.features,
    state.groups.map(g => g.id),
  );
}
function applyUrlState(link) {
  state.income = link.income;
  $('income-toggle').checked = link.income;
  $('income-legend').hidden = !link.income;
  for (const layer of LAYER_TOGGLES) {
    state[layer] = link[layer];
    $(`${layer}-toggle`).checked = link[layer];
  }
  updateLayerVisibility();
  ensureVisibleLayers();
  renderLayerWarning();
  // Settle the groups and the compared one first, then draw the view once.
  setGroupSelection(link.groups);
  state.compareStart = Math.max(
    0,
    selectedGroups().findIndex(g => g.id === link.compare),
  );
  if (link.view !== state.mode) selectView(link.view);
  else if (state.mode === 'distribution') rebuildComparison();
  else renderOverlays();
  refreshStyles();
  // A link without a community means "nothing selected", not "keep the last one".
  if (!link.code) clearSelection();
  else if (!state.selectionActive || link.code !== state.selected) selectCommunity(link.code);
  writeUrlState();
}

function selectCommunity(code, zoom = true, expand = true) {
  if (!state.byCode.has(code)) return;
  closeTooltips();
  state.selected = code;
  if (expand) state.selectionActive = true;
  renderDetail();
  if (expand) {
    // Both layouts record the open panel, so crossing the breakpoint keeps it open.
    communitySheet.open('half');
    desktopUI?.openDetails();
  } else communitySheet?.refresh();
  refreshStyles();
  for (const context of state.contexts) setRovingCommunity(context, code);
  renderOverlays();
  renderComparisonHeadings();
  if (zoom) fitCommunity(code, false);
  else if (expand) {
    // Keep the chosen community clear of the details: the drawer on desktop, the
    // half-height sheet on a phone. Nothing moves when it is already in the open.
    const centroid = state.byCode.get(code).properties.centroid;
    const context = activeContexts()[0];
    if (centroid && context)
      context.map.panInside([centroid[1], centroid[0]], {
        ...fitPadding(context.map),
        // The map slides aside in step with the panel that is opening over it.
        animate: cameraTravels(),
        duration: 0.25,
      });
  }
  if (expand) $('announcer').textContent = t('announce.selected', { name: state.byCode.get(code).properties.name });
  if (expand) writeUrlState();
}

/** Keyboard focus returns to the map's community tab stop when its panel goes away. */
function focusMapCommunity() {
  const context = activeContexts()[0];
  const path = context?.layers.get(context.focusCode)?.getElement();
  (path || context?.map.getContainer())?.focus({ preventScroll: true });
}

/** Closing the details (X, Escape, or a link without a community) returns to "nothing selected". */
function clearSelection() {
  if (!state.selectionActive) return;
  const hadFocus = sidebar.contains(document.activeElement);
  state.selectionActive = false;
  closeTooltips();
  if (communitySheet.getState() !== 'closed') communitySheet.setSnap('closed');
  desktopUI?.clearSelection();
  refreshStyles();
  renderOverlays();
  if (hadFocus) focusMapCommunity();
  $('announcer').textContent = t('announce.cleared');
  writeUrlState();
}

/** Rings claim their space first so every map label can avoid them. */
function renderOverlays(contexts = activeContexts()) {
  updateDonuts();
  contexts.forEach(updateLabels);
}

function updateDonuts() {
  const context = state.composition;
  if (!context || state.mode !== 'composition' || !context.map._loaded) return;
  context.tooltip.close();
  context.donuts.clearLayers();
  context.donutBoxes = [];
  context.donutCodes = new Set();
  const groups = selectedGroups();
  if (!groups.length) return;
  // Segments follow the legend and detail order, not the order groups were ticked in.
  const groupIds = groups.map(g => g.id);
  const map = context.map;
  const size = mobile() ? 28 : 32;
  const hitSize = mobile() ? 44 : size;
  const obstacles = mapLabelObstacles(map);
  const occupied = [];
  const selected = activeCode();
  const candidates = state.features
    .filter(
      f =>
        populationRecord(f.properties.code) &&
        map.getBounds().contains([f.properties.centroid[1], f.properties.centroid[0]]),
    )
    .sort((a, b) =>
      a.properties.code === selected
        ? -1
        : b.properties.code === selected
          ? 1
          : (populationRecord(b.properties.code)?.population || 0) -
            (populationRecord(a.properties.code)?.population || 0),
    );
  let shown = 0;
  for (const feature of candidates) {
    const p = feature.properties;
    const point = map.latLngToContainerPoint([p.centroid[1], p.centroid[0]]);
    if (
      point.x < hitSize / 2 ||
      point.y < hitSize / 2 ||
      point.x > map.getSize().x - hitSize / 2 ||
      point.y > map.getSize().y - hitSize / 2
    )
      continue;
    if (
      obstacles.some(
        b =>
          point.x + hitSize / 2 > b.x &&
          point.x - hitSize / 2 < b.x + b.w &&
          point.y + hitSize / 2 > b.y &&
          point.y - hitSize / 2 < b.y + b.h,
      )
    )
      continue;
    if (occupied.some(other => point.distanceTo(other) < hitSize + 14) && p.code !== selected) continue;
    const html = donutSvg(populationRecord(p.code), groupIds, state.colors, size);
    if (!html) continue;
    occupied.push(point);
    context.donutBoxes.push({
      x: point.x - size / 2 - 2,
      y: point.y - size / 2 - 2,
      w: size + 4,
      h: size + 4,
      code: p.code,
      ring: true,
    });
    context.donutCodes.add(p.code);
    const marker = L.marker([p.centroid[1], p.centroid[0]], {
      icon: L.divIcon({
        className: `population-donut${p.code === selected ? ' selected-donut' : ''}`,
        html,
        iconSize: [hitSize, hitSize],
        iconAnchor: [hitSize / 2, hitSize / 2],
      }),
      // Communities are reached by keyboard through their polygons; rings would duplicate every stop.
      pane: 'donuts',
      keyboard: false,
      title: t('ring.title', { name: p.name }),
      alt: t('ring.title', { name: p.name }),
      riseOnHover: false,
    }).addTo(context.donuts);
    marker.getElement()?.setAttribute('data-population-code', p.code);
    marker.getElement()?.setAttribute('aria-hidden', 'true');
    marker.on('click', () => {
      selectCommunity(p.code, false);
      toggleGroups(false);
    });
    context.highlights.bind(marker, p.code);
    context.tooltip.bind(marker, {
      content: () => tooltipContent(feature, context),
      anchor: () => marker.getLatLng(),
      offset: [0, -size / 2],
    });
    shown++;
  }
  context.donutCount = shown;
}

function updateLabels(context) {
  const map = context.map;
  if (!map._loaded) return;
  context.contextLayers?.update();
  context.labels.clearLayers();
  const comparison = Boolean(context.groupId);
  if (!comparison && !state.labels) return;
  const zoom = map.getZoom();
  const viewport = map.getSize();
  const tier =
    zoom < 11.5
      ? { cap: 32, pixels: 28000, minPopulation: 9000 }
      : zoom < 12.5
        ? { cap: 45, pixels: 22000, minPopulation: 3500 }
        : zoom < 13.5
          ? { cap: 70, pixels: 16000, minPopulation: 0 }
          : { cap: 100, pixels: 12000, minPopulation: 0 };
  const textScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
  const density = (comparison ? 1.7 : 1.2) * textScale * textScale;
  const cap = Math.max(
    3,
    Math.min(Math.round(tier.cap / density), Math.floor((viewport.x * viewport.y) / (tier.pixels * density))),
  );
  const fontSize = (zoom < 12 ? 12 : 13) * textScale;
  const selected = activeCode();
  const candidates = state.features
    .filter(feature => {
      const p = feature.properties;
      if (!map.getBounds().contains([p.centroid[1], p.centroid[0]])) return false;
      if (!comparison && state.landmarks && (p.code === 'CIA' || p.type === 'Major Park')) return false;
      if (p.code === selected) return true;
      if (/^\d/.test(p.name)) return false;
      if (zoom < 12.5 && (!isNumber(p.population) || p.population < tier.minPopulation)) return false;
      return zoom >= 13.5 || p.type === 'Residential';
    })
    .map(feature => {
      const p = feature.properties;
      const bounds = context.layers.get(p.code)?.getBounds();
      const area = bounds
        ? Math.abs((bounds.getEast() - bounds.getWest()) * (bounds.getNorth() - bounds.getSouth()))
        : 0;
      return { feature, priority: (p.population || 0) + area * 400000 };
    })
    .sort(
      (a, b) =>
        Number(b.feature.properties.code === selected) - Number(a.feature.properties.code === selected) ||
        b.priority - a.priority ||
        a.feature.properties.code.localeCompare(b.feature.properties.code),
    );
  const occupied = [
    ...(context.contextLayers?.labelBoxes || [...mapLabelObstacles(map), ...(context.donutBoxes || [])]),
  ];
  let shown = 0;
  for (const { feature } of candidates) {
    if (shown >= cap) break;
    const p = feature.properties;
    const prominent = p.code === selected;
    const label = p.name.toUpperCase();
    const size = fontSize;
    const maxWidth = Math.min(210 * textScale, viewport.x * 0.65);
    labelMeasure.font = `600 ${size}px ${getComputedStyle(document.documentElement).fontFamily}`;
    const lines = [''];
    for (const word of label.split(' ')) {
      const current = lines.length - 1;
      const next = lines[current] ? `${lines[current]} ${word}` : word;
      if (lines[current] && labelMeasure.measureText(next).width > maxWidth) lines.push(word);
      else lines[current] = next;
    }
    const width = Math.ceil(Math.max(54, ...lines.map(line => labelMeasure.measureText(line).width)) + 6);
    const height = Math.ceil(lines.length * size * 1.22);
    const point = map.latLngToContainerPoint([p.centroid[1], p.centroid[0]]);
    // Sit below (or else above) this community's own ring; centre the name when
    // no ring is drawn. Other communities' rings are hard obstacles with no gap.
    const hasRing = !comparison && context.donutCodes?.has(p.code);
    const others = occupied.filter(a => !(a.ring && a.code === p.code));
    const gapX = zoom < 12 ? 16 : 10;
    const gapY = zoom < 12 ? 12 : 7;
    const blocked = (box, loose = false) =>
      others.some(a => {
        const gx = a.ring ? 0 : loose ? 8 : gapX;
        const gy = a.ring ? 0 : loose ? 6 : gapY;
        return box.x < a.x + a.w + gx && box.x + box.w + gx > a.x && box.y < a.y + a.h + gy && box.y + box.h + gy > a.y;
      });
    const inView = box =>
      box.x >= 6 && box.y >= 8 && box.x + width <= viewport.x - 6 && box.y + height <= viewport.y - 18;
    const candidates = hasRing ? [20, -height - 18] : prominent ? [-height / 2, -height - 18, 32] : [-height / 2];
    const boxAt = candidate => ({ x: point.x - width / 2, y: point.y + candidate, w: width, h: height });
    const offset = candidates.find(candidate => {
      const box = boxAt(candidate);
      return inView(box) && !blocked(box, prominent);
    });
    if (offset === undefined) continue;
    const box = boxAt(offset);
    occupied.push(box);
    L.marker([p.centroid[1], p.centroid[0]], {
      icon: L.divIcon({
        className: `community-label ink-${labelInk(shownFill(context, feature))}${prominent ? ' focus-label' : ''}`,
        html: `<span style="font-size:${size}px;line-height:1.22;font-weight:600">${lines.map(esc).join('<br>')}</span>`,
        iconSize: [width, height],
        iconAnchor: [width / 2, -offset],
      }),
      interactive: false,
      keyboard: false,
      pane: 'labels',
      zIndexOffset: prominent ? 1000 : 0,
    }).addTo(context.labels);
    shown++;
  }
}

function renderMobileSummary() {
  const p = state.byCode.get(state.selected)?.properties;
  if (!p) return;
  if (state.mode === 'distribution') {
    const group = selectedGroups()[state.compareStart];
    $('collapsed-summary').textContent = group
      ? t('summary.compare', {
          group: t(group.label),
          share: percent(populationShare(populationRecord(p.code), group.id)),
          city: percent(populationShare(state.data.city, group.id)),
        })
      : t('选择人口群体');
  }
  mobileUI?.refresh();
}

/** The compared group's city-wide baseline sits beside the group switcher. */
function renderComparisonHeadings() {
  const group = state.groupById.get(state.comparisonContexts[0]?.groupId);
  $('comparison-city').textContent = group
    ? t('city.value', { value: percent(populationShare(state.data.city, group.id)) })
    : '';
  if (group) $('comparison-map')?.setAttribute('aria-label', t('compare.mapLabel', { group: t(group.label) }));
  localize($('comparison-select'));
  renderMobileSummary();
}

function destroyComparisonMap() {
  for (const context of state.comparisonContexts) {
    context.highlights.destroy();
    context.tooltip.destroy();
    context.map.remove();
    state.contexts = state.contexts.filter(c => c !== context);
  }
  state.comparisonContexts = [];
  $('comparison-maps').replaceChildren();
}

/**
 * One comparison map is reused for every group: switching groups only changes
 * its groupId and restyles the existing paths instead of rebuilding Leaflet.
 */
function rebuildComparison() {
  cancelAnimationFrame(syncFrame);
  syncFrame = null;
  closeTooltips();
  const groups = selectedGroups();
  state.compareStart = Math.max(0, Math.min(state.compareStart, groups.length - 1));
  const group = groups[state.compareStart];
  $('comparison-empty').hidden = Boolean(group);
  $('population-legend').hidden = !group;
  $('comparison-select').innerHTML = groups
    .map(
      (g, index) =>
        `<option value="${index}" ${index === state.compareStart ? 'selected' : ''}>${esc(g.label)}</option>`,
    )
    .join('');
  $('comparison-select').disabled = !groups.length;
  $('comparison-page').textContent = groups.length ? `${state.compareStart + 1} / ${groups.length}` : '0 / 0';
  const pressed = [$('previous-groups'), $('next-groups')].find(button => button === document.activeElement);
  $('previous-groups').disabled = state.compareStart === 0;
  $('next-groups').disabled = state.compareStart + 1 >= groups.length;
  if (pressed?.disabled) {
    // Reaching either end disables the arrow just used: focus moves to the other one.
    const other = pressed === $('next-groups') ? $('previous-groups') : $('next-groups');
    (other.disabled ? $('comparison-select') : other).focus({ preventScroll: true });
  }
  localize($('comparison-select'));
  if (!group) {
    destroyComparisonMap();
    renderMobileSummary();
    return;
  }
  let context = state.comparisonContexts[0];
  const created = !context;
  if (created) {
    $('comparison-maps').innerHTML =
      '<section class="comparison-card"><div id="comparison-map" class="comparison-map" role="region"></div></section>';
    syncing = true;
    context = createMap('comparison-map', group.id);
    state.comparisonContexts = [context];
    if (state.view) context.map.setView(state.view.center, state.view.zoom, { animate: false });
    syncing = false;
  } else if (context.groupId !== group.id) {
    context.groupId = group.id;
    for (const layer of context.layers.values()) layer.setStyle(styleFor(context, layer.feature));
  }
  renderComparisonHeadings();
  writeUrlState();
  // The map may have been hidden (composition view) or just created: settle its
  // size, then give it the shared camera. A reused map still holds the position it
  // had when it was last shown; reading that back would undo any pan or zoom made
  // in the composition view since.
  requestAnimationFrame(() => {
    syncing = true;
    context.map.invalidateSize({ pan: false });
    if (state.view) context.map.setView(state.view.center, state.view.zoom, { animate: false });
    syncing = false;
    if (state.wholeCity || !state.view) fitCity();
    else renderOverlays([context]);
  });
}

function selectView(mode) {
  if (state.mode === mode) return;
  cancelAnimationFrame(syncFrame);
  syncFrame = null;
  const current = activeContexts()[0];
  if (current?.map._loaded) syncMaps(current);
  closeTooltips();
  const previousTab = $(`${state.mode}-tab`);
  state.mode = mode;
  renderDetail();
  renderMobileSummary();
  for (const candidate of ['composition', 'distribution']) {
    const active = candidate === mode;
    $(`${candidate}-tab`).classList.toggle('active', active);
    $(`${candidate}-tab`).setAttribute('aria-selected', String(active));
    $(`${candidate}-tab`).tabIndex = active ? 0 : -1;
    $(`${candidate}-view`).hidden = !active;
  }
  // The highlight travels to the chosen tab instead of going out in one place and on in another.
  if (live) glideHighlight(previousTab.parentElement, previousTab, $(`${mode}-tab`));
  $('income-control').hidden = mode !== 'composition';
  $('layers-button').hidden = mode !== 'composition';
  $('transit-legend').hidden = mode !== 'composition' || !state.transit;
  toggleLayers(false);
  $('mode-description').textContent = t(mode === 'composition' ? '一个社区，一张构成图' : '同一色阶，查看聚居分布');
  document.querySelector('.map-workspace').classList.toggle('comparing', mode === 'distribution');
  mobileUI?.refresh();
  writeUrlState();
  if (mode === 'distribution') rebuildComparison();
  else
    requestAnimationFrame(() => {
      syncing = true;
      state.composition.map.invalidateSize({ pan: false });
      if (state.view) state.composition.map.setView(state.view.center, state.view.zoom, { animate: false });
      syncing = false;
      if (state.wholeCity) fitCity();
      else renderOverlays();
    });
}

function closeSearch() {
  $('search-results').hidden = true;
  $('search').setAttribute('aria-expanded', 'false');
  $('search').removeAttribute('aria-activedescendant');
  state.activeSearch = -1;
  state.searchMatches = [];
}
function renderSearch() {
  const query = $('search').value.trim();
  state.searchMatches = searchFeatures(state.features, query);
  state.activeSearch = -1;
  // The list is rebuilt, so no option is active any more.
  $('search').removeAttribute('aria-activedescendant');
  if (!query) return closeSearch();
  $('search-results').hidden = false;
  $('search').setAttribute('aria-expanded', 'true');
  $('search-results').innerHTML = state.searchMatches.length
    ? state.searchMatches
        .map((feature, i) => {
          const p = feature.properties;
          const range = matchRange(p.name, query);
          const name = range
            ? `${esc(p.name.slice(0, range[0]))}<mark>${esc(p.name.slice(range[0], range[1]))}</mark>${esc(p.name.slice(range[1]))}`
            : esc(p.name);
          // When an alias or the community code matched instead, that is what gets shown.
          const other = range ? '' : (p.aliases || []).find(alias => matchRange(alias, query)) || p.code;
          const matched = other ? `<mark>${esc(other)}</mark> · ` : '';
          return `<button class="search-result" id="search-option-${i}" role="option" tabindex="-1" aria-selected="false" data-code="${esc(p.code)}"><span><strong>${name}</strong><small>${matched}${esc(
            [p.sectorLabel, p.typeLabel]
              .filter(Boolean)
              .map(tag => t(tag))
              .join(' · '),
          )}</small></span><span>${money(p.income)}</span></button>`;
        })
        .join('')
    : '<p class="no-results">没有找到社区，可输入英文名或社区代码。</p>';
  localize($('search-results'));
}
function chooseSearchResult(code) {
  // A phone puts its keyboard away; on desktop focus stays in the box, ready for the next search.
  if (mobile()) $('search').blur();
  selectCommunity(code);
  $('search').value = '';
  closeSearch();
  toggleGroups(false);
}

function setReady(ready) {
  document
    .querySelectorAll(
      '.view-tabs button,#groups-button,#group-search,#default-groups,#all-groups,#clear-groups,#income-toggle,#layers-button,#roads-toggle,#labels-toggle,#transit-toggle,#landmarks-toggle,#search,#fit-city,#zoom-in,#zoom-out,#focus-community',
    )
    .forEach(control => {
      control.disabled = !ready;
    });
}

function initializeControls() {
  setReady(false);
  window.addEventListener('atlas-languagechange', () => {
    closeTooltips();
    applyStaticTranslations();
    refreshThemeControl();
    mobileUI?.refresh();
    if (state.loadError) renderLoadError();
    if (state.data) {
      renderMetadata();
      renderGroupList();
      renderDonutKey();
      renderDetail();
      renderComparisonHeadings();
      communitySheet?.refresh();
      $('mode-description').textContent = t(
        state.mode === 'composition' ? '一个社区，一张构成图' : '同一色阶，查看聚居分布',
      );
      renderOverlays(state.contexts);
      renderLayerWarning();
      if ($('search').value) renderSearch();
    }
  });
  window.addEventListener('atlas-themechange', () => {
    closeTooltips();
    refreshStyles();
    state.contexts.forEach(context => context.refreshBasemap?.());
    // Roads, water, transit and landmarks restyle in the overlay pass; without it
    // they kept the previous theme's colours until the map was next moved.
    renderOverlays(state.contexts);
  });
  for (const mode of ['composition', 'distribution'])
    $(`${mode}-tab`).addEventListener('click', () => selectView(mode));
  document.querySelector('.view-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const mode =
      event.key === 'Home'
        ? 'composition'
        : event.key === 'End'
          ? 'distribution'
          : state.mode === 'composition'
            ? 'distribution'
            : 'composition';
    selectView(mode);
    $(`${mode}-tab`).focus();
  });
  $('layers-button').addEventListener('click', () => toggleLayers($('layers-panel').hidden));
  $('close-layers').addEventListener('click', () => {
    toggleLayers(false);
    (mobile() ? $('mobile-more') : $('layers-button')).focus();
  });
  for (const layer of LAYER_TOGGLES)
    $(`${layer}-toggle`).addEventListener('change', event => {
      state[layer] = event.target.checked;
      ensureVisibleLayers();
      updateLayerVisibility();
      renderLayerWarning();
      writeUrlState();
    });
  $('groups-button').addEventListener('click', () => toggleGroups($('groups-panel').hidden));
  $('close-groups').addEventListener('click', () => {
    toggleGroups(false);
    (mobile() ? $('mobile-more') : $('groups-button')).focus({ preventScroll: true });
  });
  $('empty-choose-groups').addEventListener('click', () => {
    toggleGroups(true);
  });
  $('group-search').addEventListener('input', renderGroupList);
  $('group-list').addEventListener('change', event => {
    const id = event.target.dataset.group;
    if (!id) return;
    updateGroupSelection(
      event.target.checked ? [...state.selectedGroups, id] : state.selectedGroups.filter(value => value !== id),
      false,
    );
  });
  $('default-groups').addEventListener('click', () => updateGroupSelection(state.data.defaultGroupIds));
  $('all-groups').addEventListener('click', () => updateGroupSelection(state.groups.map(g => g.id)));
  $('clear-groups').addEventListener('click', () => updateGroupSelection([]));
  $('income-toggle').addEventListener('change', event => {
    state.income = event.target.checked;
    $('income-legend').hidden = !state.income;
    refreshStyles();
    mobileUI?.refresh();
    writeUrlState();
  });
  $('previous-groups').addEventListener('click', () => {
    state.compareStart -= 1;
    rebuildComparison();
  });
  $('next-groups').addEventListener('click', () => {
    state.compareStart += 1;
    rebuildComparison();
  });
  $('comparison-select').addEventListener('change', event => {
    state.compareStart = Number(event.target.value);
    rebuildComparison();
  });
  $('fit-city').addEventListener('click', () => fitCity(true));
  $('zoom-in').addEventListener('click', () => activeContexts()[0]?.map.zoomIn(0.5));
  $('zoom-out').addEventListener('click', () => activeContexts()[0]?.map.zoomOut(0.5));
  $('focus-community').addEventListener('click', () => fitCommunity(state.selected));
  $('method-button').addEventListener('click', () => {
    toggleGroups(false);
    toggleLayers(false);
    closeTooltips();
    dialog.showModal();
  });
  $('close-method').addEventListener('click', () => {
    dialog.close();
    (mobile() ? $('mobile-more') : $('method-button')).focus({ preventScroll: true });
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    )
      dialog.close();
  });
  $('search').addEventListener('input', renderSearch);
  $('search').addEventListener('focus', () => {
    if ($('search').value) renderSearch();
  });
  $('search-results').addEventListener('click', event => {
    const button = event.target.closest('[data-code]');
    if (button) chooseSearchResult(button.dataset.code);
  });
  // Clicking a result must not take focus out of the box first (which would close the list).
  $('search-results').addEventListener('mousedown', event => event.preventDefault());
  // Tabbing away closes the list, like clicking elsewhere does.
  document.querySelector('.search-wrap').addEventListener('focusout', event => {
    if (!event.currentTarget.contains(event.relatedTarget)) closeSearch();
  });
  $('search').addEventListener('keydown', event => {
    // Enter and the arrows belong to the input method while it is composing (e.g. pinyin).
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      // Only leave the search box; the same press must not also close a panel or the selection.
      event.stopPropagation();
      closeSearch();
      $('search').blur();
    }
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && state.searchMatches.length) {
      event.preventDefault();
      const count = state.searchMatches.length;
      state.activeSearch =
        state.activeSearch < 0
          ? event.key === 'ArrowDown'
            ? 0
            : count - 1
          : (state.activeSearch + (event.key === 'ArrowDown' ? 1 : -1) + count) % count;
      document.querySelectorAll('.search-result').forEach((button, i) => {
        button.classList.toggle('active', i === state.activeSearch);
        button.setAttribute('aria-selected', String(i === state.activeSearch));
      });
      const option = $(`search-option-${state.activeSearch}`);
      $('search').setAttribute('aria-activedescendant', option.id);
      option.scrollIntoView({ block: 'nearest' });
    }
    if (event.key === 'Enter' && state.searchMatches.length) {
      event.preventDefault();
      chooseSearchResult(state.searchMatches[Math.max(0, state.activeSearch)].properties.code);
    }
  });
  document.addEventListener('click', event => {
    if (!event.target.closest('.search-wrap')) closeSearch();
    if (!event.target.closest('#layers-panel') && !event.target.closest('#layers-button')) toggleLayers(false);
    if (
      !event.target.closest('#groups-panel') &&
      !event.target.closest('#groups-button') &&
      !event.target.closest('#empty-choose-groups')
    )
      toggleGroups(false);
  });
  // The desktop legend card is a non-modal <dialog open>; only a modal dialog owns the keyboard.
  const modalOpen = () => Boolean(document.querySelector('dialog:modal'));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modalOpen()) {
      // One layer per press: a station popup, then an open panel, then the selection.
      const hadPopup = state.contexts.some(context => context.popupOpen);
      closeTooltips();
      if (hadPopup) return;
      if (!$('layers-panel').hidden) {
        toggleLayers(false);
        (mobile() ? $('mobile-more') : $('layers-button')).focus();
      } else if (!$('groups-panel').hidden) {
        toggleGroups(false);
        (mobile() ? $('mobile-more') : $('groups-button')).focus({ preventScroll: true });
      } else if (!mobile()) clearSelection();
    }
    if (
      event.key === '/' &&
      !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) &&
      !modalOpen()
    ) {
      event.preventDefault();
      $('search').focus();
    }
  });
  window.addEventListener('hashchange', () => {
    if (!state.data) return;
    const link = readUrlState();
    // A bare #CODE (the original link format) only jumps to that community and
    // keeps the current view; a link carrying view parameters restores all of it.
    if (location.hash.includes('?')) return applyUrlState(link);
    // Going to a community's link always shows it, even when it is already
    // selected (its details may be hidden). The address is then rewritten in
    // full, so it still carries the view, groups and layers that are on screen.
    if (link.code) selectCommunity(link.code);
    else clearSelection();
    writeUrlState();
  });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const changed = lastMobile !== mobile();
      lastMobile = mobile();
      // Keyboard and browser chrome resize the viewport. Preserve the user's camera.
      mobileUI?.refresh();
      resizeMapsKeepingView();
      // An untouched whole-city view is the exception: it is fitted again to the
      // new window. On a phone only a layout change does that, so the map stays
      // put while the on-screen keyboard comes and goes.
      if (state.wholeCity && (changed || !mobile())) fitCity();
    }, 150);
  });
}

async function init() {
  // English visitors were already shown English loading text by the page's inline
  // script; give the translator back the Chinese source it works from.
  for (const node of document.querySelectorAll('[data-zh]')) {
    node.textContent = node.dataset.zh;
    delete node.dataset.zh;
  }
  applyStaticTranslations();
  initTheme();
  communitySheet = initCommunitySheet({ onChange: () => mobileUI?.refresh(), onClose: clearSelection });
  initializeControls();
  initLanguagePreference();
  mobileUI = initMobileUI({
    onLayoutChange: () => {
      const nextTextSize = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const changedText = nextTextSize !== observedTextSize;
      observedTextSize = nextTextSize;
      if (changedText && state.wholeCity && activeContexts().length) fitCity();
      renderOverlays();
    },
  });
  desktopUI = initDesktopUI({ onLayoutChange: () => renderOverlays(), onClose: clearSelection });
  firstHint = createFirstHint($('first-hint'));
  try {
    const data = await loadCoreData();
    state.metadata = data.metadata;
    state.features = data.features;
    state.data = data.populationData;
    state.byCode = new Map(data.features.map(f => [f.properties.code, f]));
    state.counts = summarize(data.features);
    state.groups = data.populationData.groups;
    state.groupById = new Map(state.groups.map(g => [g.id, g]));
    state.colors = Object.fromEntries(state.groups.map(g => [g.id, POPULATION_GROUP_COLORS[g.id] || '#4c7870']));
    state.selectedGroups = [];
    const link = readUrlState();
    state.selected = link.code || (state.byCode.has('PAN') ? 'PAN' : data.features[0].properties.code);
    renderMetadata();
    renderGroupList();
    renderDonutKey();
    renderDetail();
    $('group-count').textContent = state.selectedGroups.length;
    state.composition = createMap('composition-map');
    $('loading-overlay').hidden = true;
    mobileUI.refresh();
    fitCity();
    selectCommunity(state.selected, false, false);
    applyUrlState(link);
    setReady(true);
    live = true;
    watchLeaving([...document.querySelectorAll('dialog'), $('groups-panel'), $('layers-panel'), $('search-results')]);
    // A link that already chooses something needs no introduction.
    if (!link.code && !link.groups.length && !link.income && link.view === 'composition') firstHint.show();
    ensureVisibleLayers();
  } catch (error) {
    state.loadError = error;
    renderLoadError();
  }
}

/** The map could not start: say why, in the current language, and offer a reload. */
function renderLoadError() {
  const error = state.loadError;
  const message = error.i18n ? t(error.i18n.key, error.i18n.params) : error.message;
  $('loading-overlay').hidden = false;
  $('loading-overlay').innerHTML =
    `<strong>地图暂时无法载入</strong><span>${esc(message)}</span><button class="map-button" id="retry">重新载入</button>`;
  $('retry').addEventListener('click', () => location.reload());
  $('coverage-text').textContent = '数据载入失败';
  localize($('loading-overlay'), $('coverage-text'));
}

init();
