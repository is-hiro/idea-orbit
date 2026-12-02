import { isNodeIcon } from './content.js';
import { t } from './i18n.js';

const types = new Set(['idea', 'plan', 'task', 'done', 'note']);
const mdFile = /\.m(?:d|arkdown)$/i;
const encoder = new TextEncoder();
const cleanPath = value => String(value ?? '').replaceAll('\\', '/').replace(/^\/+/, '').replace(mdFile, '').trim();
const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };

function frontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) return [{}, text];
  const fields = {};
  for (const line of match[1].split(/\r?\n/)) {
    const field = line.match(/^([a-z][\w-]*):\s*(.*?)\s*$/i);
    if (!field) continue;
    try { fields[field[1]] = JSON.parse(field[2]); }
    catch { fields[field[1]] = field[2].replace(/^'(.*)'$/, '$1'); }
  }
  return [fields, text.slice(match[0].length)];
}

function relativeTarget(source, value) {
  const target = cleanPath(decode(value));
  if (!target.startsWith('./') && !target.startsWith('../')) return target;
  const path = source.split('/').slice(0, -1);
  for (const step of target.split('/')) {
    if (step === '..') path.pop();
    else if (step && step !== '.') path.push(step);
  }
  return path.join('/');
}

export async function parseMarkdownFiles(files) {
  return Promise.all(Array.from(files).filter(file => mdFile.test(file.name)).map(async file => {
    const source = cleanPath(file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name);
    const [fields, body] = frontmatter((await file.text()).replace(/^\uFEFF/, ''));
    const planner = fields.ideasfera === 1;
    const heading = body.match(/^(?:\s*\n)*#\s+(.+)\s*$/m)?.[1]?.trim();
    const title = String(fields.title || heading || source.split('/').pop());
    const stripped = planner ? body.split(/\n<!-- ideasfera-links -->/)[0].replace(/^\s*# [^\r\n]+\r?\n/, '') : body;
    const usable = body.replace(/^(\x60{3,}|~{3,}).*?\n[\s\S]*?^\1\s*$/gm, '').replace(/\x60[^\x60\n]+\x60/g, '');
    const links = Array.from(usable.matchAll(/\[\[([^\]|#^]+)(?:[|#^][^\]]*)?\]\]/g), match => cleanPath(match[1]));
    for (const match of usable.matchAll(/(?<!!)\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)\n]+))\s*(?:["'][^"'\n]*["'])?\s*\)/g)) {
      const url = (match[1] || match[2]).split('#')[0];
      if (url && !/^[a-z][a-z0-9+.-]*:|^\/\//i.test(url) && (!/\.[^./]+$/.test(url) || mdFile.test(url))) {
        links.push(relativeTarget(source, url));
      }
    }
    const tasks = planner ? [] : Array.from(usable.matchAll(/^\s*(?:[-*+]|\d+\.)\s+\[([ xX])\]\s+(.+)$/gm), match =>
      ({ title: match[2].trim(), done: match[1].toLowerCase() === 'x' }));
    return {
      title, source, description: stripped.trim(), type: planner && types.has(fields.type) ? fields.type : 'note',
      color: planner && /^#[\da-f]{6}$/i.test(fields.color) ? fields.color : undefined,
      icon: planner && isNodeIcon(fields.icon) ? fields.icon : undefined,
      links: [...new Set(links.filter(Boolean))], tasks,
      ...(planner ? { parent: fields.parent ?? '', tags: fields.tags, x: fields.x, y: fields.y } : {}),
    };
  }));
}

export function obsidianUrl(vault, path = '') {
  const name = String(vault ?? '').trim();
  if (!name) return '';
  return 'obsidian://open?vault=' + encodeURIComponent(name) + (path ? '&file=' + encodeURIComponent(cleanPath(path)) : '');
}

const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size, fields) {
  const result = new Uint8Array(size);
  const bytes = new DataView(result.buffer);
  for (const [offset, value, width] of fields) {
    if (width === 4) bytes.setUint32(offset, value, true);
    else bytes.setUint16(offset, value, true);
  }
  return result;
}

function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;
  for (const [path, content] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    const checksum = crc32(data);
    local.push(header(30, [
      [0, 0x04034b50, 4], [4, 20], [6, 0x800], [12, 33], [14, checksum, 4],
      [18, data.length, 4], [22, data.length, 4], [26, name.length],
    ]), name, data);
    central.push(header(46, [
      [0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x800], [14, 33],
      [16, checksum, 4], [20, data.length, 4], [24, data.length, 4],
      [28, name.length], [42, offset, 4],
    ]), name);
    offset += 30 + name.length + data.length;
    centralSize += 46 + name.length;
  }
  const end = header(22, [
    [0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, centralSize, 4], [16, offset, 4],
  ]);
  return new Blob([...local, ...central, end], { type: 'application/zip' });
}

function readablePath(value) {
  return cleanPath(value).split('/').filter(Boolean).map(part => {
    const name = part.replace(/[\x00-\x1f<>:"\\|?*#^\[\]%]/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100);
    return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name) ? '_' + name : name || t('note');
  }).join('/') || t('note');
}

function markdownFiles(state) {
  const paths = new Map();
  const used = new Set();
  for (const node of state.nodes) {
    const base = readablePath(node.source || node.title);
    let path = base;
    let suffix = 2;
    while (used.has(path.toLowerCase())) path = base + ' (' + suffix++ + ')';
    paths.set(node.id, path);
    used.add(path.toLowerCase());
  }
  return state.nodes.map(node => {
    const fields = {
      ideasfera: 1, title: node.title, type: node.type, color: node.color, icon: node.icon, tags: node.tags || [],
      parent: paths.get(node.parentId) || '', x: node.x ?? null, y: node.y ?? null,
    };
    const front = Object.entries(fields).filter(([, value]) => value !== undefined).map(([key, value]) => key + ': ' + JSON.stringify(value)).join('\n');
    const linked = [...new Set(state.edges.flatMap(edge => edge.from === node.id ? [edge.to] : edge.to === node.id ? [edge.from] : []))];
    if (node.parentId) linked.push(node.parentId);
    for (const item of state.nodes) if (item.parentId === node.id) linked.push(item.id);
    const links = [...new Set(linked)].filter(id => paths.has(id)).map(id => '- [[' + paths.get(id) + ']]');
    const body = ['---', front, '---', '', '# ' + node.title.replace(/\r?\n/g, ' '), '', node.description || ''];
    if (links.length) body.push('', '<!-- ideasfera-links -->', '## ' + t('links'), '', ...links);
    return [paths.get(node.id) + '.md', body.join('\n') + '\n'];
  });
}

export function exportMarkdown(state) {
  const blob = zip(markdownFiles(state));
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = t('archiveName');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
