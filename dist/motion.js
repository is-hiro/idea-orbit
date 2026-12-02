const SVG = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;

const GAP = 5;

function exclusion(node, obstacle, gap = GAP) {
  return (node.collisionRadius ?? node.anchor.radius) + (obstacle.collisionRadius ?? obstacle.anchor.radius) + gap;
}

export function freePosition(node, point, obstacles, gap = GAP) {
  if (!obstacles.some(other => Math.hypot(point.x - other.point.x, point.y - other.point.y) < exclusion(node, other, gap))) return point;

  let closest;
  let bestScore = Infinity;
  for (let i = 0; i < 16; i++) {
    const angle = node.phase + i * TAU / 16;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const blocked = [];
    for (const other of obstacles) {
      const x = other.point.x - point.x;
      const y = other.point.y - point.y;
      const along = x * dx + y * dy;
      const radius = exclusion(node, other, gap);
      const squared = radius * radius - (x * x + y * y - along * along);
      if (squared <= 0) continue;
      const span = Math.sqrt(squared);
      if (along + span > 0) blocked.push([along - span, along + span]);
    }
    blocked.sort((a, b) => a[0] - b[0]);
    let distance = 0;
    for (const [start, end] of blocked) {
      if (start > distance) break;
      distance = Math.max(distance, end + .02);
    }
    const candidate = { x: point.x + dx * distance, y: point.y + dy * distance };
    const score = distance + .35 * Math.hypot(candidate.x - node.point.x, candidate.y - node.point.y);
    if (score < bestScore) {
      bestScore = score;
      closest = candidate;
    }
  }
  return closest;
}

function stopAtContact(node, end, obstacles) {
  const start = node.point;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return end;
  const ux = dx / length;
  const uy = dy / length;
  let travel = length;
  for (const other of obstacles) {
    const x = other.point.x - start.x;
    const y = other.point.y - start.y;
    const along = x * ux + y * uy;
    if (along <= 0) continue;
    const radius = exclusion(node, other);
    const offset = x * x + y * y - along * along;
    if (offset >= radius * radius) continue;
    const contact = along - Math.sqrt(radius * radius - offset);
    travel = Math.min(travel, Math.max(0, contact - .02));
  }
  return { x: start.x + ux * travel, y: start.y + uy * travel };
}

function identity(id) {
  let hash = 2166136261;
  for (const character of id) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function track(id, element, anchor) {
  const phase = identity(id);
  const amplitude = Math.max(6, Math.min(20, anchor.radius * 0.37));
  const label = element.querySelector('.bubble-label');
  return {
    id, element, anchor, point: { x: anchor.x, y: anchor.y },
    labelWidth: label.offsetWidth, labelHeight: label.offsetHeight,
    phase: TAU * phase,
    amplitude,
    speedX: 0.30 + ((phase * 11) % 1) * 0.23,
    speedY: 0.36 + ((phase * 7) % 1) * 0.23,
  };
}


function naturalPoint(node, seconds, reduced) {
  const { anchor, phase, amplitude, speedX, speedY } = node;
  if (reduced) return anchor;
  const x = Math.sin(seconds * speedX + phase) * 0.72 +
    Math.sin(seconds * speedY * 0.48 - phase) * 0.28;
  const y = Math.cos(seconds * speedY + phase * 1.4) * 0.73 +
    Math.sin(seconds * speedX * 0.53 + phase) * 0.27;
  return { x: anchor.x + x * amplitude, y: anchor.y + y * amplitude * 0.78 };
}

function pointTowards(origin, target, distance) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: origin.x + dx / length * distance, y: origin.y + dy / length * distance };
}

function pair(point) {
  return point.x.toFixed(2) + ' ' + point.y.toFixed(2);
}

function ropePath(rope, seconds, reduced) {
  const { from, to, phase } = rope;
  const a = from.visual;
  const b = to.visual;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const radii = from.anchor.radius + to.anchor.radius;
  const slack = Math.max(0, length - radii);
  if (slack < 1) {
    const axisX = length > 2 ? dx / length : 1;
    const axisY = length > 2 ? dy / length : 0;
    const sideX = -axisY;
    const sideY = axisX;
    const start = pointTowards(a, { x: a.x - axisX + sideX * .85, y: a.y - axisY + sideY * .85 }, from.anchor.radius);
    const end = pointTowards(b, { x: b.x + axisX + sideX * .85, y: b.y + axisY + sideY * .85 }, to.anchor.radius);
    const bow = Math.max(19, radii * .56);
    const first = { x: start.x + sideX * bow, y: start.y + sideY * bow };
    const last = { x: end.x + sideX * bow, y: end.y + sideY * bow };
    return 'M' + pair(start) + ' C' + pair(first) + ' ' + pair(last) + ' ' + pair(end);
  }
  const bend = Math.min(48, slack * 0.24);
  const sway = reduced ? 0 : Math.sin(seconds * 0.53 + phase) * Math.min(bend * 0.28, 8);
  const vertical = Math.abs(dy) / length;
  const lean = (dy >= 0 ? 1 : -1) * vertical * bend * 0.29;
  const drop = bend * (1 - 0.64 * vertical) + sway;
  const bendX = lean + sway * 0.45;
  const middle = { x: a.x + dx * 0.5 + bendX, y: a.y + dy * 0.5 + drop };
  const start = pointTowards(a, middle, from.anchor.radius * 0.98);
  const end = pointTowards(b, middle, to.anchor.radius * 0.98);
  const chordX = end.x - start.x;
  const chordY = end.y - start.y;
  const first = { x: start.x + chordX * 0.33 + bendX, y: start.y + chordY * 0.33 + drop };
  const last = { x: end.x - chordX * 0.33 + bendX, y: end.y - chordY * 0.33 + drop };
  return 'M' + pair(start) + ' C' + pair(first) + ' ' + pair(last) + ' ' + pair(end);
}

export function createMotion({ layer, edges, layoutGroups, onFrame }) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let nodes = new Map();
  let ropes = [];
  let placement = new Map();
  let pinned;
  let flight;
  let hovered;
  let frame = 0;
  const releases = new Map();

  function settle(point, now) {
    const completed = flight;
    if (!completed) return;
    flight = null;
    const node = nodes.get(completed.id);
    if (node) {
      node.anchor = { ...node.anchor, x: point.x, y: point.y };
      node.point = { x: point.x, y: point.y };
      if (hovered?.id === node.id) hovered.point = { ...node.point };
      releases.set(node.id, { point: { ...node.point }, since: now });
    }
    completed.onSettle({ x: point.x, y: point.y });
  }

  function finishThrow(id) {
    if (!flight || (id && flight.id !== id)) return;
    const point = nodes.get(flight.id)?.point ?? flight.from;
    settle(point, performance.now());
    redraw();
  }

  function localPoint(node, point) {
    const offset = placement.get(node.anchor.project)?.offset;
    return offset ? { x: point.x - offset.x, y: point.y - offset.y } : point;
  }

  function paint(now) {
    const seconds = now / 1000;
    const heldId = pinned?.id;
    const thrownId = flight?.id;
    const elements = [...nodes.values()].filter(node => node.element);
    const order = node => node.id === heldId || node.id === thrownId ? 2 : node.id === hovered?.id ? 0 : 1;
    elements.sort((a, b) => order(a) - order(b));
    for (const node of elements) node.collisionRadius = node.anchor.radius * (node.element.classList.contains('is-drop-target') ? 1.13 : 1);
    const placedByProject = new Map();
    for (const node of elements) {
      const project = node.anchor.project;
      if (!placedByProject.has(project)) placedByProject.set(project, []);
      const placed = placedByProject.get(project);
      let position = naturalPoint(node, seconds, reduce.matches);
      const release = releases.get(node.id);
      if (heldId === node.id) position = pinned.point;
      else if (thrownId === node.id) {
        const progress = reduce.matches ? 1 : Math.min(1, Math.max(0, (now - flight.start) / 300));
        const eased = 1 - (1 - progress) ** 3;
        const goal = {
          x: flight.from.x + (flight.to.x - flight.from.x) * eased,
          y: flight.from.y + (flight.to.y - flight.from.y) * eased,
        };
        position = reduce.matches ? goal : stopAtContact(node, goal, placed);
        if (progress === 1) settle(freePosition(node, position, placed), now);
      } else if (hovered?.id === node.id) position = hovered.point;
      else if (release && !reduce.matches) {
        const elapsed = Math.min(1, (now - release.since) / 650);
        const rest = (1 - elapsed) ** 3;
        position = {
          x: position.x + (release.point.x - position.x) * rest,
          y: position.y + (release.point.y - position.y) * rest,
        };
        if (elapsed === 1) releases.delete(node.id);
      }
      node.point = heldId === node.id ? position : freePosition(node, position, placed);
      placed.push(node);
    }
    const activeProject = nodes.get(heldId ?? thrownId)?.anchor.project;
    placement = layoutGroups(placedByProject, activeProject, now, reduce.matches);
    for (const node of nodes.values()) {
      const group = placement.get(node.anchor.project);
      const { x, y } = node.point;
      node.visual = group && !node.element ? group.label :
        { x: x + (group?.offset.x ?? 0), y: y + (group?.offset.y ?? 0) };
      if (node.element) {
        node.element.style.transform = 'translate3d(' + node.visual.x.toFixed(2) + 'px,' + node.visual.y.toFixed(2) + 'px,0)';
      }
    }
    for (const rope of ropes) {
      const path = ropePath(rope, seconds, reduce.matches);
      rope.path.setAttribute('d', path);
      rope.hit.setAttribute('d', path);
    }
    onFrame?.(pinned?.id ?? flight?.id);
  }

  function tick(now) {
    frame = 0;
    paint(now);
    schedule();
  }

  function schedule() {
    if (!frame && nodes.size && !reduce.matches) frame = requestAnimationFrame(tick);
  }

  function redraw() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    paint(performance.now());
    schedule();
  }

  function release(held) {
    if (held && !reduce.matches) releases.set(held.id, { point: held.point, since: performance.now() });
  }

  function nodeFor(element) {
    const item = element instanceof Element ? element.closest('.node[data-id]') : null;
    const node = item ? nodes.get(item.dataset.id) : null;
    return node?.element === item ? node : null;
  }

  function hoverIn(event) {
    if (event.pointerType !== 'mouse') return;
    const node = nodeFor(event.target);
    if (!node || hovered?.id === node.id || pinned || flight?.id === node.id) return;
    release(hovered);
    hovered = { id: node.id, point: { ...node.point } };
  }

  function hoverOut(event) {
    if (event.pointerType !== 'mouse' || !hovered) return;
    if (nodeFor(event.target)?.id !== hovered.id || nodeFor(event.relatedTarget)?.id === hovered.id) return;
    release(hovered);
    hovered = null;
  }

  layer.addEventListener('pointerover', hoverIn);
  layer.addEventListener('pointerout', hoverOut);
  reduce.addEventListener('change', redraw);

  return {
    set({ nodes: nextNodes, positions, connections, selectedId, selectedEdge, width, height }) {
      const byId = new Map(Array.from(layer.querySelectorAll('.node[data-id]'), element => [element.dataset.id, element]));
      const previous = nodes;
      nodes = new Map();
      for (const { id } of nextNodes) {
        const anchor = positions.get(id);
        const element = byId.get(id);
        if (!anchor || !element) continue;
        element.style.left = '0';
        element.style.top = '0';
        nodes.set(id, track(id, element, anchor));
        if (!previous.has(id) || previous.get(id).anchor.project !== anchor.project) release({ id, point: anchor });
      }
      for (const [id, anchor] of positions) {
        if (anchor.radius === 0 && !nodes.has(id)) nodes.set(id, { id, anchor, point: anchor, phase: identity(id) * TAU });
      }
      if (hovered && nodes.get(hovered.id)?.element !== previous.get(hovered.id)?.element) {
        if (nodes.get(hovered.id)?.anchor.project === previous.get(hovered.id)?.anchor.project) release(hovered);
        hovered = null;
      }
      if (pinned && !nodes.has(pinned.id)) pinned = null;
      for (const id of releases.keys()) if (!nodes.has(id)) releases.delete(id);
      edges.setAttribute('viewBox', '0 0 ' + Math.max(1, width) + ' ' + Math.max(1, height));
      edges.setAttribute('preserveAspectRatio', 'none');
      const fragment = document.createDocumentFragment();
      ropes = [];
      for (const connection of connections) {
        const from = nodes.get(connection.from);
        const to = nodes.get(connection.to);
        if (!from || !to || from === to) continue;
        const hit = document.createElementNS(SVG, 'path');
        const selected = connection.key === selectedEdge;
        hit.setAttribute('class', 'edge-hit');
        hit.setAttribute('tabindex', '0');
        hit.setAttribute('role', 'button');
        hit.setAttribute('aria-label', connection.label);
        hit.setAttribute('aria-pressed', String(selected));
        hit.setAttribute('data-edge', connection.key);
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', 'edge' + (connection.interproject ? ' is-interproject' : '') +
          (from.id === selectedId || to.id === selectedId ? ' is-emphasis' : '') + (selected ? ' is-selected' : ''));
        path.setAttribute('aria-hidden', 'true');
        path.setAttribute('stroke-linecap', 'round');
        fragment.append(hit, path);
        ropes.push({ from, to, path, hit, phase: (from.phase + to.phase) / 2 });
      }
      edges.replaceChildren(fragment);
      redraw();
    },
    pin(id, position) {
      if (!nodes.get(id)?.element) return;
      if (hovered?.id === id) hovered = null;
      pinned = { id, point: localPoint(nodes.get(id), position) };
      paint(performance.now());
    },
    point(id, local = false) {
      const node = nodes.get(id);
      return node ? { ...(local ? node.point : node.visual) } : null;
    },
    finishThrow,
    throwNode(id, { velocity, awayFrom, onSettle }) {
      finishThrow();
      const node = nodes.get(id);
      if (!node?.element) return;
      const obstacles = [...nodes.values()].filter(other => other !== node && other.element &&
        other.anchor.project === node.anchor.project);
      const from = freePosition(node, node.point, obstacles);
      node.point = from;
      pinned = null;
      const target = nodes.get(awayFrom);
      const speed = Math.hypot(velocity.x, velocity.y);
      const amount = reduce.matches || speed < .08 ? 0 : Math.min(54 / speed, 102);
      let to = { x: from.x + velocity.x * amount, y: from.y + velocity.y * amount };
      if (target) {
        const point = localPoint(node, target.visual);
        const dx = from.x - point.x;
        const dy = from.y - point.y;
        const length = Math.hypot(dx, dy) || 1;
        const advance = Math.max(18, exclusion(node, target) + 32 - length);
        to = { x: from.x + dx / length * advance, y: from.y + dy / length * advance };
      }
      const now = performance.now();
      flight = { id, from, to, start: now, onSettle };
      if (Math.hypot(to.x - from.x, to.y - from.y) < 1) settle(from, now);
      redraw();
    },
    clearPin() {
      release(pinned);
      pinned = null;
      redraw();
    },
    destroy() {
      finishThrow();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      nodes.clear();
      ropes = [];
      releases.clear();
      layer.removeEventListener('pointerover', hoverIn);
      layer.removeEventListener('pointerout', hoverOut);
      reduce.removeEventListener('change', redraw);
    },
  };
}
