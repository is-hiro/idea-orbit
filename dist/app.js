import { icon as symbol, seed } from './content.js';
import { createMotion } from './motion.js';
import { parseMarkdownFiles, exportMarkdown, obsidianUrl } from './obsidian.js';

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
const motion = createMotion({ layer: bubbleLayer, edges, onFrame: updateGroupGlow });
const modal = $('#modal');
const storageKey = 'ideasfera.workspace.v1';
const mobile = matchMedia('(max-width: 760px)');
const palette = ['#9b8cff', '#ba85fa', '#f282b1', '#f1b878', '#83dca5', '#73d9db', '#80aaff'];
const types = {
  idea: { label: 'Идея', color: palette[0], icon: 'bulb' },
  plan: { label: 'План', color: palette[0], icon: 'target' },
  task: { label: 'Задача', color: palette[3], icon: 'list' },
  done: { label: 'Готово', color: palette[4], icon: 'check' },
  note: { label: 'Заметка', color: palette[5], icon: 'file' },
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
let dragFrames = new Map();
let groupSpheres = [];
let spaceHeld = false;
let camera = { x: 0, y: 0, scale: 1 };
let tool = 'pointer';
let inspectorOpen = !mobile.matches;
let sidebarOpen = false;
let gesture;
let ignoreClickUntil = 0;
let toastTimeout;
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
    if (!storageFailed) notify('Браузер не смог сохранить изменения. Скачайте резервную копию через Obsidian.');
    storageFailed = true;
  }
}

function notify(message) {
  const toast = $('#toast');
  toast.innerHTML = glyph('check', 17) + '<span>' + esc(message) + '</span>';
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
  element.innerHTML = glyph(element.dataset.icon, element.classList.contains('brand-mark') ? 24 : 19);
}

function act(name, contents, className = '', label = '', id = '') {
  return '<button type="button" class="' + className + '" data-action="' + name + '"' +
    (id ? ' data-id="' + esc(id) + '"' : '') +
    (label ? ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' : '') + '>' + contents + '</button>';
}

function meta(node) {
  return types[node.type] ?? types.note;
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

function creationParent() {
  if (scopeId) return scopeId;
  const owner = projectOf(get(selectedId));
  return groupIds.includes(owner) ? owner : groupIds[0] ?? null;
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

function groupLayout(width, height, nodes) {
  if (!groupIds.length) return new Map();
  const columns = width < 500 ? 1 : Math.ceil(Math.sqrt(groupIds.length));
  const rows = Math.ceil(groupIds.length / columns);
  const gap = 86;
  const baseW = clamp(width * .29, 180, 260);
  const baseH = clamp(height * .29, 150, 210);
  const membersByProject = new Map(groupIds.map(id => [id, []]));
  for (const node of nodes) {
    const x = Number.isFinite(node.x) ? node.x : 50;
    const y = Number.isFinite(node.y) ? node.y : 50;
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
  const groups = groupLayout(width, height, nodes);
  const positions = new Map();
  const frames = new Map();
  const normal = { x: 12, y: 78, w: Math.max(1, width - 24), h: Math.max(110, height - 122) };
  const scale = clamp(width / 910, .67, 1.06);
  for (const [id, box] of groups) {
    positions.set(id, { x: box.cx, y: box.y + box.label, radius: 0 });
  }
  for (const [index, node] of nodes.entries()) {
    const box = groups.get(projectOf(node));
    const frame = box?.frame ?? normal;
    const fallback = box ? { x: 50, y: 50 } : ringPosition(index, nodes.length);
    const point = { x: Number.isFinite(node.x) ? node.x : fallback.x, y: Number.isFinite(node.y) ? node.y : fallback.y };
    const radius = Math.round(box ? clamp(width * .044, 30, 42) : (node.id === 'assistant' && !node.parentId ? 73 : 52) * scale);
    positions.set(node.id, { x: frame.x + frame.w * point.x / 100, y: frame.y + frame.h * point.y / 100, radius });
    frames.set(node.id, { frame, radius });
  }
  return { groups, positions, frames };
}

function connectionsFor(positions) {
  return state.edges.filter(edge => positions.has(edge.from) && positions.has(edge.to)).map(edge => ({
    ...edge,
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
  const groupLayer = $('#group-layer');
  groupLayer.innerHTML = [...groups].map(([id, sphere]) => {
    const project = get(id);
    return '<div class="project-sphere' + (selectedIds.has(id) ? ' is-in-selection' : '') +
      '" data-project="' + esc(id) + '" style="left:' + sphere.x + 'px;top:' + sphere.y +
      'px;width:' + sphere.w + 'px;height:' + sphere.h + 'px;' + colorStyle(project) + '">' +
      '<span class="group-label" style="top:' + sphere.label + 'px">' + esc(project.title) + '</span></div>';
  }).join('');
  groupSpheres = [...groupLayer.children].map(element => ({ ...groups.get(element.dataset.project), id: element.dataset.project, element }));
  bubbleLayer.innerHTML = nodes.map(node => {
    const active = node.id === selectedId;
    const size = positions.get(node.id).radius * 2;
    const style = '--size:' + size + 'px;' + colorStyle(node) + ';--drift-delay:-' + (state.nodes.indexOf(node) % 7) + 's';
    return '<div class="node' + (active ? ' is-selected' : '') + (selectedIds.has(node.id) ? ' is-in-selection' : '') +
      '" data-id="' + esc(node.id) + '" style="' + style + '"><button class="bubble" data-action="node" data-id="' +
      esc(node.id) + '" aria-label="' + esc(node.title) + '" aria-pressed="' + (active || selectedIds.has(node.id)) +
      '"><span class="bubble-surface"></span>' +
      '<span class="bubble-icon">' + glyph(node.icon || meta(node).icon, size >= 115 ? 32 : 24) +
      '</span><span class="bubble-label">' + esc(node.title) + '</span></button></div>';
  }).join('');
  const addKind = scope ? 'Новая идея' : 'Новый проект';
  $('#map-empty').hidden = nodes.length > 0 || groups.size > 0;
  if (!$('#map-empty').hidden) {
    $('#map-empty').innerHTML = '<p>' + (scope ? 'В этом проекте пока нет идей' : 'Здесь появятся ваши проекты') + '</p>' +
      act('new', glyph('plus', 17) + '<span>' + addKind + '</span>', 'primary-button');
  }
  $('#canvas-title').textContent = groups.size ? 'Открытые проекты' : scope?.title ?? 'Карта проектов';
  $('#canvas-description').textContent = groups.size || scope ? '' : 'Откройте проект или выделите рамкой несколько проектов.';
  updateCanvasActions();
  motion.set({ nodes, positions, connections: connectionsFor(positions), selectedId, width, height });
  setCamera();
}

function updateGroupGlow(id) {
  if (!groupSpheres.length) return;
  const point = id ? motion.point(id) : null;
  const owner = point ? projectOf(get(id)) : null;
  const radius = dragFrames.get(id)?.radius ?? 0;
  for (const sphere of groupSpheres) {
    let light = 0;
    if (owner && owner !== sphere.id) {
      const dx = point.x - sphere.cx;
      const dy = point.y - sphere.cy;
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
  const inProject = Boolean(creationParent());
  const text = inProject ? 'Новая идея' : 'Новый проект';
  $('#new-label').textContent = text;
  const add = $('#canvas-add');
  add.setAttribute('aria-label', text);
  add.title = text;
  const remove = $('#canvas-delete');
  const nodes = selectedNodes();
  const label = nodes.length === 1 ? 'Удалить ' + (nodes[0].parentId ? 'идею' : 'проект') : 'Удалить выбранное';
  remove.disabled = !nodes.length;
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
  const { groups, positions } = graphGeometry(graphNodes(), width, height);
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
  for (const box of groups.values()) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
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
    act('project-nav', '<span class="project-dot" style="' + colorStyle(node) + '"></span><span>' + esc(node.title) + '</span>',
      'nav-item project-nav-item' + (scopeId === node.id || groupIds.includes(node.id) ? ' is-active' : ''), '', node.id)).join('');
  $('.side-nav [data-action="map"]').classList.toggle('is-active', !scope && !groupIds.length);
  const returnToProject = Boolean(groupReturn?.scopeId);
  const back = groupIds.length
    ? act('leave-selection', glyph('arrowLeft', 17) + '<span>' + (returnToProject ? 'К проекту' : 'К карте') + '</span>',
      'breadcrumb group-back', returnToProject ? 'Назад к проекту' : 'К карте проектов')
    : act('map', glyph('grid', 16) + '<span>Проекты</span>', 'breadcrumb');
  $('#breadcrumbs').classList.toggle('has-group-back', Boolean(groupIds.length));
  $('#breadcrumbs').innerHTML = back +
    (scope || groupIds.length ? '<span class="crumb-separator">' + glyph('chevronRight', 13) + '</span><span class="crumb-current">' +
      esc(scope?.title ?? 'Открытые проекты') + '</span>' : '');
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
      notify('Не удалось скопировать описание');
      return;
    }
  }
  notify('Описание скопировано');
}

function describe(text) {
  const note = text || 'Добавьте краткое описание.';
  const chunks = [];
  let previous = 0;
  for (const match of note.matchAll(/\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|([^\]]+))?\]\]/g)) {
    const target = resolveTarget(match[1], new Map());
    if (!target) continue;
    chunks.push(esc(note.slice(previous, match.index)));
    chunks.push(act('related-pick', esc(match[2] || match[1]), 'wiki-link', '', target.id));
    previous = match.index + match[0].length;
  }
  chunks.push(esc(note.slice(previous)));
  return chunks.join('').replace(/\n/g, '<br>');
}

function detailLabel(node) {
  return node.parentId ? 'Идея' : 'Проект';
}

function relatedRow(node) {
  return act('related-pick', '<span class="related-icon" style="' + colorStyle(node) + '">' +
    glyph(node.icon || meta(node).icon, 16) + '</span><span class="related-text"><strong>' + esc(node.title) +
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

function editInInspector(id) {
  if (!get(id)) return;
  if (!selectedNodes().some(node => node.id === id)) selectNode(id);
  inspectorOpen = true;
  syncPanels();
  const card = revealInspectorCard(id);
  if (!$('.inspector-editor', card)) paintInspectorCard(get(id), card, true);
  $('.inspector-editor [name="title"]', card).focus();
}

function finishInspectorEdit(id) {
  const card = inspectorCard(id);
  $('.inspector-editor', card)?.remove();
  paintInspector();
  $('[data-action="edit"]', card)?.focus({ preventScroll: true });
}

function inspectorLinks(node) {
  const links = related(node);
  return '<div class="section-header"><h3>Связи <span class="section-count">' + links.length + '</span></h3>' +
    act('link', glyph('plus', 17), 'icon-button', 'Управлять связями', node.id) + '</div><div class="related-list">' +
    (links.length ? links.map(relatedRow).join('') : '<p class="description">Связей на этой карте пока нет</p>') + '</div>';
}

function paintInspectorCard(node, card, editing = false) {
  const multiple = card.matches('details');
  const label = detailLabel(node);
  const tags = nodeTags(node);
  const edit = editing ? '' : act('edit', glyph('edit', 17), 'icon-button', 'Редактировать', node.id);
  const titleField = '<label class="field inline-title"><span>Название</span><input name="title" maxlength="160" value="' +
    esc(node.title) + '" required></label>';
  const hero = '<div class="project-hero"><span class="project-mark">' + glyph(node.icon || meta(node).icon, 24) +
    '</span><div class="project-heading">' + (editing ? titleField : '<h2>' + esc(node.title) + '</h2>') +
    '<span class="status-pill">' + label + '</span></div>' + edit + '</div>';
  const heading = multiple
    ? (editing ? titleField : '<div class="inspector-card-tools"><span class="status-pill">' + label + '</span>' + edit + '</div>')
    : hero;
  const copy = '<button type="button" class="icon-button copy-description" data-action="copy-description" data-id="' +
    esc(node.id) + '" aria-label="Копировать описание" title="Копировать описание"' +
    (node.description?.trim() ? '' : ' disabled') + '>' + glyph('copy', 16) + '</button>';
  const description = editing
    ? '<label class="field"><span>Описание</span><textarea name="description" rows="4" placeholder="Добавьте описание. Для связи укажите [[Название]].">' +
      esc(node.description) + '</textarea></label><label class="field"><span>Теги через запятую</span><input name="tags" value="' +
      esc(node.tags?.join(', ')) + '"></label>'
    : '<div class="section-header"><h3>Описание</h3>' + copy + '</div><p class="description">' + describe(node.description) + '</p>' +
      (tags.length ? '<div class="tag-row">' + tags.map(tag => act('tag-search', '#' + esc(tag), 'tag', 'Искать по тегу #' + tag, tag)).join('') + '</div>' : '');
  const activeColor = color(node.color).toLowerCase();
  const swatches = palette.map((hex, i) => '<button type="button" class="swatch' + (activeColor === hex ? ' is-active' : '') +
    '" data-action="color" data-id="' + hex + '" aria-label="Цвет ' + ['лавандовый', 'сиреневый', 'розовый', 'янтарный', 'зелёный', 'бирюзовый', 'голубой'][i] +
    '" style="--swatch:' + hex + '" aria-pressed="' + (activeColor === hex) + '"></button>').join('');
  const linksButton = act('link', glyph('link', 17) + '<span>Управлять связями</span>', 'detail-button', '', node.id);
  const openObsidian = state.vault && node.source
    ? act('obsidian-node', glyph('external', 16) + '<span>Открыть в Obsidian</span>', 'detail-button secondary-detail', '', node.id) : '';
  const content = heading + '<section class="inspector-section">' + description + '</section>' +
    '<section class="inspector-section"><div class="section-header"><h3>Цвет</h3></div><div class="swatches">' + swatches +
    '<label class="custom-swatch" title="Свой цвет">' + glyph('palette', 17) +
    '<input type="color" class="inspector-color" name="color" aria-label="Свой цвет" value="' + activeColor + '"></label></div></section>' +
    '<section class="inspector-section inspector-links">' + inspectorLinks(node) + '</section>' +
    '<div class="inspector-footer">' + linksButton + openObsidian + (editing ? '<div class="inspector-edit-actions">' +
      act('delete-ask', glyph('trash', 16), 'icon-button', 'Удалить ' + (node.parentId ? 'идею' : 'проект'), node.id) +
      act('cancel-inspector-edit', 'Отмена', 'secondary-button', '', node.id) +
      '<button class="primary-button" type="submit">Сохранить</button></div>' : '') + '</div>';
  card.style.cssText = colorStyle(node);
  const summaryTitle = $('.inspector-summary-title', card);
  if (summaryTitle) summaryTitle.textContent = node.title;
  $('.inspector-card-body', card).innerHTML = editing ? '<form class="inspector-editor">' + content + '</form>' : content;
}

function createInspectorCard(node, multiple) {
  const card = document.createElement(multiple ? 'details' : 'article');
  card.className = 'inspector-card' + (multiple ? '' : ' inspector-card-single');
  card.dataset.id = node.id;
  if (multiple) {
    card.open = node.id === selectedId;
    const project = node.parentId && groupIds.length ? get(projectOf(node)) : null;
    card.innerHTML = '<summary><span class="related-icon">' + glyph(node.icon || meta(node).icon, 16) +
      '</span><span class="related-text"><strong class="inspector-summary-title"></strong>' +
      (project ? '<small>' + esc(project.title) + '</small>' : '') + '</span><span class="inspector-chevron">' +
      glyph('chevronRight', 15) + '</span></summary>';
  }
  card.insertAdjacentHTML('beforeend', '<div class="inspector-card-body"></div>');
  return card;
}

function paintInspector() {
  syncPanels();
  const nodes = selectedNodes();
  const multiple = nodes.length > 1;
  $('#inspector-label').textContent = multiple ? 'ВЫБРАНО ' + nodes.length : 'ДЕТАЛИ';
  inspectorContent.classList.toggle('inspector-accordion', multiple);
  $('#inspector-empty').hidden = nodes.length > 0;
  const existing = new Map([...inspectorContent.children].map(card => [card.dataset.id, card]));
  const sameSelection = existing.size === nodes.length && nodes.every(node => existing.has(node.id));
  for (const [index, node] of nodes.entries()) {
    let card = existing.get(node.id);
    if (!card || card.matches('details') !== multiple) {
      card?.remove();
      card = createInspectorCard(node, multiple);
    }
    if ($('.inspector-editor', card)) $('.inspector-links', card).innerHTML = inspectorLinks(node);
    else paintInspectorCard(node, card);
    if (inspectorContent.children[index] !== card) {
      inspectorContent.insertBefore(card, inspectorContent.children[index] ?? null);
    }
    existing.delete(node.id);
  }
  for (const card of existing.values()) card.remove();
  if (!sameSelection) inspectorContent.scrollTop = 0;
}

function render() {
  paintNav();
  paintInspector();
  drawMap();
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
  if (scopeId !== nextScope || groupIds.length) camera = { x: 0, y: 0, scale: 1 };
  scopeId = nextScope;
  groupIds = [];
  groupReturn = null;
  sidebarOpen = false;
  selectedId = id;
  selectedMany.clear();
  inspectorOpen = !mobile.matches || Boolean(node.parentId);
  render();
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
    act('close-modal', glyph('close', 20), 'icon-button', 'Закрыть') + '</header><div class="modal-body">' + body + '</div>';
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

function editorFields(node, parentId) {
  return '<label class="field"><span>Название</span><input name="title" maxlength="160" placeholder="Например, личный ассистент" value="' +
    esc(node?.title) + '" required></label><label class="field"><span>Описание</span>' +
    '<textarea name="description" rows="4" placeholder="Добавьте описание. Для связи укажите [[Название]].">' +
    esc(node?.description) + '</textarea></label><label class="field"><span>Теги через запятую</span>' +
    '<input name="tags" placeholder="дизайн, продукт" value="' + esc(node?.tags?.join(', ')) + '"></label>' +
    '<label class="field editor-color-field"><span>Цвет</span><input class="editor-color" type="color" name="color" value="' +
    color(node?.color ?? (parentId ? get(parentId)?.color : types.idea.color)) + '"></label>';
}

function showEditor({ parentId = creationParent(), position } = {}) {
  showModal('editor', '', parentId ? 'Новая идея' : 'Новый проект',
    '<form id="editor-form" data-parent="' + esc(parentId) +
    '" data-x="' + esc(position?.x) + '" data-y="' + esc(position?.y) + '">' + editorFields(null, parentId) +
    '<div class="modal-actions"><span></span>' + act('close-modal', 'Отмена', 'secondary-button') +
    '<button class="primary-button" type="submit">Создать</button></div></form>');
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
  if (from && to && from !== to && !state.edges.some(edge =>
    (edge.from === from && edge.to === to) || (edge.from === to && edge.to === from))) {
    state.edges.push({ from, to, kind });
    return true;
  }
  return false;
}

function updateWikiLinks(node) {
  state.edges = state.edges.filter(edge => edge.from !== node.id || edge.kind !== 'wiki');
  for (const match of node.description.matchAll(/\[\[([^\]|#^]+)(?:[|#^][^\]]*)?\]\]/g)) {
    const key = slug(match[1]);
    const target = state.nodes.find(item => slug(item.source) === key || slug(item.title) === key);
    if (target) addEdge(node.id, target.id, 'wiki');
  }
}

function readEditorFields(form) {
  const data = new FormData(form);
  const title = data.get('title').trim();
  if (!title) {
    notify('Введите название');
    return null;
  }
  return {
    title, color: color(data.get('color')), description: data.get('description').trim(),
    tags: [...new Set(data.get('tags').split(',').map(tag => tag.trim().replace(/^#+/, '')).filter(Boolean))].slice(0, 15),
  };
}

function submitInspectorEditor(form) {
  const node = get(form.closest('.inspector-card').dataset.id);
  const fields = readEditorFields(form);
  if (!node || !fields) return;
  Object.assign(node, fields);
  updateWikiLinks(node);
  save();
  paintNav();
  drawMap();
  finishInspectorEdit(node.id);
  notify('Изменения сохранены');
}

function submitEditor(form) {
  const fields = readEditorFields(form);
  if (!fields) return;
  const parentId = form.dataset.parent || null;
  const { x, y } = form.dataset.x && form.dataset.y ?
    { x: Number(form.dataset.x), y: Number(form.dataset.y) } : !parentId && (scopeId || groupIds.length) ? { x: 50, y: 50 } : creationPosition(parentId);
  const node = { id: uid(), parentId, type: 'idea', icon: parentId ? 'bulb' : 'orbit', x, y, ...fields };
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
  notify(parentId ? 'Идея создана' : 'Проект создан');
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
  const noun = multiple ? 'выбранное' : node.parentId ? 'идею' : 'проект';
  const content = multiple
    ? '<p class="modal-copy">Выбрано элементов: ' + nodes.length + '.</p><ul class="delete-list">' +
      nodes.map(item => '<li>' + esc(item.title) + '</li>').join('') + '</ul>'
    : '<p class="modal-copy">«' + esc(node.title) + '» исчезнет с карты.</p>';
  const descendants = state.nodes.some(item => ids.includes(item.parentId))
    ? '<p class="modal-copy">Вложенные идеи тоже будут удалены.</p>' : '';
  showModal('delete', '', 'Удалить ' + noun + '?', content + descendants +
    '<div class="modal-actions"><span></span>' + act('close-modal', 'Отмена', 'secondary-button') +
    act('delete-confirm', 'Удалить', 'primary-button danger-button', '', JSON.stringify(ids)) + '</div>');
}

function deleteSelection() {
  showDelete(selectedNodes());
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
  notify(nodes.length > 1 ? 'Выбранное удалено' : nodes[0].parentId ? 'Идея удалена' : 'Проект удалён');
}

function listRow(node, action = 'pick', trailing = '') {
  return act(action, '<span class="related-icon" style="' + colorStyle(node) + '">' + glyph(node.icon || meta(node).icon, 17) +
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
  result.innerHTML = listHtml(nodes, 'Ничего не найдено.');
  const availableTags = new Map(state.nodes.flatMap(node => nodeTags(node).map(tag => [tagKey(tag), tag])));
  const suggested = [...availableTags.entries()].filter(([key]) => !tags.length || tags.some(tag => key.includes(tag))).slice(0, 12);
  $('#search-tags').innerHTML = suggested.map(([key, tag]) =>
    act('tag-search', '#' + esc(tag), 'tag' + (exactTag === key ? ' is-active' : ''), '', tag)).join('');
}

function showSearch(tag = '') {
  showModal('search', '', 'Поиск по проектам и идеям',
    '<label class="field search-field"><span class="sr-only">Название, описание или #тег</span>' +
    '<input id="search-input" placeholder="Название, описание или #тег" autofocus></label>' +
    '<div class="tag-row search-tags" id="search-tags"></div><div class="overlay-list" id="search-results"></div>');
  const input = $('#search-input');
  input.value = tag ? '#' + tag : '';
  search(input.value, tagKey(tag));
  input.addEventListener('input', () => search(input.value));
}

function showLinks(node, query = '', focus = true) {
  showModal('links', '', 'Связи', '<p class="modal-copy">Выберите связь для «' + esc(node.title) + '».</p>' +
    '<label class="field"><span class="sr-only">Найти проект или идею</span><input id="link-search" placeholder="Найти проект или идею"' +
    (focus ? ' autofocus' : '') + '></label><div class="overlay-list" id="link-list" data-owner="' + esc(node.id) + '"></div>');
  const field = $('#link-search');
  const fill = () => {
    const term = field.value.trim().toLocaleLowerCase('ru');
    const matches = state.nodes.filter(other => other.id !== node.id && other.parentId !== node.id && node.parentId !== other.id &&
      other.title.toLocaleLowerCase('ru').includes(term));
    const links = new Set(connected(node.id));
    $('#link-list').innerHTML = matches.map(other =>
      listRow(other, 'toggle-link', glyph(links.has(other.id) ? 'check' : 'plus', 17))).join('') ||
      '<p class="modal-copy">Ничего не найдено.</p>';
  };
  field.value = query;
  field.addEventListener('input', fill);
  fill();
}

function showObsidian() {
  showModal('obsidian', 'ИНТЕГРАЦИЯ', 'Obsidian',
    '<p class="modal-copy">Импортируйте Markdown-заметки, чтобы перенести их связи и задачи на карту. Для обратного переноса скачайте архив и распакуйте его в хранилище Obsidian.</p>' +
    '<div class="integration-actions">' +
    act('obsidian-folder', glyph('folder', 18) + '<span>Импорт папки</span>', 'secondary-button') +
    act('obsidian-files', glyph('upload', 18) + '<span>Импорт файлов</span>', 'secondary-button') +
    act('obsidian-export', glyph('download', 18) + '<span>Экспорт Markdown</span>', 'secondary-button') +
    '</div><form id="vault-form"><label class="field"><span>Имя хранилища Obsidian</span>' +
    '<input name="vault" placeholder="Например, Мои заметки" value="' + esc(state.vault) + '"></label>' +
    '<div class="modal-actions"><span></span>' + (state.vault ? act('obsidian-open', glyph('external', 16) +
      '<span>Открыть хранилище</span>', 'secondary-button') : '') +
    '<button class="primary-button" type="submit">Сохранить</button></div></form>');
}

function showHelp() {
  showModal('help', '', 'Управление картой',
    '<div class="help-list"><div><span>Поиск по названию, заметкам и #тегам</span><kbd>Ctrl K</kbd></div>' +
    '<div><span>Выделить проекты или идеи рамкой</span><kbd>V</kbd></div>' +
    '<div><span>Добавить к выделению или убрать из него</span><kbd>Ctrl + клик</kbd></div>' +
    '<div><span>Временно взять руку</span><kbd>Пробел</kbd></div>' +
    '<div><span>Вписать карту в окно</span><kbd>0</kbd></div>' +
    '<div><span>Удалить выбранные проекты или идеи</span><kbd>Delete</kbd></div>' +
    '<div><span>Открыть меню проекта или идеи</span><kbd>ПКМ</kbd></div>' +
    '<div><span>Закрыть окно или вернуться назад</span><kbd>Esc</kbd></div></div>' +
    '<p class="modal-copy">Выделите несколько проектов на общей карте, чтобы увидеть их рядом. Внутри проекта выделите идеи с внешними связями, чтобы добавить связанные проекты. Щёлкните правой кнопкой по свободному месту, чтобы создать проект или идею в этой точке.</p>');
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
      notify('В выбранных файлах нет Markdown-заметок');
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
        icon: meta({ type }).icon, color: color(note.color || node.color || types[type].color),
      });
      if (Array.isArray(note.tags)) node.tags = note.tags.map(String);
      if (Number.isFinite(note.x)) node.x = note.x;
      if (Number.isFinite(note.y)) node.y = note.y;
      byPath.set(key, node);
      return { note, node };
    });
    const updated = new Set(pairs.map(({ node }) => node.id));
    state.edges = state.edges.filter(edge => edge.kind !== 'imported' || !updated.has(edge.from));
    for (const { note, node } of pairs) {
      if (note.parent !== undefined) {
        const parentId = safeParent(node, resolveTarget(note.parent, byPath));
        if (parentId !== node.parentId && parentId && !Number.isFinite(note.x)) {
          const { x, y } = neighborsPosition(parentId);
          Object.assign(node, { x, y });
        }
        node.parentId = parentId;
      }
      for (const link of note.links ?? []) addEdge(node.id, resolveTarget(link, byPath)?.id, 'imported');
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
    notify('Импортировано заметок: ' + notes.length);
  } catch {
    notify('Импорт не удался. Проверьте, доступны ли Markdown-файлы.');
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
  if (connected(node.id).includes(id)) {
    state.edges = state.edges.filter(edge =>
      !((edge.from === node.id && edge.to === id) || (edge.to === node.id && edge.from === id)));
  } else addEdge(node.id, id);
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
  new: () => showEditor(),
  'context-create': data => showEditor(JSON.parse(data)),
  'new-project': () => showEditor({ parentId: null }),
  'new-idea': id => showEditor({ parentId: id }),
  details: selectNode,
  edit: editInInspector,
  'cancel-inspector-edit': finishInspectorEdit,
  'delete-ask': id => showDelete([get(id)]),
  'delete-confirm': data => removeNodes(JSON.parse(data)),
  'delete-selected': deleteSelection,
  search: () => showSearch(),
  'tag-search': tag => showSearch(tag),
  'copy-description': copyDescription,
  obsidian: showObsidian,
  'obsidian-files': () => $('#import-files').click(),
  'obsidian-folder': () => $('#import-folder').click(),
  'obsidian-export': async () => {
    try { await exportMarkdown(state); notify('Архив Markdown подготовлен'); }
    catch { notify('Не удалось подготовить архив Markdown'); }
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
    notify('Настройки Obsidian сохранены');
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
  if (scopeId || groupIds.length) {
    const projects = new Set(scopeId ? [scopeId] : groupIds);
    for (const id of picked) {
      for (const target of connected(id)) {
        const owner = projectOf(get(target));
        if (owner) projects.add(owner);
      }
    }
    if (projects.size > (scopeId ? 1 : groupIds.length)) {
      showGroups(projects, picked);
      return;
    }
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
    if (id === drag.node.id || drag.linked.has(id)) continue;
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
    if (!committed || !finished.startedOnBackground || (selectedId === null && !selectedMany.size)) return;
    const point = localPoint(event);
    if (Math.hypot(point.x - finished.origin.x, point.y - finished.origin.y) >= dragThreshold) return;
    const target = document.elementFromPoint(event.clientX, event.clientY);
    if (!target || !canvas.contains(target) || target.closest('.bubble, ' + canvasOverlays)) return;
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
      notify('Связь создана');
    }
    motion.throwNode(finished.node.id, {
      velocity: releaseVelocity(finished.samples, event.timeStamp),
      awayFrom: linked ? target : null,
      onSettle(point) {
        Object.assign(finished.node, storedPosition(point, bounds));
        save();
      },
    });
  } else if (finished.mode === 'select') {
    if (committed && finished.selection.size) finishMarquee(finished.selection);
    else if (committed) {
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
  if (!node.parentId || scopeId !== projectOf(node)) items.push(menuItem('open', 'Открыть проект', 'folder', id));
  items.push(menuItem('details', 'Показать детали', 'panel', id), menuItem('edit', 'Редактировать', 'edit', id));
  if (!node.parentId) items.push(menuItem('new-idea', 'Новая идея', 'plus', id));
  items.push(menuItem('link', 'Управлять связями', 'link', id));
  if (node.description?.trim()) items.push(menuItem('copy-description', 'Копировать описание', 'copy', id));
  if (state.vault && node.source) items.push(menuItem('obsidian-node', 'Открыть в Obsidian', 'external', id));
  items.push('<div class="context-separator" role="separator"></div>',
    menuItem('delete-ask', node.parentId ? 'Удалить идею' : 'Удалить проект', 'trash', id, ' is-danger'));
  if (selectedMany.size > 1 && selectedMany.has(id)) {
    items.push(menuItem('delete-selected', 'Удалить выбранное', 'trash', '', ' is-danger'));
  }
  return items.join('');
}

function openContextMenu(event, items, trigger = null, node = null) {
  menuTrigger = trigger ?? document.activeElement;
  contextMenu.setAttribute('aria-label', node ? 'Действия для «' + node.title + '»' : 'Действия на карте');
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
  return !spaceHeld && tool === 'pointer' && !event.target.closest('button, .canvas-head, .canvas-tools');
}

document.addEventListener('contextmenu', event => {
  if (modal.open || gesture?.dragging) return;
  const trigger = event.target.closest('.project-nav-item, .bubble');
  const node = get(trigger?.dataset.id);
  if (node) {
    event.preventDefault();
    openContextMenu(event, nodeMenuItems(node), trigger, node);
  } else if (canvas.contains(event.target) && canCreateAt(event)) {
    event.preventDefault();
    const parentId = creationParent();
    const position = creationPosition(parentId, localPoint(event));
    openContextMenu(event, menuItem('context-create', parentId ? 'Новая идея' : 'Новый проект', 'plus',
      JSON.stringify({ parentId, position })));
  } else if (contextMenu.contains(event.target)) {
    event.preventDefault();
  }
});

canvas.addEventListener('dblclick', event => {
  if (!scopeId || !canCreateAt(event)) return;
  const parentId = creationParent();
  showEditor({ parentId, position: creationPosition(parentId, localPoint(event)) });
});

function creationPosition(parentId, screenPoint = { x: canvas.clientWidth / 2, y: canvas.clientHeight / 2 }) {
  const probe = { id: '', parentId, x: 50, y: 50 };
  const bounds = graphGeometry([...graphNodes(), probe], canvas.clientWidth, canvas.clientHeight).frames.get('');
  return storedPosition(worldPoint(screenPoint), bounds);
}

new ResizeObserver(drawMap).observe(canvas);
mobile.addEventListener('change', () => {
  sidebarOpen = false;
  inspectorOpen = !mobile.matches;
  render();
});

render();
