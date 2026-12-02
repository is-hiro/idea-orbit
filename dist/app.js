import { icon as symbol, isNodeIcon, nodeIcons, seed } from './content.js';
import { createMotion, freePosition } from './motion.js';
import { placeProjectSpheres } from './group-layout.js';
import { parseMarkdownFiles, exportMarkdown, obsidianUrl } from './obsidian.js';
import { language, setLanguage, t } from './i18n.js';

const $ = (selector, root = document) => root.querySelector(selector);
const canvas = $('#canvas');
const world = $('#map-world');
const bubbleLayer = $('#bubble-layer');
const edges = $('#edges');
const inspector = $('#inspector');
const inspectorContent = $('#inspector-content');
const contextMenu = $('#context-menu');
let menuTrigger = null;
const selectionBox = $('#selection-box');
const motion = createMotion({ layer: bubbleLayer, edges, layoutGroups: paintGroupSpheres, onFrame: updateGroupGlow });
const modal = $('#modal');
const storageKey = 'ideasfera.workspace.v1';
const mobile = matchMedia('(max-width: 760px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const palette = ['#9b8cff', '#ba85fa', '#f282b1', '#f1b878', '#83dca5', '#73d9db', '#80aaff'];
const paletteNames = ['lavender', 'lilac', 'pink', 'amber', 'green', 'turquoise', 'blue'];
const types = {
  idea: { color: palette[0], icon: 'bulb' },
  plan: { color: palette[0], icon: 'target' },
  task: { color: palette[3], icon: 'list' },
  done: { color: palette[4], icon: 'check' },
  note: { color: palette[5], icon: 'file' },
};

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved?.nodes) && Array.isArray(saved.edges)) return saved;
  } catch {
    // Older or unavailable local storage does not prevent opening the planner.
  }
  return { ...structuredClone(seed), vault: '' };
}

const state = load();
let scopeId = null;
let selectedId = state.nodes.find(node => node.id === 'assistant')?.id ??
  state.nodes.find(node => !node.parentId)?.id ?? null;
let groupIds = [];
let groupReturn = null;
let selectedMany = new Set();
let selectedEdge = null;
let dragFrames = new Map();
let groupLayoutCache;
let displayedGroupLayout;
let groupFrameTime;
const groupSpheres = new Map();
let spaceHeld = false;
let camera = { x: 0, y: 0, scale: 1 };
let tool = 'pointer';
let inspectorOpen = !mobile.matches;
let sidebarOpen = false;
let gesture;
let ignoreClickUntil = 0;
let toastTimeout;
let notice;
let languageAnimation;
let modalKind = '';
let modalOrigin = null;
let storageFailed = false;

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

const color = value => /^#[0-9a-f]{6}$/i.test(value ?? '') ? value : palette[0];
const get = id => state.nodes.find(node => node.id === id);
const roots = () => state.nodes.filter(node => !node.parentId);
const uid = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const slug = value => String(value ?? '').trim().replace(/\\/g, '/').replace(/\.markdown$|\.md$/i, '').toLocaleLowerCase('ru');

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    if (!storageFailed) notify('storageError');
    storageFailed = true;
  }
}

function paintNotice() {
  $('#toast').innerHTML = glyph('check', 17) + '<span>' + esc(t(notice.key, notice.values)) + '</span>';
}

function notify(key, values) {
  const toast = $('#toast');
  notice = { key, values };
  paintNotice();
  toast.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { toast.hidden = true; }, 3400);
}

const additionalIcons = {
  obsidian: '<path d="M12 2 6 6l-3 9 5 6 10 1 4-8-4-7-6-5Z" fill="currentColor" fill-opacity=".26"/><path d="m12 2 1 7 5-2m-5 2-5 12m5-12 9 5M6 6l7 3 5 13"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  arrowLeft: '<path d="m12 6-6 6 6 6m-6-6h13"/>',
  edit: '<path d="m16 4 4 4M4 20l4-.8L20 7a2.8 2.8 0 0 0-4-4L4.8 15.8 4 20Z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  marquee: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/>',
  minus: '<path d="M5 12h14"/>',
};

function glyph(name, size = 20) {
  if (!additionalIcons[name]) return symbol(name, size);
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + additionalIcons[name] + '</svg>';
}

for (const element of document.querySelectorAll('[data-icon]')) {
  element.innerHTML = glyph(element.dataset.icon, 19);
}

function act(name, contents, className = '', label = '', id = '') {
  return '<button type="button" class="' + className + '" data-action="' + name + '"' +
    (id ? ' data-id="' + esc(id) + '"' : '') +
    (label ? ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' : '') + '>' + contents + '</button>';
}

function meta(node) {
  return types[node.type] ?? types.note;
}

function nodeIcon(node) {
  return isNodeIcon(node.icon) ? node.icon : meta(node).icon;
}

function hue(hex) {
  const [r, g, b] = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 240;
  const h = max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d;
  return Math.round((h * 60 + 360) % 360);
}

function colorStyle(node) {
  const hex = color(node.color);
  return '--color:' + hex + ';--hue:' + hue(hex);
}

function connected(id) {
  return state.edges.flatMap(edge => edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : []);
}

function projectOf(node) {
  const seen = new Set();
  while (node?.parentId) {
    if (seen.has(node.id)) return null;
    seen.add(node.id);
    node = get(node.parentId);
  }
  return node?.id ?? null;
}

function canLink(left, right) {
  if (!left || !right || left.id === right.id) return false;
  if (!left.parentId || !right.parentId) return !left.parentId && !right.parentId;
  const project = projectOf(left);
  return Boolean(project && project === projectOf(right));
}

function related(node) {
  const visible = new Set(graphNodes().map(item => item.id));
  if (scopeId) visible.add(scopeId);
  for (const id of groupIds) visible.add(id);
  return [...new Set(connected(node.id))].filter(id => visible.has(id)).map(get).filter(Boolean);
}

function graphNodes() {
  if (groupIds.length) return state.nodes.filter(node => node.parentId && groupIds.includes(projectOf(node)));
  if (!scopeId) return roots();
  return state.nodes.filter(node => node.parentId && projectOf(node) === scopeId);
}

function ringPosition(index, total, radiusX = 29, radiusY = 26) {
  const angle = -Math.PI * 0.69 + index * 2 * Math.PI / Math.max(total, 1);
  return { x: 50 + radiusX * Math.cos(angle), y: 53 + radiusY * Math.sin(angle) };
}

function hasPosition(point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

function groupedPosition(node) {
  return hasPosition(node.groupPosition) ? node.groupPosition : node;
}

function groupLayout(width, height, nodes) {
  if (!groupIds.length) return new Map();
  const columns = width < 500 ? 1 : Math.ceil(Math.sqrt(groupIds.length));
  const rows = Math.ceil(groupIds.length / columns);
  const gap = 86;
  const baseW = clamp(width * .29, 180, 260);
  const baseH = clamp(height * .29, 150, 210);
  const membersByProject = new Map(groupIds.map(id => [id, []]));
  for (const node of nodes) {
    const position = groupedPosition(node);
    const x = Number.isFinite(position.x) ? position.x : 50;
    const y = Number.isFinite(position.y) ? position.y : 50;
    membersByProject.get(projectOf(node))?.push({ x: x * baseW / 100, y: y * baseH / 100 });
  }
  const sizes = groupIds.map(id => {
    const points = membersByProject.get(id);
    if (!points.length) return { radius: 90, frame: { x: baseW / 2, y: baseH / 2 }, label: 90 };
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const radius = Math.max(100, ...points.map(point => Math.hypot(point.x - cx, point.y - cy) + 70));
    return { radius, frame: { x: cx, y: cy }, label: radius + Math.min(...ys) - cy - 64 };
  });
  const colWidths = Array(columns).fill(0);
  const rowHeights = Array(rows).fill(0);
  sizes.forEach(({ radius }, i) => {
    colWidths[i % columns] = Math.max(colWidths[i % columns], radius * 2);
    rowHeights[Math.floor(i / columns)] = Math.max(rowHeights[Math.floor(i / columns)], radius * 2);
  });
  const starts = sizes => sizes.reduce((offsets, size, i) => {
    offsets.push(offsets[i] + size + gap);
    return offsets;
  }, [0]);
  const xs = starts(colWidths);
  const ys = starts(rowHeights);
  const inset = Math.max(28, (width - xs[columns] + gap) / 2);
  const top = Math.max(115, (height - ys[rows] + gap) / 2);
  return new Map(groupIds.map((id, i) => {
    const { radius, frame, label } = sizes[i];
    const column = i % columns;
    const row = Math.floor(i / columns);
    const cx = inset + xs[column] + colWidths[column] / 2;
    const cy = top + ys[row] + rowHeights[row] / 2;
    return [id, {
      x: cx - radius, y: cy - radius, w: radius * 2, h: radius * 2, cx, cy, radius, label,
      frame: { x: cx - frame.x, y: cy - frame.y, w: baseW, h: baseH },
    }];
  }));
}

function graphGeometry(nodes, width, height) {
  if (groupLayoutCache?.ids !== groupIds || groupLayoutCache.width !== width || groupLayoutCache.height !== height) {
    groupLayoutCache = { ids: groupIds, width, height, boxes: groupLayout(width, height, nodes) };
  }
  const groups = groupLayoutCache.boxes;
  const positions = new Map();
  const frames = new Map();
  const normal = { x: 12, y: 78, w: Math.max(1, width - 24), h: Math.max(110, height - 122) };
  const scale = clamp(width / 910, .67, 1.06);
  for (const [id, box] of groups) {
    positions.set(id, { x: box.cx, y: box.y + box.label, radius: 0, project: id });
  }
  for (const [index, node] of nodes.entries()) {
    const owner = projectOf(node);
    const box = groups.get(owner);
    const project = box ? owner : undefined;
    const frame = box?.frame ?? normal;
    const position = box ? groupedPosition(node) : node;
    const fallback = box ? { x: 50, y: 50 } : ringPosition(index, nodes.length);
    const point = { x: Number.isFinite(position.x) ? position.x : fallback.x, y: Number.isFinite(position.y) ? position.y : fallback.y };
    const radius = Math.round(box ? clamp(width * .044, 30, 42) : (node.id === 'assistant' && !node.parentId ? 73 : 52) * scale);
    positions.set(node.id, { x: frame.x + frame.w * point.x / 100, y: frame.y + frame.h * point.y / 100, radius, project });
    frames.set(node.id, { frame, radius, project });
  }
  return { groups, positions, frames };
}

function linkLabel(from, to) {
  return t('linkLabel', { from: get(from)?.title, to: get(to)?.title });
}

function connectionsFor(positions) {
  return state.edges.filter(edge => positions.has(edge.from) && positions.has(edge.to)).map(edge => ({
    ...edge,
    key: JSON.stringify([edge.from, edge.to]),
    label: linkLabel(edge.from, edge.to),
    interproject: groupIds.length > 0 && projectOf(get(edge.from)) !== projectOf(get(edge.to)),
  }));
}

function drawMap() {
  motion.finishThrow();
  closeContextMenu();
  const width = Math.max(canvas.clientWidth, 1);
  const height = Math.max(canvas.clientHeight, 1);
  const scope = get(scopeId);
  const nodes = graphNodes();
  const { groups, positions, frames } = graphGeometry(nodes, width, height);
  dragFrames = frames;
  const selectedIds = selectedMany;
  const connections = connectionsFor(positions);
  if (selectedId || selectedIds.size || !connections.some(edge => edge.key === selectedEdge)) selectedEdge = null;
  if (displayedGroupLayout !== groups) {
    groupSpheres.clear();
    displayedGroupLayout = groups;
    groupFrameTime = undefined;
    for (const [id, base] of groups) {
      groupSpheres.set(id, { id, base, radius: base.radius, point: { x: base.cx, y: base.cy }, offset: { x: 0, y: 0 } });
    }
  }
  const groupLayer = $('#group-layer');
  groupLayer.innerHTML = [...groups.keys()].map(id => {
    const project = get(id);
    return '<div class="project-sphere' + (selectedIds.has(id) ? ' is-in-selection' : '') +
      '" data-project="' + esc(id) + '" style="left:0;top:0;' + colorStyle(project) + '">' +
      '<span class="group-label">' + esc(project.title) + '</span></div>';
  }).join('');
  for (const element of groupLayer.children) {
    const sphere = groupSpheres.get(element.dataset.project);
    sphere.element = element;
    sphere.labelElement = $('.group-label', element);
    sphere.angle = null;
    sphere.intensity = null;
  }
  bubbleLayer.innerHTML = nodes.map(node => {
    const active = node.id === selectedId;
    const size = positions.get(node.id).radius * 2;
    const style = '--size:' + size + 'px;' + colorStyle(node) + ';--drift-delay:-' + (state.nodes.indexOf(node) % 7) + 's';
    return '<div class="node' + (active ? ' is-selected' : '') + (selectedIds.has(node.id) ? ' is-in-selection' : '') +
      '" data-id="' + esc(node.id) + '" style="' + style + '"><button class="bubble" data-action="node" data-id="' +
      esc(node.id) + '" aria-label="' + esc(node.title) + '" aria-pressed="' + (active || selectedIds.has(node.id)) +
      '"><span class="bubble-surface"></span>' +
      '<span class="bubble-icon">' + glyph(nodeIcon(node), size >= 115 ? 32 : 24) +
      '</span><span class="bubble-label">' + esc(node.title) + '</span></button></div>';
  }).join('');
  const addKind = scope ? t('newIdea') : t('newProject');
  $('#map-empty').hidden = nodes.length > 0 || groups.size > 0;
  if (!$('#map-empty').hidden) {
    $('#map-empty').innerHTML = '<p>' + (scope ? t('noIdeas') : t('noProjects')) + '</p>' +
      act('new', glyph('plus', 17) + '<span>' + addKind + '</span>', 'primary-button');
  }
  $('#canvas-title').textContent = groups.size ? t('openProjects') : scope?.title ?? t('projectMap');
  $('#canvas-description').textContent = groups.size || scope ? '' : t('mapHint');
  updateCanvasActions();
  motion.set({ nodes, positions, connections, selectedId, selectedEdge, width, height });
  setCamera();
}

function paintGroupSpheres(members, activeProject, now, reduced) {
  if (!groupSpheres.size) return groupSpheres;
  const elapsed = Math.min(34, Math.max(0, now - (groupFrameTime ?? now - 16)));
  groupFrameTime = now;
  placeProjectSpheres(groupSpheres, members, activeProject, elapsed, reduced);
  for (const { point, radius, element, label, labelElement } of groupSpheres.values()) {
    const diameter = (radius * 2).toFixed(2) + 'px';
    element.style.width = diameter;
    element.style.height = diameter;
    element.style.transform = 'translate3d(' + (point.x - radius).toFixed(2) + 'px,' + (point.y - radius).toFixed(2) + 'px,0)';
    labelElement.style.top = (label.y - point.y + radius).toFixed(2) + 'px';
  }
  return groupSpheres;
}

function updateGroupGlow(id) {
  if (!groupSpheres.size) return;
  const point = id ? motion.point(id) : null;
  const owner = point ? projectOf(get(id)) : null;
  const radius = dragFrames.get(id)?.radius ?? 0;
  for (const sphere of groupSpheres.values()) {
    let light = 0;
    if (owner && owner !== sphere.id) {
      const dx = point.x - sphere.point.x;
      const dy = point.y - sphere.point.y;
      const clearance = Math.abs(Math.hypot(dx, dy) - sphere.radius) - radius;
      light = clamp(1 - clearance / 74, 0, 1);
      if (light) {
        const angle = Math.round(Math.atan2(dx, -dy) * 180 / Math.PI) + 'deg';
        if (sphere.angle !== angle) sphere.element.style.setProperty('--sphere-angle', angle);
        sphere.angle = angle;
      }
    }
    const intensity = light.toFixed(2);
    if (sphere.intensity !== intensity) sphere.element.style.setProperty('--sphere-glow', intensity);
    sphere.intensity = intensity;
  }
}

function updateCanvasActions() {
  const text = scopeId || groupIds.length ? t('newIdea') : t('newProject');
  $('#new-label').textContent = text;
  $('#new-label').closest('button').setAttribute('aria-label', text);
  const add = $('#canvas-add');
  add.setAttribute('aria-label', text);
  add.title = text;
  const remove = $('#canvas-delete');
  const nodes = selectedNodes();
  const label = t(selectedEdge ? 'deleteLink' :
    nodes.length === 1 ? (nodes[0].parentId ? 'deleteIdea' : 'deleteProject') : 'deleteSelection');
  remove.disabled = !nodes.length && !selectedEdge;
  remove.setAttribute('aria-label', label);
  remove.title = label + ' (Delete)';
}

function setCamera() {
  world.style.transform = 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')';
  $('#zoom-value').textContent = Math.round(camera.scale * 100) + '%';
}

function zoom(multiplier, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  const previous = camera.scale;
  const next = clamp(previous * multiplier, Math.min(.08, previous), 2.8);
  camera.x = x - (x - camera.x) * next / previous;
  camera.y = y - (y - camera.y) * next / previous;
  camera.scale = next;
  setCamera();
}

function resetCamera() {
  camera = { x: 0, y: 0, scale: 1 };
  setCamera();
}

function fitCamera() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const { positions } = graphGeometry(graphNodes(), width, height);
  if (!positions.size) return resetCamera();
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const [id, anchor] of positions) {
    const point = motion.point(id) ?? anchor;
    const margin = anchor.radius + 22;
    left = Math.min(left, point.x - margin);
    right = Math.max(right, point.x + margin);
    top = Math.min(top, point.y - margin);
    bottom = Math.max(bottom, point.y + margin + 24);
  }
  for (const { point, radius } of groupSpheres.values()) {
    left = Math.min(left, point.x - radius);
    top = Math.min(top, point.y - radius);
    right = Math.max(right, point.x + radius);
    bottom = Math.max(bottom, point.y + radius);
  }
  if (left >= 0 && top >= 0 && right <= width && bottom <= height) return resetCamera();
  const scale = Math.min(1, Math.max(1, width - 48) / (right - left), Math.max(1, height - 160) / (bottom - top));
  camera = { scale, x: (width - (left + right) * scale) / 2, y: (height - (top + bottom) * scale) / 2 + 20 };
  setCamera();
}

function syncPanels() {
  inspector.classList.toggle('is-open', inspectorOpen && mobile.matches);
  inspector.classList.toggle('is-collapsed', !inspectorOpen && !mobile.matches);
  $('.workspace-body').classList.toggle('inspector-hidden', !inspectorOpen && !mobile.matches);
  $('#sidebar').classList.toggle('is-open', sidebarOpen);
  $('.top-inspector-toggle').setAttribute('aria-expanded', String(inspectorOpen));
}

function paintNav() {
  const scope = get(scopeId);
  $('#project-nav').innerHTML = roots().map(node =>
    act('project-nav', '<span class="project-nav-icon" style="' + colorStyle(node) + '">' + glyph(nodeIcon(node), 16) +
      '</span><span>' + esc(node.title) + '</span>',
      'nav-item project-nav-item' + (scopeId === node.id || groupIds.includes(node.id) ? ' is-active' : ''), '', node.id)).join('');
  $('.side-nav [data-action="map"]').classList.toggle('is-active', !scope && !groupIds.length);
  const returnToProject = Boolean(groupReturn?.scopeId);
  const back = groupIds.length
    ? act('leave-selection', glyph('arrowLeft', 17) + '<span>' + (returnToProject ? t('backToProject') : t('backToMap')) + '</span>',
      'breadcrumb group-back', returnToProject ? t('backToProjectLabel') : t('backToMapLabel'))
    : act('map', glyph('grid', 16) + '<span>' + t('projects') + '</span>', 'breadcrumb');
  $('#breadcrumbs').classList.toggle('has-group-back', Boolean(groupIds.length));
  $('#breadcrumbs').innerHTML = back +
    (scope || groupIds.length ? '<span class="crumb-separator">' + glyph('chevronRight', 13) + '</span><span class="crumb-current">' +
      esc(scope?.title ?? t('openProjects')) + '</span>' : '');
}

async function copyDescription(id) {
  const text = get(id)?.description;
  if (!text?.trim()) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const focused = document.activeElement;
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.value = text;
    field.className = 'clipboard-buffer';
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    } finally {
      field.remove();
      focused?.focus({ preventScroll: true });
    }
    if (!copied) {
      notify('copyError');
      return;
    }
  }
  notify('copied');
}

function describe(node) {
  const note = node.description || t('descriptionEmpty');
  const chunks = [];
  let previous = 0;
  for (const match of note.matchAll(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]+))?\]\]/g)) {
    const target = resolveTarget(match[1], new Map());
    if (!canLink(node, target)) continue;
    chunks.push(esc(note.slice(previous, match.index)));
    chunks.push(act('related-pick', esc(match[2] || match[1]), 'wiki-link', '', target.id));
    previous = match.index + match[0].length;
  }
  chunks.push(esc(note.slice(previous)));
  return chunks.join('').replace(/\n/g, '<br>');
}

function detailLabel(node) {
  return node.parentId ? t('idea') : t('project');
}

function relatedRow(node) {
  return act('related-pick', '<span class="related-icon" style="' + colorStyle(node) + '">' +
    glyph(nodeIcon(node), 16) + '</span><span class="related-text"><strong>' + esc(node.title) +
    '</strong><small>' + detailLabel(node) + '</small></span><span class="related-arrow">' + glyph('chevronRight', 15) + '</span>',
    'related-item', '', node.id);
}

function inspectorCard(id) {
  return [...inspectorContent.children].find(card => card.dataset.id === id);
}

function revealInspectorCard(id) {
  const card = inspectorCard(id);
  if (card?.matches('details')) card.open = true;
  return card;
}

function editInInspector(id, chooseIcon = false) {
  if (!get(id)) return;
  if (!selectedNodes().some(node => node.id === id)) selectNode(id);
  inspectorOpen = true;
  syncPanels();
  const card = revealInspectorCard(id);
  if (!$('.inspector-editor', card)) paintInspectorCard(get(id), card, true);
  const selector = chooseIcon ? '[name="icon"]:checked' : '[name="title"]';
  $(selector, $('.inspector-editor', card)).focus();
}

function finishInspectorEdit(id) {
  const card = inspectorCard(id);
  $('.inspector-editor', card)?.remove();
  paintInspector();
  $('.project-hero, .inspector-card-tools', card)?.scrollIntoView({ block: 'nearest' });
  $('[data-action="edit"]', card)?.focus({ preventScroll: true });
}

function inspectorLinks(node) {
  const links = related(node);
  return '<div class="section-header"><h3>' + t('links') + ' <span class="section-count">' + links.length + '</span></h3>' +
    act('link', glyph('plus', 17), 'icon-button', t('manageLinks'), node.id) + '</div><div class="related-list">' +
    (links.length ? links.map(relatedRow).join('') : '<p class="description">' + t('noLinks') + '</p>') + '</div>';
}

function paintInspectorCard(node, card, editing = false, draft = {}) {
  const multiple = card.matches('details');
  const label = detailLabel(node);
  const tags = nodeTags(node);
  const edit = editing ? '' : act('edit', glyph('edit', 17), 'icon-button', t('edit'), node.id);
  const titleField = '<label class="field inline-title"><span>' + t('title') + '</span><input name="title" maxlength="160" value="' +
    esc(draft.title ?? node.title) + '" required></label>';
  const mark = glyph(draft.icon ?? nodeIcon(node), 24);
  const icon = editing ? '<span class="project-mark">' + mark + '</span>' :
    act('edit-icon', mark, 'project-mark', t('changeIcon'), node.id);
  const hero = '<div class="project-hero">' + icon +
    '<div class="project-heading">' + (editing ? titleField : '<h2>' + esc(node.title) + '</h2>') +
    '<span class="status-pill">' + label + '</span></div>' + edit + '</div>';
  const heading = multiple
    ? (editing ? titleField : '<div class="inspector-card-tools"><span class="status-pill">' + label + '</span>' + edit + '</div>')
    : hero;
  const copy = '<button type="button" class="icon-button copy-description" data-action="copy-description" data-id="' +
    esc(node.id) + '" aria-label="' + t('copyDescription') + '" title="' + t('copyDescription') + '"' +
    (node.description?.trim() ? '' : ' disabled') + '>' + glyph('copy', 16) + '</button>';
  const description = editing
    ? '<label class="field"><span>' + t('description') + '</span><textarea name="description" rows="4" placeholder="' + t('descriptionHint') + '">' +
      esc(draft.description ?? node.description) + '</textarea></label><label class="field"><span>' + t('tags') + '</span><input name="tags" value="' +
      esc(draft.tags ?? node.tags?.join(', ')) + '"></label>'
    : '<div class="section-header"><h3>' + t('description') + '</h3>' + copy + '</div><p class="description">' + describe(node) + '</p>' +
      (tags.length ? '<div class="tag-row">' + tags.map(tag => act('tag-search', '#' + esc(tag), 'tag', t('searchTag', { tag }), tag)).join('') + '</div>' : '');
  const activeColor = color(draft.color ?? node.color).toLowerCase();
  const swatches = palette.map((hex, i) => '<button type="button" class="swatch' + (activeColor === hex ? ' is-active' : '') +
    '" data-action="color" data-id="' + hex + '" aria-label="' + t('colorSwatch', { name: t(paletteNames[i]) }) +
    '" style="--swatch:' + hex + '" aria-pressed="' + (activeColor === hex) + '"></button>').join('');
  const linksButton = act('link', glyph('link', 17) + '<span>' + t('manageLinks') + '</span>', 'detail-button', '', node.id);
  const openObsidian = state.vault && node.source
    ? act('obsidian-node', glyph('external', 16) + '<span>' + t('openInObsidian') + '</span>', 'detail-button secondary-detail', '', node.id) : '';
  const content = heading + '<section class="inspector-section">' + description + '</section>' +
    (editing ? '<section class="inspector-section">' + iconPicker(draft.icon ?? nodeIcon(node)) + '</section>' : '') +
    '<section class="inspector-section"><div class="section-header"><h3>' + t('color') + '</h3></div><div class="swatches">' + swatches +
    '<label class="custom-swatch" title="' + t('customColor') + '">' + glyph('palette', 17) +
    '<input type="color" class="inspector-color" name="color" aria-label="' + t('customColor') + '" value="' + activeColor + '"></label></div></section>' +
    '<section class="inspector-section inspector-links">' + inspectorLinks(node) + '</section>' +
    '<div class="inspector-footer">' + linksButton + openObsidian + (editing ? '<div class="inspector-edit-actions">' +
      act('delete-ask', glyph('trash', 16), 'icon-button', t(node.parentId ? 'deleteIdea' : 'deleteProject'), node.id) +
      act('cancel-inspector-edit', t('cancel'), 'secondary-button', '', node.id) +
      '<button class="primary-button" type="submit">' + t('save') + '</button></div>' : '') + '</div>';
  card.style.cssText = colorStyle({ color: activeColor });
  const summaryIcon = $('.related-icon', card.querySelector('summary') ?? card);
  if (multiple) summaryIcon.innerHTML = glyph(nodeIcon(node), 16);
  const summaryTitle = $('.inspector-summary-title', card);
  if (summaryTitle) summaryTitle.textContent = node.title;
  $('.inspector-card-body', card).innerHTML = editing ? '<form class="inspector-editor" novalidate>' + content + '</form>' : content;
}

function createInspectorCard(node, multiple) {
  const card = document.createElement(multiple ? 'details' : 'article');
  card.className = 'inspector-card' + (multiple ? '' : ' inspector-card-single');
  card.dataset.id = node.id;
  if (multiple) {
    card.open = node.id === selectedId;
    const project = node.parentId && groupIds.length ? get(projectOf(node)) : null;
    card.innerHTML = '<summary><span class="related-icon">' + glyph(nodeIcon(node), 16) +
      '</span><span class="related-text"><strong class="inspector-summary-title"></strong>' +
      (project ? '<small>' + esc(project.title) + '</small>' : '') + '</span><span class="inspector-chevron">' +
      glyph('chevronRight', 15) + '</span></summary>';
  }
  card.insertAdjacentHTML('beforeend', '<div class="inspector-card-body"></div>');
  return card;
}

function paintInspector(translateEditors = false) {
  syncPanels();
  const nodes = selectedNodes();
  const multiple = nodes.length > 1;
  $('#inspector-label').textContent = multiple ? t('selectionCount', { count: nodes.length }) : t('details');
  inspectorContent.classList.toggle('inspector-accordion', multiple);
  $('#inspector-empty').hidden = nodes.length > 0;
  $('#inspector-empty p').textContent = selectedEdge ? linkLabel(...JSON.parse(selectedEdge)) : t('pickIdeaOrProject');
  const existing = new Map([...inspectorContent.children].map(card => [card.dataset.id, card]));
  const sameSelection = existing.size === nodes.length && nodes.every(node => existing.has(node.id));
  for (const [index, node] of nodes.entries()) {
    let card = existing.get(node.id);
    if (!card || card.matches('details') !== multiple) {
      card?.remove();
      card = createInspectorCard(node, multiple);
    }
    const editor = $('.inspector-editor', card);
    if (!editor) paintInspectorCard(node, card);
    else if (translateEditors) paintInspectorCard(node, card, true, Object.fromEntries(new FormData(editor)));
    else $('.inspector-links', card).innerHTML = inspectorLinks(node);
    if (inspectorContent.children[index] !== card) {
      inspectorContent.insertBefore(card, inspectorContent.children[index] ?? null);
    }
    existing.delete(node.id);
  }
  for (const card of existing.values()) card.remove();
  if (!sameSelection) inspectorContent.scrollTop = 0;
}

function render(translateEditors = false) {
  paintNav();
  paintInspector(translateEditors);
  drawMap();
}

function translateInterface() {
  document.documentElement.lang = language;
  document.title = t('pageTitle');
  $('meta[name="description"]').content = t('pageDescription');
  const staticLabels = { 'data-i18n': null, 'data-i18n-label': 'aria-label', 'data-i18n-title': 'title' };
  for (const [source, attribute] of Object.entries(staticLabels)) {
    for (const element of document.querySelectorAll('[' + source + ']')) {
      const label = t(element.getAttribute(source));
      if (attribute) element.setAttribute(attribute, label);
      else element.textContent = label;
    }
  }
  for (const button of document.querySelectorAll('[data-action="language"]')) {
    button.setAttribute('aria-pressed', String(button.dataset.id === language));
  }
  if (!$('#toast').hidden && notice) paintNotice();
}

function changeLanguage(next) {
  if (!setLanguage(next)) return;
  translateInterface();
  render(true);
  if (!reducedMotion.matches) {
    languageAnimation?.cancel();
    languageAnimation = $('.app-shell').animate([{ opacity: .82 }, { opacity: 1 }],
      { duration: 180, easing: 'ease-out' });
  }
}

function goMap() {
  selectedId = scopeId || projectOf(get(selectedId)) || roots()[0]?.id || null;
  scopeId = null;
  groupIds = [];
  groupReturn = null;
  selectedMany = new Set();
  camera = { x: 0, y: 0, scale: 1 };
  sidebarOpen = false;
  if (mobile.matches) inspectorOpen = false;
  render();
}

function selectNode(id) {
  selectedId = id;
  if (!selectedMany.has(id)) selectedMany.clear();
  inspectorOpen = true;
  render();
  revealInspectorCard(id);
}

function toggleNodeSelection(id) {
  const visible = new Set(graphNodes().map(node => node.id));
  const ids = new Set(selectedNodes().map(node => node.id).filter(value => visible.has(value)));
  if (ids.delete(id)) selectedId = ids.values().next().value ?? null;
  else {
    ids.add(id);
    selectedId = id;
  }
  selectedMany = ids;
  inspectorOpen = true;
  render();
  revealInspectorCard(selectedId);
}

function openNode(id) {
  const node = get(id);
  const nextScope = projectOf(node);
  if (!nextScope) return;
  const enteringProject = scopeId !== nextScope;
  if (enteringProject) camera = { x: 0, y: 0, scale: 1 };
  scopeId = nextScope;
  groupIds = [];
  groupReturn = null;
  sidebarOpen = false;
  selectedId = id;
  selectedMany.clear();
  inspectorOpen = !mobile.matches || Boolean(node.parentId);
  render();
  if (enteringProject) fitCamera();
}

function showGroups(ids, selection = []) {
  const allowed = new Set(roots().map(node => node.id));
  const projects = [...new Set(ids)].filter(id => allowed.has(id));
  if (projects.length < 2) return;
  if (!groupIds.length) groupReturn = { scopeId, selectedId, camera: { ...camera } };
  groupIds = projects;
  if (selection.length) {
    selectedId = selection[0];
    inspectorOpen = true;
  } else if (!projects.includes(projectOf(get(selectedId)))) selectedId = projects[0];
  scopeId = null;
  selectedMany = new Set(selection);
  camera = { x: 0, y: 0, scale: 1 };
  render();
  fitCamera();
}

function leaveGroups() {
  if (!groupIds.length) return;
  const previous = groupReturn;
  scopeId = get(previous?.scopeId)?.id ?? null;
  selectedId = get(previous?.selectedId)?.id ?? scopeId ?? roots()[0]?.id ?? null;
  camera = previous?.camera ?? { x: 0, y: 0, scale: 1 };
  groupIds = [];
  groupReturn = null;
  selectedMany.clear();
  render();
}

function showModal(kind, label, title, body) {
  closeContextMenu(true);
  if (!modal.open) modalOrigin = document.activeElement;
  modalKind = kind;
  modal.innerHTML = '<header class="modal-head"><div><div class="modal-kicker' + (label ? '' : ' is-empty') + '">' + esc(label) +
    '</div><h2 id="modal-title">' + esc(title) + '</h2></div>' +
    act('close-modal', glyph('close', 20), 'icon-button', t('close')) + '</header><div class="modal-body">' + body + '</div>';
  if (!modal.open) modal.showModal();
  $('[autofocus]', modal)?.focus();
}

function closeModal() {
  if (modal.open) modal.close();
}

modal.addEventListener('close', () => {
  modalKind = '';
  if (modalOrigin?.isConnected) modalOrigin.focus();
  modalOrigin = null;
});

function iconPicker(selected) {
  const options = nodeIcons.map(name => {
    const label = esc(t('icon.' + name));
    return '<label class="icon-option" title="' + label + '"><input type="radio" name="icon" value="' + name +
      '" aria-label="' + label + '"' + (name === selected ? ' checked' : '') + '>' + glyph(name, 19) + '</label>';
  });
  return '<fieldset class="icon-field"><legend>' + t('icon') + '</legend><div class="icon-options">' + options.join('') + '</div></fieldset>';
}

function editorFields(parentId) {
  return '<label class="field"><span>' + t('title') + '</span><input name="title" maxlength="160" placeholder="' + t('titleHint') +
    '" required></label><label class="field"><span>' + t('description') + '</span><textarea name="description" rows="4" placeholder="' +
    t('descriptionHint') + '"></textarea></label><label class="field"><span>' + t('tags') + '</span>' +
    '<input name="tags" placeholder="' + t('tagsHint') + '"></label>' +
    iconPicker(parentId ? 'bulb' : 'orbit') +
    '<label class="field editor-color-field"><span>' + t('color') + '</span><input class="editor-color" type="color" name="color" value="' +
    color(parentId ? get(parentId)?.color : types.idea.color) + '"></label>';
}

function projectDestination(project) {
  return '<span class="related-icon" style="' + colorStyle(project) + '">' + glyph(nodeIcon(project), 17) +
    '</span><span class="creation-project-name">' + esc(project.title) + '</span>';
}

function showProjectPicker() {
  const projects = groupIds.map(get).filter(Boolean);
  if (projects.length === 1) return showEditor({ parentId: projects[0].id });
  if (!projects.length) return;
  const choices = projects.map(project => act('choose-project', projectDestination(project) +
    '<span class="related-arrow">' + glyph('chevronRight', 15) + '</span>', 'creation-project-option', '', project.id)).join('');
  showModal('project-picker', '', t('chooseProject'), '<div class="creation-project-picker">' + choices + '</div>');
  $('.creation-project-option', modal).focus();
}

function startCreation(target) {
  if (target) return showEditor(target);
  if (groupIds.length) return showProjectPicker();
  showEditor({ parentId: scopeId });
}

function showEditor({ parentId, position }) {
  const project = get(parentId);
  const destination = project ? '<div class="creation-project-destination"><span>' + t('project') +
    '</span>' + projectDestination(project) + '</div>' : '';
  showModal('editor', '', parentId ? t('newIdea') : t('newProject'),
    '<form id="editor-form" novalidate data-parent="' + esc(parentId) +
    '" data-x="' + esc(position?.x) + '" data-y="' + esc(position?.y) + '">' + destination + editorFields(parentId) +
    '<div class="modal-actions"><span></span>' + act('close-modal', t('cancel'), 'secondary-button') +
    '<button class="primary-button" type="submit">' + t('create') + '</button></div></form>');
  $('#editor-form [name="title"]').focus();
}

function neighborsPosition(parentId) {
  const projectId = projectOf(get(parentId));
  const others = state.nodes.filter(node => projectId ? node.parentId && projectOf(node) === projectId : !node.parentId);
  if (!others.length) return { x: 50, y: 50 };
  const candidates = Array.from({ length: 28 }, (_, i) =>
    ringPosition(i % 14, 14, i < 14 ? 37 : 22, i < 14 ? 33 : 18));
  return candidates.reduce((best, point) => {
    const distance = Math.min(...others.map(node => Math.hypot((node.x ?? 50) - point.x, (node.y ?? 53) - point.y)));
    return distance > best.distance ? { ...point, distance } : best;
  }, { x: 50, y: 50, distance: -1 });
}

function addEdge(from, to, kind = 'manual') {
  if (canLink(get(from), get(to)) && !state.edges.some(edge =>
    (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from))) {
    state.edges.push({ from, to, kind });
    return true;
  }
  return false;
}

function removeEdge(from, to) {
  const count = state.edges.length;
  state.edges = state.edges.filter(edge =>
    !((edge.from === from && edge.to === to) || (edge.to === from && edge.from === to)));
  return state.edges.length !== count;
}

function deleteMapLink(key) {
  if (!removeEdge(...JSON.parse(key))) return;
  if (selectedEdge === key) selectedEdge = null;
  save();
  render();
  notify('linkDeleted');
}

function selectMapLink(key) {
  if (key === selectedEdge) return;
  selectedEdge = key;
  selectedId = null;
  selectedMany.clear();
  render();
  [...edges.querySelectorAll('.edge-hit')].find(element => element.dataset.edge === key)?.focus({ preventScroll: true });
}

function updateWikiLinks(node) {
  state.edges = state.edges.filter(edge => edge.from !== node.id || edge.kind !== 'wiki');
  for (const match of node.description.matchAll(/\[\[([^\]|#^]+)(?:[|#^][^\]]*)?\]\]/g)) {
    const key = slug(match[1]);
    const target = state.nodes.find(item => slug(item.source) === key || slug(item.title) === key);
    if (target) addEdge(node.id, target.id, 'wiki');
  }
}

function readEditorFields(form, fallbackIcon) {
  const data = new FormData(form);
  const title = data.get('title').trim();
  if (!title) {
    notify('titleRequired');
    $('[name="title"]', form).focus();
    return null;
  }
  const icon = data.get('icon');
  return {
    title, icon: isNodeIcon(icon) ? icon : fallbackIcon, color: color(data.get('color')), description: data.get('description').trim(),
    tags: [...new Set(data.get('tags').split(',').map(tag => tag.trim().replace(/^#+/, '')).filter(Boolean))].slice(0, 15),
  };
}

function submitInspectorEditor(form) {
  const node = get(form.closest('.inspector-card').dataset.id);
  if (!node) return;
  const fields = readEditorFields(form, nodeIcon(node));
  if (!fields) return;
  const updatedLinks = node.description !== fields.description;
  Object.assign(node, fields);
  if (updatedLinks) updateWikiLinks(node);
  save();
  paintNav();
  drawMap();
  finishInspectorEdit(node.id);
  notify('saved');
}

function submitEditor(form) {
  const parentId = form.dataset.parent || null;
  const fields = readEditorFields(form, parentId ? 'bulb' : 'orbit');
  if (!fields) return;
  const grouped = groupSpheres.has(parentId);
  const position = form.dataset.x && form.dataset.y ? { x: Number(form.dataset.x), y: Number(form.dataset.y) } :
    parentId && parentId !== scopeId && !grouped ? neighborsPosition(parentId) :
    !parentId && (scopeId || groupIds.length) ? { x: 50, y: 50 } : creationPosition(parentId);
  const solo = grouped ? neighborsPosition(parentId) : position;
  const node = { id: uid(), parentId, type: 'idea', ...solo, ...fields };
  if (grouped) node.groupPosition = position;
  state.nodes.push(node);
  updateWikiLinks(node);
  selectedId = node.id;
  save();
  closeModal();
  if (!parentId || !graphNodes().some(item => item.id === node.id)) openNode(node.id);
  else {
    selectedMany.clear();
    inspectorOpen = true;
    render();
  }
  notify(parentId ? 'ideaCreated' : 'projectCreated');
}

function selectedNodes() {
  const ids = selectedMany.size ? [...selectedMany] : [selectedId];
  return ids.map(get).filter(Boolean);
}

function showDelete(nodes) {
  const [node] = nodes;
  if (!node) return;
  const ids = nodes.map(item => item.id);
  const multiple = nodes.length > 1;
  const action = multiple ? 'deleteSelection' : node.parentId ? 'deleteIdea' : 'deleteProject';
  const content = multiple
    ? '<p class="modal-copy">' + t('deleteCount', { count: nodes.length }) + '</p><ul class="delete-list">' +
      nodes.map(item => '<li>' + esc(item.title) + '</li>').join('') + '</ul>'
    : '<p class="modal-copy">' + esc(t('deleteItemInfo', { title: node.title })) + '</p>';
  const descendants = state.nodes.some(item => ids.includes(item.parentId))
    ? '<p class="modal-copy">' + t('deleteDescendants') + '</p>' : '';
  showModal('delete', '', t(action) + '?', content + descendants +
    '<div class="modal-actions"><span></span>' + act('close-modal', t('cancel'), 'secondary-button') +
    act('delete-confirm', t('delete'), 'primary-button danger-button', '', JSON.stringify(ids)) + '</div>');
}

function deleteSelection() {
  if (selectedEdge) deleteMapLink(selectedEdge);
  else showDelete(selectedNodes());
}

function removeNodes(ids) {
  const nodes = ids.map(get).filter(Boolean);
  if (!nodes.length) return;
  const removed = new Set(nodes.map(node => node.id));
  let added = true;
  while (added) {
    const count = removed.size;
    for (const item of state.nodes) if (removed.has(item.parentId)) removed.add(item.id);
    added = removed.size !== count;
  }
  const owner = projectOf(nodes[0]);
  state.nodes = state.nodes.filter(item => !removed.has(item.id));
  state.edges = state.edges.filter(edge => !removed.has(edge.from) && !removed.has(edge.to));
  if (removed.has(scopeId)) scopeId = null;
  groupIds = groupIds.filter(id => !removed.has(id));
  if (groupIds.length === 1) scopeId = groupIds.pop();
  if (!groupIds.length) groupReturn = null;
  selectedMany = new Set([...selectedMany].filter(id => !removed.has(id)));
  selectedId = get(selectedId)?.id ?? selectedMany.values().next().value ?? scopeId ?? get(owner)?.id ?? groupIds[0] ?? roots()[0]?.id ?? null;
  save();
  closeModal();
  render();
  notify(nodes.length > 1 ? 'selectionDeleted' : nodes[0].parentId ? 'ideaDeleted' : 'projectDeleted');
}

function listRow(node, action = 'pick', trailing = '') {
  return act(action, '<span class="related-icon" style="' + colorStyle(node) + '">' + glyph(nodeIcon(node), 17) +
    '</span><span class="related-text"><strong>' + esc(node.title) + '</strong><small>' + detailLabel(node) +
    (node.parentId && get(node.parentId) ? ' · ' + esc(get(node.parentId).title) : '') +
    '</small></span><span class="related-arrow">' + (trailing || glyph('chevronRight', 16)) + '</span>', 'list-row', '', node.id);
}

function listHtml(nodes, empty) {
  return nodes.length ? nodes.map(node => listRow(node)).join('') : '<p class="modal-copy">' + esc(empty) + '</p>';
}

function tagKey(value) {
  return String(value).trim().replace(/^#+/, '').toLocaleLowerCase('ru');
}

function nodeTags(node) {
  return (node.tags ?? []).filter(tag => typeof tag === 'string').map(tag => tag.replace(/^#+/, '').trim()).filter(Boolean);
}

function search(query = '', exactTag = '') {
  const words = query.trim().toLocaleLowerCase('ru').split(/\s+/).filter(Boolean);
  const tags = words.filter(word => word.startsWith('#')).map(tagKey);
  const text = words.filter(word => !word.startsWith('#'));
  const nodes = state.nodes.filter(node => {
    const keys = nodeTags(node).map(tagKey);
    const content = [node.title, node.description, ...keys].join(' ').toLocaleLowerCase('ru');
    return tags.every(tag => keys.some(key => key.includes(tag))) &&
      text.every(word => content.includes(word)) && (!exactTag || keys.includes(exactTag));
  });
  const result = $('#search-results');
  result.innerHTML = listHtml(nodes, t('noResults'));
  const availableTags = new Map(state.nodes.flatMap(node => nodeTags(node).map(tag => [tagKey(tag), tag])));
  const suggested = [...availableTags.entries()].filter(([key]) => !tags.length || tags.some(tag => key.includes(tag))).slice(0, 12);
  $('#search-tags').innerHTML = suggested.map(([key, tag]) =>
    act('tag-search', '#' + esc(tag), 'tag' + (exactTag === key ? ' is-active' : ''), '', tag)).join('');
}

function showSearch(tag = '') {
  showModal('search', '', t('searchTitle'),
    '<label class="field search-field"><span class="sr-only">' + t('searchHint') + '</span>' +
    '<input id="search-input" placeholder="' + t('searchHint') + '" autofocus></label>' +
    '<div class="tag-row search-tags" id="search-tags"></div><div class="overlay-list" id="search-results"></div>');
  const input = $('#search-input');
  input.value = tag ? '#' + tag : '';
  search(input.value, tagKey(tag));
  input.addEventListener('input', () => search(input.value));
}

function showLinks(node, query = '', focus = true) {
  showModal('links', '', t('links'), '<p class="modal-copy">' + esc(t('linkPrompt', { title: node.title })) + '</p>' +
    '<label class="field"><span class="sr-only">' + t('findLink') + '</span><input id="link-search" placeholder="' + t('findLink') + '"' +
    (focus ? ' autofocus' : '') + '></label><div class="overlay-list" id="link-list" data-owner="' + esc(node.id) + '"></div>');
  const field = $('#link-search');
  const fill = () => {
    const term = field.value.trim().toLocaleLowerCase('ru');
    const matches = state.nodes.filter(other => canLink(node, other) &&
      other.title.toLocaleLowerCase('ru').includes(term));
    const links = new Set(connected(node.id));
    $('#link-list').innerHTML = matches.map(other =>
      listRow(other, 'toggle-link', glyph(links.has(other.id) ? 'check' : 'plus', 17))).join('') ||
      '<p class="modal-copy">' + t('noResults') + '</p>';
  };
  field.value = query;
  field.addEventListener('input', fill);
  fill();
}

function showObsidian() {
  showModal('obsidian', t('integration'), 'Obsidian',
    '<p class="modal-copy">' + t('obsidianHelp') + '</p>' +
    '<div class="integration-actions">' +
    act('obsidian-folder', glyph('folder', 18) + '<span>' + t('importFolder') + '</span>', 'secondary-button') +
    act('obsidian-files', glyph('upload', 18) + '<span>' + t('importFiles') + '</span>', 'secondary-button') +
    act('obsidian-export', glyph('download', 18) + '<span>' + t('exportMarkdown') + '</span>', 'secondary-button') +
    '</div><form id="vault-form"><label class="field"><span>' + t('vaultName') + '</span>' +
    '<input name="vault" placeholder="' + t('vaultHint') + '" value="' + esc(state.vault) + '"></label>' +
    '<div class="modal-actions"><span></span>' + (state.vault ? act('obsidian-open', glyph('external', 16) +
      '<span>' + t('openVault') + '</span>', 'secondary-button') : '') +
    '<button class="primary-button" type="submit">' + t('save') + '</button></div></form>');
}

function showHelp() {
  showModal('help', '', t('mapControls'),
    '<div class="help-list"><div><span>' + t('helpSearch') + '</span><kbd>Ctrl K</kbd></div>' +
    '<div><span>' + t('helpMarquee') + '</span><kbd>V</kbd></div>' +
    '<div><span>' + t('helpToggle') + '</span><kbd>' + t('ctrlClick') + '</kbd></div>' +
    '<div><span>' + t('helpPan') + '</span><kbd>' + t('space') + '</kbd></div>' +
    '<div><span>' + t('helpFit') + '</span><kbd>0</kbd></div>' +
    '<div><span>' + t('helpDelete') + '</span><kbd>Delete</kbd></div>' +
    '<div><span>' + t('helpMenu') + '</span><kbd>' + t('rightClick') + '</kbd></div>' +
    '<div><span>' + t('helpBack') + '</span><kbd>Esc</kbd></div></div>' +
    '<p class="modal-copy">' + t('helpText') + '</p>');
}

function resolveTarget(key, importedByPath) {
  const clean = slug(key);
  if (!clean) return null;
  if (importedByPath.has(clean)) return importedByPath.get(clean);
  const exact = state.nodes.find(node => slug(node.source) === clean);
  if (exact) return exact;
  const leaf = clean.split('/').pop();
  const match = state.nodes.filter(node => slug(node.title) === leaf || slug(node.source).split('/').pop() === leaf);
  return match.length === 1 ? match[0] : null;
}

function safeParent(node, parent) {
  let ancestor = parent;
  const seen = new Set([node.id]);
  while (ancestor) {
    if (seen.has(ancestor.id)) return null;
    seen.add(ancestor.id);
    ancestor = get(ancestor.parentId);
  }
  return parent?.id ?? null;
}

async function importNotes(files) {
  try {
    const notes = await parseMarkdownFiles(files);
    if (!notes.length) {
      notify('noMarkdown');
      return;
    }
    const byPath = new Map();
    const pairs = notes.map(note => {
      const key = slug(note.source || note.title);
      let node = state.nodes.find(item => slug(item.source) === key);
      const type = types[note.type] ? note.type : 'note';
      if (!node) {
        const { x, y } = neighborsPosition(null);
        node = { id: uid(), parentId: null, x, y, tags: [] };
        state.nodes.push(node);
      }
      Object.assign(node, {
        title: note.title, description: note.description ?? '', type, source: note.source || note.title,
        icon: note.icon ?? (isNodeIcon(node.icon) ? node.icon : types[type].icon),
        color: color(note.color || node.color || types[type].color),
      });
      if (Array.isArray(note.tags)) node.tags = note.tags.map(String);
      if (Number.isFinite(note.x)) node.x = note.x;
      if (Number.isFinite(note.y)) node.y = note.y;
      if (hasPosition(note.groupPosition)) node.groupPosition = note.groupPosition;
      byPath.set(key, node);
      return { note, node };
    });
    const updated = new Set(pairs.map(({ node }) => node.id));
    for (const { note, node } of pairs) {
      if (note.parent !== undefined) {
        const parentId = safeParent(node, resolveTarget(note.parent, byPath));
        if (parentId !== node.parentId && parentId && !Number.isFinite(note.x)) {
          const { x, y } = neighborsPosition(parentId);
          Object.assign(node, { x, y });
        }
        node.parentId = parentId;
      }
      for (const [index, task] of (note.tasks ?? []).entries()) {
        const type = task.done ? 'done' : 'task';
        let item = state.nodes.find(candidate => candidate.parentId === node.id && candidate.importTaskIndex === index);
        if (!item) {
          const { x, y } = neighborsPosition(node.id);
          item = { id: uid(), parentId: node.id, x, y, tags: [], description: '', importTaskIndex: index };
          state.nodes.push(item);
        }
        Object.assign(item, { type, title: task.title, color: types[type].color, icon: types[type].icon });
      }
    }
    state.edges = state.edges.filter(edge => canLink(get(edge.from), get(edge.to)) &&
      (edge.kind !== 'imported' || !updated.has(edge.from)));
    for (const { note, node } of pairs) {
      for (const link of note.links ?? []) addEdge(node.id, resolveTarget(link, byPath)?.id, 'imported');
    }
    save();
    closeModal();
    const first = pairs[0].node;
    scopeId = null;
    selectedId = projectOf(first) ?? first.id;
    groupIds = [];
    groupReturn = null;
    selectedMany.clear();
    camera = { x: 0, y: 0, scale: 1 };
    inspectorOpen = !mobile.matches;
    render();
    notify('importedNotes', { count: notes.length });
  } catch {
    notify('importError');
  }
}

function updateColor(control, value) {
  const card = control.closest('.inspector-card');
  const node = get(card?.dataset.id);
  if (!node) return;
  const hex = color(value);
  $('.inspector-color', card).value = hex;
  card.style.cssText = colorStyle({ color: hex });
  for (const swatch of card.querySelectorAll('.swatch')) {
    const active = swatch.dataset.id === hex;
    swatch.classList.toggle('is-active', active);
    swatch.setAttribute('aria-pressed', String(active));
  }
  if ($('.inspector-editor', card)) return;
  node.color = hex;
  save();
  paintNav();
  drawMap();
}

function setTool(next) {
  tool = next;
  syncTool();
}

function syncTool() {
  const active = spaceHeld ? 'hand' : tool;
  canvas.classList.toggle('is-hand', active === 'hand');
  for (const name of ['pointer', 'hand']) {
    const button = $('button[data-action="' + name + '"]');
    button.classList.toggle('is-active', active === name);
    button.setAttribute('aria-pressed', String(active === name));
  }
}

function toggleLink(id) {
  const node = get($('#link-list')?.dataset.owner);
  if (!node || !get(id)) return;
  if (!removeEdge(node.id, id)) addEdge(node.id, id);
  save();
  render();
  showLinks(node, $('#link-search')?.value ?? '', false);
  [...modal.querySelectorAll('[data-id]')].find(item => item.dataset.id === id)?.focus();
}

const actions = {
  map: goMap,
  node: (id, event) => {
    if (performance.now() < ignoreClickUntil || spaceHeld || tool === 'hand') return;
    if (event.ctrlKey || event.metaKey || event.shiftKey) toggleNodeSelection(id);
    else if (scopeId || groupIds.length) selectNode(id);
    else openNode(id);
  },
  open: openNode,
  'related-pick': id => { if (get(id)?.parentId && graphNodes().some(node => node.id === id)) selectNode(id); else openNode(id); },
  'project-nav': id => {
    if (!groupIds.length) return openNode(id);
    sidebarOpen = false;
    if (groupIds.includes(id)) selectNode(id);
    else showGroups([...groupIds, id]);
  },
  pick: id => { closeModal(); openNode(id); },
  new: () => startCreation(),
  'context-create': data => startCreation(JSON.parse(data)),
  'choose-project': id => showEditor({ parentId: id }),
  'new-project': () => showEditor({ parentId: null }),
  'new-idea': id => showEditor({ parentId: id }),
  details: selectNode,
  edit: id => editInInspector(id),
  'edit-icon': id => editInInspector(id, true),
  language: changeLanguage,
  'cancel-inspector-edit': finishInspectorEdit,
  'delete-ask': id => showDelete([get(id)]),
  'delete-confirm': data => removeNodes(JSON.parse(data)),
  'delete-selected': deleteSelection,
  'delete-link': deleteMapLink,
  search: () => showSearch(),
  'tag-search': tag => showSearch(tag),
  'copy-description': copyDescription,
  obsidian: showObsidian,
  'obsidian-files': () => $('#import-files').click(),
  'obsidian-folder': () => $('#import-folder').click(),
  'obsidian-export': async () => {
    try { await exportMarkdown(state); notify('archiveReady'); }
    catch { notify('archiveError'); }
  },
  'obsidian-open': () => { const url = obsidianUrl(state.vault); if (url) location.href = url; },
  'obsidian-node': id => { const url = obsidianUrl(state.vault, get(id)?.source); if (url) location.href = url; },
  help: showHelp,
  color: (value, event) => updateColor(event.target, value),
  link: id => { const node = get(id); if (node) showLinks(node); },
  'toggle-link': toggleLink,
  pointer: () => setTool('pointer'),
  hand: () => setTool('hand'),
  'zoom-in': () => zoom(1.2),
  'zoom-out': () => zoom(1 / 1.2),
  reset: resetCamera,
  fit: fitCamera,
  'leave-selection': leaveGroups,
  'close-modal': closeModal,
  'toggle-sidebar': () => { sidebarOpen = !sidebarOpen; syncPanels(); },
  'toggle-inspector': () => { inspectorOpen = !inspectorOpen; syncPanels(); drawMap(); },
  'close-inspector': () => { inspectorOpen = false; syncPanels(); drawMap(); },
};

document.addEventListener('click', event => {
  const link = event.target.closest('.edge-hit');
  if (link) {
    selectMapLink(link.dataset.edge);
    return;
  }
  const target = event.target.closest('button[data-action]');
  if (target) {
    if (contextMenu.contains(target)) closeContextMenu(true);
    actions[target.dataset.action]?.(target.dataset.id, event);
  } else if (event.target === modal) closeModal();
});

document.addEventListener('submit', event => {
  if (event.target.matches('.inspector-editor')) {
    event.preventDefault();
    submitInspectorEditor(event.target);
  } else if (event.target.id === 'editor-form') {
    event.preventDefault();
    submitEditor(event.target);
  } else if (event.target.id === 'vault-form') {
    event.preventDefault();
    state.vault = new FormData(event.target).get('vault').trim();
    save();
    showObsidian();
    render();
    notify('vaultSaved');
  }
});

document.addEventListener('input', event => {
  if (event.target.matches('.inspector-color')) updateColor(event.target, event.target.value);
});

for (const name of ['import-files', 'import-folder']) {
  $('#' + name).addEventListener('change', event => {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length) importNotes(files);
  });
}

document.addEventListener('keydown', event => {
  const key = event.key.toLowerCase();
  if (event.defaultPrevented || event.isComposing) return;
  if (!contextMenu.hidden && handleMenuKey(event)) return;
  const editor = event.target.closest('.inspector-editor');
  if (!modal.open && key === 'escape' && editor) {
    event.preventDefault();
    finishInspectorEdit(editor.closest('.inspector-card').dataset.id);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && (key === 'k' || event.code === 'KeyK')) {
    event.preventDefault();
    if (modalKind !== 'search') showSearch();
    return;
  }
  if (modal.open || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest('input, textarea, select, [contenteditable]')) return;
  const focusedLink = event.target.closest('.edge-hit');
  if (focusedLink && (key === 'enter' || event.code === 'Space')) {
    event.preventDefault();
    selectMapLink(focusedLink.dataset.edge);
    return;
  }
  if (event.code === 'Space') {
    if (event.target.closest('button:not(.bubble), summary')) return;
    event.preventDefault();
    if (!spaceHeld) {
      spaceHeld = true;
      syncTool();
    }
  } else if (key === 'escape' && groupIds.length) leaveGroups();
  else if (key === 'escape' && scopeId) goMap();
  else if (event.code === 'KeyV') setTool('pointer');
  else if (event.code === 'KeyH') setTool('hand');
  else if (key === '0') fitCamera();
  else if (key === 'delete' && !event.repeat && !gesture) {
    event.preventDefault();
    deleteSelection();
  }
});

function releaseSpace() {
  if (!spaceHeld) return;
  spaceHeld = false;
  syncTool();
}

document.addEventListener('keyup', event => { if (event.code === 'Space') releaseSpace(); });
window.addEventListener('pagehide', () => motion.finishThrow());
window.addEventListener('blur', () => {
  closeContextMenu();
  releaseSpace();
  if (gesture) endGesture({ pointerId: gesture.id, type: 'pointercancel' });
});

canvas.addEventListener('wheel', event => {
  if (event.target.closest('.canvas-tools')) return;
  closeContextMenu();
  event.preventDefault();
  if (gesture?.dragging) return;
  const rect = canvas.getBoundingClientRect();
  const movement = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
  zoom(Math.exp(-clamp(movement, -140, 140) * 0.003), event.clientX - rect.left, event.clientY - rect.top);
}, { passive: false });

function localPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function worldPoint(point) {
  return { x: (point.x - camera.x) / camera.scale, y: (point.y - camera.y) / camera.scale };
}

function storedPosition(point, { frame }) {
  return {
    x: (point.x - frame.x) * 100 / Math.max(1, frame.w),
    y: (point.y - frame.y) * 100 / Math.max(1, frame.h),
  };
}

function saveDragPosition(node, position, groupId) {
  if (groupId) {
    node.groupPosition = position;
    return;
  }
  if (node.parentId && !hasPosition(node.groupPosition) && hasPosition(node)) {
    node.groupPosition = { x: node.x, y: node.y };
  }
  Object.assign(node, position);
}

function marquee(start, point) {
  return { left: Math.min(start.x, point.x), right: Math.max(start.x, point.x),
    top: Math.min(start.y, point.y), bottom: Math.max(start.y, point.y) };
}

function paintMarqueeSelection(selection) {
  for (const element of bubbleLayer.children) element.classList.toggle('is-in-selection', selection.has(element.dataset.id));
}

function updateMarquee(point) {
  const bounds = marquee(gesture.origin, point);
  const a = worldPoint({ x: bounds.left, y: bounds.top });
  const b = worldPoint({ x: bounds.right, y: bounds.bottom });
  selectionBox.style.cssText = 'left:' + bounds.left + 'px;top:' + bounds.top + 'px;width:' + (bounds.right - bounds.left) +
    'px;height:' + (bounds.bottom - bounds.top) + 'px';
  selectionBox.hidden = false;
  gesture.selection = new Set(graphNodes().filter(node => {
    const visual = motion.point(node.id);
    if (!visual) return false;
    const dx = visual.x - clamp(visual.x, a.x, b.x);
    const dy = visual.y - clamp(visual.y, a.y, b.y);
    return Math.hypot(dx, dy) <= (dragFrames.get(node.id)?.radius ?? 0);
  }).map(node => node.id));
  paintMarqueeSelection(gesture.selection);
}

function finishMarquee(selection) {
  selectedMany = selection;
  const picked = [...selectedMany];
  if (!scopeId && !groupIds.length && picked.length > 1) {
    showGroups(picked, picked);
    return;
  }
  selectedId = picked[0];
  inspectorOpen = true;
  render();
}

function moveDraggedNode(drag, point, time) {
  const current = worldPoint(point);
  const start = {
    x: (drag.origin.x - drag.camera.x) / drag.camera.scale,
    y: (drag.origin.y - drag.camera.y) / drag.camera.scale,
  };
  const x = drag.start.x + current.x - start.x;
  const y = drag.start.y + current.y - start.y;
  drag.current = { x, y };
  const last = drag.samples.at(-1);
  if (Math.hypot(x - last.x, y - last.y) >= 0.25) {
    drag.samples.push({ x, y, time });
    while (drag.samples.length > 2 && drag.samples[1].time < time - 110) drag.samples.shift();
  }
  motion.pin(drag.node.id, drag.current);
}

function autoPan(drag, now) {
  if (gesture !== drag || !drag.dragging || !drag.pointer) return;
  const edgeSpeed = (point, extent) => {
    const edge = Math.min(48, extent / 7);
    if (point < edge) return clamp((edge - point) / edge, 0, 1) * .75;
    if (point > extent - edge) return -clamp((point - extent + edge) / edge, 0, 1) * .75;
    return 0;
  };
  const { x, y } = drag.pointer;
  const dt = Math.min(32, now - (drag.panTime ?? now));
  drag.panTime = now;
  const dx = edgeSpeed(x, canvas.clientWidth) * dt;
  const dy = edgeSpeed(y, canvas.clientHeight) * dt;
  if (dx || dy) {
    camera.x += dx;
    camera.y += dy;
    setCamera();
    moveDraggedNode(drag, drag.pointer, now);
    markDropTarget(drag, dropTargetFor(drag));
  }
  drag.panFrame = requestAnimationFrame(time => autoPan(drag, time));
}

function dropTargetFor(drag) {
  const source = dragFrames.get(drag.node.id);
  if (!source || !drag.current) return null;
  const held = motion.point(drag.node.id);
  if (!held) return null;
  let closest = null;
  let nearestGap = Math.max(7, 14 / drag.camera.scale);
  for (const [id, frame] of dragFrames) {
    if (drag.linked.has(id) || !canLink(drag.node, get(id))) continue;
    const target = motion.point(id);
    if (!target) continue;
    const radius = source.radius + frame.radius;
    const previewGrowth = id === drag.dropTarget ? frame.radius * .13 : 0;
    const gap = Math.max(Math.hypot(target.x - drag.current.x, target.y - drag.current.y),
      Math.hypot(target.x - held.x, target.y - held.y) - previewGrowth) - radius;
    if (id === drag.dropTarget && gap <= Math.max(10, 23 / drag.camera.scale)) return id;
    if (gap < nearestGap) {
      closest = id;
      nearestGap = gap;
    }
  }
  return closest;
}

function markDropTarget(drag, id) {
  if (drag.dropTarget === id) return;
  $('.node.is-drop-target', bubbleLayer)?.classList.remove('is-drop-target');
  drag.dropTarget = id;
  if (id) [...bubbleLayer.children].find(node => node.dataset.id === id)?.classList.add('is-drop-target');
}

function releaseVelocity(samples, time) {
  const last = samples.at(-1);
  const age = Math.max(0, time - last.time);
  if (samples.length < 2 || age >= 85) return { x: 0, y: 0 };
  const first = samples.slice(0, -1).find(sample => sample.time >= last.time - 105) ?? samples.at(-2);
  const elapsed = Math.max(16, last.time - first.time);
  if (elapsed > 150) return { x: 0, y: 0 };
  const damping = (1 - age / 85) / elapsed;
  return { x: (last.x - first.x) * damping, y: (last.y - first.y) * damping };
}

const dragThreshold = 5;
const canvasOverlays = '.canvas-head, .canvas-tools, .map-empty';

canvas.addEventListener('pointerdown', event => {
  if (gesture || (event.button !== 0 && event.button !== 1)) return;
  if (event.target.closest(canvasOverlays)) return;
  const pan = spaceHeld || tool === 'hand' || event.button === 1;
  if (!pan && event.target.closest('.edge-hit')) return;
  const bubble = event.target.closest('.bubble');
  const node = !pan && bubble ? get(bubble.dataset.id) : null;
  if (node) motion.finishThrow(node.id);
  const start = node ? motion.point(node.id) : null;
  gesture = { id: event.pointerId, mode: pan ? 'pan' : start ? 'node' : 'select', node, start,
    origin: localPoint(event), camera: { ...camera }, dragging: false,
    startedOnBackground: event.button === 0 && !bubble };
  if (start) {
    gesture.samples = [{ ...start, time: event.timeStamp }];
    gesture.linked = new Set(connected(node.id));
    gesture.element = event.target.closest('.node');
  }
  if (event.button === 1) event.preventDefault();
});

canvas.addEventListener('pointermove', event => {
  if (!gesture || event.pointerId !== gesture.id) return;
  const point = localPoint(event);
  const dx = point.x - gesture.origin.x;
  const dy = point.y - gesture.origin.y;
  if (!gesture.dragging && Math.hypot(dx, dy) < dragThreshold) return;
  if (!gesture.dragging) {
    gesture.dragging = true;
    canvas.setPointerCapture(event.pointerId);
    if (gesture.mode === 'select') canvas.classList.add('is-selecting');
    if (gesture.mode === 'pan') canvas.classList.add('is-panning');
    if (gesture.mode === 'node') canvas.classList.add('is-holding-node');
    gesture.element?.classList.add('is-picked-up');
  }
  if (gesture.mode === 'node') {
    gesture.pointer = point;
    gesture.panFrame ??= requestAnimationFrame(time => autoPan(gesture, time));
    moveDraggedNode(gesture, point, event.timeStamp);
    markDropTarget(gesture, dropTargetFor(gesture));
  } else if (gesture.mode === 'select') {
    updateMarquee(point);
  } else {
    camera.x = gesture.camera.x + dx;
    camera.y = gesture.camera.y + dy;
    setCamera();
  }
});

function endGesture(event) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const finished = gesture;
  cancelAnimationFrame(finished.panFrame);
  const committed = event.type === 'pointerup';
  if (committed && finished.dragging && finished.mode === 'select') updateMarquee(localPoint(event));
  gesture = null;
  if (!finished.dragging) {
    if (!committed || !finished.startedOnBackground || (selectedId === null && !selectedMany.size && !selectedEdge)) return;
    const point = localPoint(event);
    if (Math.hypot(point.x - finished.origin.x, point.y - finished.origin.y) >= dragThreshold) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !canvas.contains(target) || target.closest('.bubble, .edge-hit, ' + canvasOverlays)) return;
    selectedEdge = null;
    selectedId = null;
    selectedMany.clear();
    render();
    return;
  }
  ignoreClickUntil = performance.now() + 160;
  canvas.classList.remove('is-panning', 'is-selecting', 'is-holding-node');
  selectionBox.hidden = true;
  if (finished.mode === 'node') {
    const bounds = dragFrames.get(finished.node.id);
    finished.element?.classList.remove('is-picked-up');
    if (!committed || !bounds || !finished.current) {
      markDropTarget(finished, null);
      motion.clearPin();
      return;
    }
    moveDraggedNode(finished, localPoint(event), event.timeStamp);
    const target = dropTargetFor(finished);
    markDropTarget(finished, null);
    const linked = target && addEdge(finished.node.id, target);
    if (linked) {
      save();
      drawMap();
      paintInspector();
      notify('linkCreated');
    }
    motion.throwNode(finished.node.id, {
      velocity: releaseVelocity(finished.samples, event.timeStamp),
      awayFrom: linked ? target : null,
      onSettle(point) {
        saveDragPosition(finished.node, storedPosition(point, bounds), bounds.project);
        save();
      },
    });
  } else if (finished.mode === 'select') {
    if (committed && finished.selection.size) finishMarquee(finished.selection);
    else if (committed) {
      selectedEdge = null;
      selectedId = null;
      selectedMany.clear();
      render();
    } else paintMarqueeSelection(selectedMany);
  }
}

for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, endGesture);
canvas.addEventListener('lostpointercapture', endGesture);

function closeContextMenu(restoreFocus = false) {
  if (contextMenu.hidden) return;
  contextMenu.hidden = true;
  if (restoreFocus) menuTrigger?.focus({ preventScroll: true });
  menuTrigger = null;
}

function menuItem(action, label, icon, id = '', extraClass = '') {
  return act(action, glyph(icon, 17) + '<span>' + label + '</span>', 'context-action' + extraClass, '', id);
}

function nodeMenuItems(node) {
  const id = node.id;
  const items = [];
  if (!node.parentId || scopeId !== projectOf(node)) items.push(menuItem('open', t('openProject'), 'folder', id));
  items.push(menuItem('details', t('showDetails'), 'panel', id), menuItem('edit', t('edit'), 'edit', id),
    menuItem('edit-icon', t('changeIcon'), 'palette', id));
  if (!node.parentId) items.push(menuItem('new-idea', t('newIdea'), 'plus', id));
  items.push(menuItem('link', t('manageLinks'), 'link', id));
  if (node.description?.trim()) items.push(menuItem('copy-description', t('copyDescription'), 'copy', id));
  if (state.vault && node.source) items.push(menuItem('obsidian-node', t('openInObsidian'), 'external', id));
  items.push('<div class="context-separator" role="separator"></div>',
    menuItem('delete-ask', node.parentId ? t('deleteIdea') : t('deleteProject'), 'trash', id, ' is-danger'));
  if (selectedMany.size > 1 && selectedMany.has(id)) {
    items.push(menuItem('delete-selected', t('deleteSelection'), 'trash', '', ' is-danger'));
  }
  return items.join('');
}

function openContextMenu(event, items, trigger = null, label = t('mapActions')) {
  menuTrigger = trigger ?? document.activeElement;
  contextMenu.setAttribute('aria-label', label);
  contextMenu.innerHTML = items;
  const buttons = contextMenu.querySelectorAll('button');
  for (const button of buttons) {
    button.setAttribute('role', 'menuitem');
    button.tabIndex = -1;
  }
  contextMenu.hidden = false;
  const anchor = trigger && event.button !== 2 ? trigger.getBoundingClientRect() : null;
  const x = anchor?.left ?? event.clientX;
  const y = anchor?.bottom ?? event.clientY;
  contextMenu.style.left = clamp(x, 6, Math.max(6, document.documentElement.clientWidth - contextMenu.offsetWidth - 6)) + 'px';
  contextMenu.style.top = clamp(y, 6, Math.max(6, document.documentElement.clientHeight - contextMenu.offsetHeight - 6)) + 'px';
  buttons[0].focus({ preventScroll: true });
}

function handleMenuKey(event) {
  if (event.key === 'Tab' || event.key === 'Escape') {
    closeContextMenu(true);
    if (event.key === 'Escape') event.preventDefault();
    return true;
  }
  if (event.code === 'Space') return true;
  const offsets = { ArrowDown: 1, ArrowUp: -1 };
  if (!(event.key in offsets) && event.key !== 'Home' && event.key !== 'End') return false;
  event.preventDefault();
  const buttons = [...contextMenu.querySelectorAll('button')];
  const current = buttons.indexOf(document.activeElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (current + offsets[event.key] + buttons.length) % buttons.length;
  buttons[next].focus();
  return true;
}

document.addEventListener('pointerdown', event => {
  if (!contextMenu.contains(event.target)) closeContextMenu();
}, true);

function canCreateAt(event) {
  return !spaceHeld && tool === 'pointer' && !event.target.closest('button, .edge-hit, .canvas-head, .canvas-tools');
}

document.addEventListener('contextmenu', event => {
  if (modal.open || gesture?.dragging) return;
  const link = event.target.closest('.edge-hit');
  const trigger = event.target.closest('.project-nav-item, .bubble');
  const node = get(trigger?.dataset.id);
  if (link) {
    event.preventDefault();
    openContextMenu(event, menuItem('delete-link', t('deleteLink'), 'trash', link.dataset.edge, ' is-danger'), link, t('linkActions'));
  } else if (node) {
    event.preventDefault();
    openContextMenu(event, nodeMenuItems(node), trigger, t('itemActions', { title: node.title }));
  } else if (canvas.contains(event.target) && canCreateAt(event)) {
    event.preventDefault();
    const target = creationTargetAt(localPoint(event));
    const label = target?.parentId || groupIds.length ? t('newIdea') : t('newProject');
    openContextMenu(event, menuItem('context-create', label, 'plus', JSON.stringify(target)),
      null, target?.parentId ? t('itemActions', { title: get(target.parentId).title }) : t('mapActions'));
  } else if (contextMenu.contains(event.target)) {
    event.preventDefault();
  }
});

canvas.addEventListener('dblclick', event => {
  if ((!scopeId && !groupIds.length) || !canCreateAt(event)) return;
  startCreation(creationTargetAt(localPoint(event)));
});

function creationTargetAt(screenPoint) {
  let parentId = scopeId;
  if (groupIds.length) {
    const point = worldPoint(screenPoint);
    const sphere = [...groupSpheres.values()].find(group =>
      Math.hypot(point.x - group.point.x, point.y - group.point.y) <= group.radius);
    if (!sphere) return null;
    parentId = sphere.id;
  }
  return { parentId, position: creationPosition(parentId, screenPoint) };
}

function creationPosition(parentId, screenPoint) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const probe = { id: '', parentId, x: 50, y: 50 };
  const bounds = graphGeometry([...graphNodes(), probe], width, height).frames.get('');
  const sphere = groupSpheres.get(bounds.project);
  let point = screenPoint ? worldPoint(screenPoint) : sphere?.point ?? worldPoint({ x: width / 2, y: height / 2 });
  if (sphere && !screenPoint) {
    const obstacles = [];
    for (const [id, bounds] of dragFrames) {
      if (bounds.project !== sphere.id) continue;
      const member = motion.point(id);
      if (member) obstacles.push({ anchor: { radius: bounds.radius }, point: member });
    }
    point = freePosition({ anchor: { radius: bounds.radius }, point, phase: 0 }, point, obstacles, 14);
  }
  const offset = sphere?.offset;
  return storedPosition(offset ? { x: point.x - offset.x, y: point.y - offset.y } : point, bounds);
}

new ResizeObserver(drawMap).observe(canvas);
mobile.addEventListener('change', () => {
  sidebarOpen = false;
  inspectorOpen = !mobile.matches;
  render();
});

state.edges = state.edges.filter(edge => canLink(get(edge.from), get(edge.to)));
translateInterface();
render();
