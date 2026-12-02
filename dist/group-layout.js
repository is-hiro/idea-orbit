import { freePosition } from './motion.js';

const SPHERE_GAP = 28;
const SPHERE_PADDING = 28;
const MIN_RADIUS = 88;
const LABEL_INSET = 23;

function sphereBounds(base, members) {
  if (!members.length) return { x: base.cx, y: base.cy, radius: MIN_RADIUS };

  const bounds = members.map(node => {
    const { x, y } = node.point;
    const radius = node.collisionRadius;
    const scale = radius / node.anchor.radius;
    return { x, y, radius, labelWidth: node.labelWidth * scale, labelHeight: node.labelHeight * scale };
  });
  const left = Math.min(...bounds.map(node => node.x - Math.max(node.radius, node.labelWidth / 2)));
  const right = Math.max(...bounds.map(node => node.x + Math.max(node.radius, node.labelWidth / 2)));
  const top = Math.min(...bounds.map(node => node.y - node.radius));
  const bottom = Math.max(...bounds.map(node => node.y + node.radius + node.labelHeight));
  const x = (left + right) / 2;
  const y = (top + bottom) / 2;
  const radius = Math.max(MIN_RADIUS, ...bounds.map(node => {
    const dx = Math.abs(node.x - x);
    const bubble = Math.hypot(dx, node.y - y) + node.radius;
    const labelTop = node.y + node.radius;
    const label = Math.hypot(dx + node.labelWidth / 2,
      Math.max(Math.abs(labelTop - y), Math.abs(labelTop + node.labelHeight - y)));
    return Math.max(bubble, label) + SPHERE_PADDING;
  }));
  return { x, y, radius };
}

export function placeProjectSpheres(spheres, membersByProject, activeId, elapsed, reduced) {
  const settle = reduced ? 0 : Math.exp(-elapsed / 290);
  const order = [...spheres.values()];
  const active = spheres.get(activeId);
  if (active) {
    order.splice(order.indexOf(active), 1);
    order.unshift(active);
  }

  const placed = [];
  for (const [index, sphere] of order.entries()) {
    const members = membersByProject.get(sphere.id) ?? [];
    const bounds = sphereBounds(sphere.base, members);
    const radius = Math.max(bounds.radius, bounds.radius + (sphere.radius - bounds.radius) * settle);
    const easing = sphere === active ? 1 : settle;
    const desired = { x: bounds.x + sphere.offset.x * easing, y: bounds.y + sphere.offset.y * easing };
    const contact = placed.find(other =>
      Math.hypot(desired.x - other.point.x, desired.y - other.point.y) < radius + other.anchor.radius + SPHERE_GAP);
    const phase = contact && (desired.x !== contact.point.x || desired.y !== contact.point.y)
      ? Math.atan2(desired.y - contact.point.y, desired.x - contact.point.x) : index * .83;
    const circle = { anchor: { radius }, point: sphere.point, phase };
    const point = sphere === active ? desired : freePosition(circle, desired, placed, SPHERE_GAP);
    sphere.offset = { x: point.x - bounds.x, y: point.y - bounds.y };
    sphere.radius = radius;
    sphere.point = point;
    sphere.label = { x: point.x, y: point.y - radius + (members.length ? LABEL_INSET : radius) };
    placed.push({ anchor: circle.anchor, point });
  }
  return spheres;
}
