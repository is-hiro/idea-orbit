const icons = {
  orbit:'<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-27 12 12)"/><circle cx="20" cy="7" r="1" fill="currentColor"/>',
  network:'<circle cx="12" cy="5" r="2"/><circle cx="5" cy="17" r="2"/><circle cx="19" cy="17" r="2"/><path d="m11 7-5 8m7-8 5 8M7 17h10"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers:'<path d="m12 2 10 5-10 5L2 7l10-5ZM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  circleHelp:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01"/>',
  panel:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  zap:'<path d="m13 2-8 12h6l-1 8 9-12h-7l1-8Z"/>',
  camera:'<rect x="3" y="6" width="18" height="13" rx="2"/><path d="m7 6 1-3h8l1 3"/><circle cx="12" cy="12.5" r="3"/>',
  book:'<path d="M12 6C9 3 6 3 3 4v15c4-1 6 0 9 2 3-2 5-3 9-2V4c-3-1-6-1-9 2v15"/>',
  bulb:'<path d="M8 15a6 6 0 1 1 8 0l-1 3H9l-1-3Zm2 6h4"/>',
  palette:'<path d="M12 3a9 9 0 0 0 0 18h1a2 2 0 0 0 1-4c-1-1 0-3 2-3h2a3 3 0 0 0 3-3 9 9 0 0 0-9-8Z"/><path d="M7 11h.01M9 7h.01M14 7h.01M17 10h.01"/>',
  compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2 6-6 2 2-6 6-2Z"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  sparkles:'<path d="M12 3c0 5 2 7 7 7-5 0-7 2-7 7 0-5-2-7-7-7 5 0 7-2 7-7Zm6 12v6m-3-3h6M5 2v4M3 4h4"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  file:'<path d="M7 3h7l4 4v14H7zM14 3v5h4M10 13h5m-5 4h5"/>',
  close:'<path d="m6 6 12 12M18 6 6 18"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  link:'<path d="m10 13 4-4m-6 5-2 2a3 3 0 0 0 4 4l4-4a3 3 0 0 0 0-4m2-2 2-2a3 3 0 0 0-4-4l-4 4a3 3 0 0 0 0 4"/>',
  mouse:'<path d="M4 3l15 10-7 1-4 6-4-17Z"/>',
  hand:'<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v4c0 5-2 8-6 8h-2c-2 0-3-1-4-2l-4-5c-1-2 1-4 3-2l1 1Z"/>',
  expand:'<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload:'<path d="M12 15V3m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  external:'<path d="M13 4h7v7m0-7-9 9M9 6H5v14h14v-5"/>',
  menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  trash:'<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>',
  folder:'<path d="M3 6h7l2 2h9v12H3z"/>',
  star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  flag:'<path d="M5 21V4m0 1c5-4 9 4 14 0v11c-5 4-9-4-14 0"/>',
  music:'<path d="M9 18V5l11-2v13M9 9l11-2"/><ellipse cx="6" cy="18" rx="3" ry="2"/><ellipse cx="17" cy="16" rx="3" ry="2"/>',
  code:'<path d="m8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16"/>',
  heart:'<path d="M20.5 5.6a5.2 5.2 0 0 0-7.4 0L12 6.7l-1.1-1.1a5.2 5.2 0 1 0-7.4 7.4l1.1 1.1 7.4 7.4 8.5-8.5a5.2 5.2 0 0 0 0-7.4Z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};

export const nodeIcons = [
  'orbit', 'bulb', 'sparkles', 'star', 'flag', 'target', 'check', 'list',
  'file', 'folder', 'book', 'layers', 'palette', 'camera', 'music', 'code',
  'compass', 'globe', 'zap', 'network', 'link', 'grid', 'heart', 'clock',
];

export const isNodeIcon = name => nodeIcons.includes(name);

export function icon(name, size = 20) {
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">' + (icons[name] || icons.bulb) + '</svg>';
}

const items = [
  ['assistant', 'Личный ассистент', 'Помощник, который собирает идеи, напоминания и ежедневные задачи в одном месте.', 'idea', '#9b8cff', 'sparkles', 50, 49, null, ['продукт', 'автоматизация']],
  ['studio', 'Дизайн-студия', 'Портфолио, визуальные эксперименты и студийные проекты.', 'idea', '#ba85fa', 'palette', 26, 34],
  ['weekend', 'Гид выходного дня', 'Короткие маршруты для прогулок и спонтанных поездок.', 'idea', '#f1b878', 'compass', 73, 24],
  ['library', 'База знаний', 'Личная коллекция заметок и материалов о разработке.', 'idea', '#83dca5', 'book', 77, 58],
  ['frames', 'Фотоархив', 'Подборка кадров из поездок и идеи для новых серий.', 'idea', '#f282b1', 'camera', 26, 72],
  ['slow', 'Медленный интернет', 'Идеи для камерного цифрового пространства.', 'note', '#73d9db', 'globe', 58, 78],
  ['signal', 'Рассылка «Сигнал»', 'Еженедельная подборка идей и ссылок.', 'idea', '#80aaff', 'zap', 14, 53],
  ['assistant-plan', 'Сценарии продукта', 'Описать основные сценарии для первой версии.', 'plan', '#ba85fa', 'target', 24, 45, 'assistant'],
  ['assistant-task', 'Собрать прототип', 'Сделать интерактивный поток из трёх экранов.', 'task', '#f1b878', 'list', 73, 41, 'assistant'],
  ['assistant-done', 'Проверить спрос', 'Проведены интервью с будущими пользователями.', 'done', '#83dca5', 'check', 62, 76, 'assistant'],
];

export const seed = {
  nodes: items.map(([id, title, description, type, color, icon, x, y, parentId = null, tags = []]) =>
    ({ id, title, description, type, color, icon, x, y, parentId, tags })),
  edges: [['assistant','studio'],['assistant','library'],['assistant','slow'],['assistant','assistant-plan'],
    ['assistant','assistant-task'],['assistant','assistant-done'],['studio','signal'],['studio','frames'],
    ['weekend','library'],['library','slow'],['frames','slow']].map(([from, to]) => ({from, to})),
};
