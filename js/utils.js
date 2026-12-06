export const BOOK_STATUSES = {
  reading: { id: 'reading', label: 'Leyendo ahora', short: 'Leyendo' },
  queue: { id: 'queue', label: 'Próximas lecturas', short: 'Cola' },
  finished: { id: 'finished', label: 'Leídos', short: 'Leídos' },
  paused: { id: 'paused', label: 'Pausados / Abandonados', short: 'Pausados' }
};

export const BOOK_FORMATS = {
  fisico: { id: 'fisico', label: 'Físico' },
  digital: { id: 'digital', label: 'Digital' },
  audiolibro: { id: 'audiolibro', label: 'Audiolibro' }
};

export const BOOK_TYPES = {
  ficcion: { id: 'ficcion', label: 'Ficción' },
  no_ficcion: { id: 'no_ficcion', label: 'No-ficción' }
};

export const BOOK_GENRES = {
  ficcion: [
    'Novela',
    'Histórica',
    'Fantasía',
    'Ciencia ficción',
    'Thriller / Misterio',
    'Clásicos',
    'Romántica',
    'Terror',
    'Relatos',
    'Poesía',
    'Cómic / Novela gráfica'
  ],
  no_ficcion: [
    'Ensayo',
    'Filosofía',
    'Psicología',
    'Historia',
    'Biografía / Memorias',
    'Ciencia / Divulgación',
    'Productividad / Hábitos',
    'Negocios / Economía',
    'Arte / Cultura',
    'Viajes'
  ]
};

export const ALL_PRESET_GENRES = [...BOOK_GENRES.ficcion, ...BOOK_GENRES.no_ficcion];

export const ENTRY_TYPES = {
  reflexion: { id: 'reflexion', label: 'Reflexión', placeholder: 'Escribe tu pensamiento, idea o conexión con el texto...' },
  cita: { id: 'cita', label: 'Cita', placeholder: '«Copia o dicta aquí el pasaje exacto que quieres conservar...»' },
  personaje: { id: 'personaje', label: 'Personaje', placeholder: 'Rasgos, evolución, motivaciones o contradicciones de este personaje...' },
  momento: { id: 'momento', label: 'Momento clave', placeholder: 'Describe la escena, giro o punto de inflexión...' },
  teoria: { id: 'teoria', label: 'Teoría', placeholder: 'Hipótesis, simbolismo, pistas o predicción sobre lo que ocurrirá...' },
  accion: { id: 'accion', label: 'Aprendizaje / Acción', placeholder: '¿Qué principio concreto o experimento quieres llevar a la práctica?' },
  pregunta: { id: 'pregunta', label: 'Pregunta', placeholder: '¿Qué pregunta abierta o reto personal te deja este pasaje?' }
};

export const ACTION_STATES = {
  pendiente: { id: 'pendiente', label: 'Pendiente' },
  en_practica: { id: 'en_practica', label: 'En práctica' },
  integrada: { id: 'integrada', label: 'Integrada' }
};

export const RATING_DIMENSIONS = {
  ficcion: [
    { key: 'historia', label: 'Historia / Argumento' },
    { key: 'personajes', label: 'Personajes' },
    { key: 'ritmo', label: 'Ritmo' },
    { key: 'ambientacion', label: 'Ambientación' },
    { key: 'profundidad', label: 'Profundidad / Reflexión' },
    { key: 'estilo', label: 'Estilo' },
    { key: 'experiencia', label: 'Experiencia personal' }
  ],
  no_ficcion: [
    { key: 'ideas', label: 'Ideas / Tesis' },
    { key: 'estructura', label: 'Estructura / Claridad' },
    { key: 'ritmo', label: 'Ritmo' },
    { key: 'rigor', label: 'Rigor / Ejemplos' },
    { key: 'profundidad', label: 'Profundidad / Reflexión' },
    { key: 'aplicabilidad', label: 'Aplicabilidad práctica' },
    { key: 'experiencia', label: 'Experiencia personal' }
  ]
};

export const XP_LEVELS = [
  { level: 1, title: 'Lector Curioso', minXp: 0 },
  { level: 2, title: 'Buscador de Márgenes', minXp: 350 },
  { level: 3, title: 'Subrayador Atento', minXp: 900 },
  { level: 4, title: 'Coleccionista de Citas', minXp: 1700 },
  { level: 5, title: 'Cartógrafo de Ideas', minXp: 2800 },
  { level: 6, title: 'Artesano del Folio', minXp: 4200 },
  { level: 7, title: 'Alquimista de Lecturas', minXp: 6000 },
  { level: 8, title: 'Guardián del Archivo', minXp: 8300 },
  { level: 9, title: 'Erudito Nocturno', minXp: 11200 },
  { level: 10, title: 'Maestro Bibliotecario', minXp: 15000 }
];

export const MONTHS_SHORT = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function uid(prefix = 'id') {
  if (crypto && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const str = iso.length === 10 ? `${iso}T12:00:00` : iso;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatRelativeDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffDays = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (diffDays <= 0) return 'hoy';
  if (diffDays === 1) return 'ayer';
  if (diffDays < 7) return `hace ${diffDays} días`;
  if (diffDays < 30) return `hace ${Math.floor(diffDays / 7)} sem.`;
  return formatDate(iso);
}

export function formatMinutes(totalMin) {
  const m = Math.round(Number(totalMin) || 0);
  if (m <= 0) return '0 min';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} min`;
  if (rem === 0) return `${h} h`;
  return `${h} h ${rem} m`;
}

export function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseTagsInput(raw, withHash = false) {
  if (!raw) return [];
  const items = String(raw)
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => s.replace(/^#+/, '').trim())
    .filter(Boolean);
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(withHash ? item : item);
    }
  }
  return out;
}

export function calcProgressPercent(book) {
  const total = Number(book.totalPages) || 0;
  const cur = Number(book.currentPage) || 0;
  if (book.status === 'finished') return 100;
  if (total <= 0) return Math.max(0, Math.min(100, Number(book.progressPercent) || 0));
  return Math.max(0, Math.min(100, Math.round((cur / total) * 100)));
}

export function formatSeriesLabel(book) {
  if (!book.series) return '';
  return book.seriesOrder !== '' && book.seriesOrder !== null && book.seriesOrder !== undefined
    ? `${book.series} #${book.seriesOrder}`
    : book.series;
}

const COVER_PALETTES = [
  ['#25232b', '#17151c', '#d99b52'],
  ['#1d2729', '#13191b', '#86b2a6'],
  ['#2a2024', '#1a1316', '#cf909d'],
  ['#24261f', '#171814', '#b7b377'],
  ['#1f232e', '#141720', '#8fa7cc'],
  ['#2c221b', '#1b1511', '#d1986c'],
  ['#231f2a', '#16131c', '#ac97c9'],
  ['#202824', '#141916', '#83b08f']
];

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function renderBookCover(book, sizeClass = '') {
  const cls = `book-cover ${sizeClass}`.trim();
  const palette = COVER_PALETTES[hashString(`${book.title || ''}|${book.author || ''}`) % COVER_PALETTES.length];
  const typoHTML = `
    <div class="typo-cover" style="background: linear-gradient(155deg, ${palette[0]} 0%, ${palette[1]} 100%); border-top: 2px solid ${palette[2]}55;">
      <div class="typo-cover-title">${escapeHTML(book.title || 'Sin título')}</div>
      <div class="typo-cover-author" style="color:${palette[2]}cc;">${escapeHTML(book.author || '')}</div>
    </div>
  `;
  if (book.coverUrl && book.coverUrl.trim()) {
    return `
      <div class="${cls}">
        ${typoHTML}
        <img src="${escapeHTML(book.coverUrl.trim())}" alt="${escapeHTML(book.title)}" loading="lazy" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" onerror="this.remove()" />
      </div>
    `;
  }
  return `<div class="${cls}">${typoHTML}</div>`;
}

export function csvCell(value) {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  if (/[",;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadFile(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 150);
}

export function slugify(str) {
  return String(str || 'libro')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'libro';
}
