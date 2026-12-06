import {
  state,
  setSyncStatus,
  mergeDatasets,
  applyImportedSnapshot,
  getEntriesForBook
} from './store.js';
import {
  BOOK_FORMATS,
  BOOK_STATUSES,
  BOOK_TYPES,
  ENTRY_TYPES,
  RATING_DIMENSIONS,
  csvCell,
  downloadFile,
  formatDate,
  formatSeriesLabel,
  slugify,
  todayISO
} from './utils.js';

const SYNC_CONFIG_KEY = 'folio_gist_sync_v1';
const LAST_BACKUP_KEY = 'folio_last_backup_v1';
const GIST_FILENAME = 'folio-biblioteca.json';

export function getLastBackupAt() {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY) || null;
  } catch {
    return null;
  }
}

function recordBackupTimestamp() {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString());
  } catch {
    // ignore storage errors
  }
}

let autoSyncTimer = null;

export function getSyncConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return { token: '', gistId: '', autoSync: true, lastSyncedAt: null };
    return { token: '', gistId: '', autoSync: true, lastSyncedAt: null, ...JSON.parse(raw) };
  } catch {
    return { token: '', gistId: '', autoSync: true, lastSyncedAt: null };
  }
}

export function saveSyncConfig(cfg) {
  const next = { ...getSyncConfig(), ...cfg };
  localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(next));
  refreshSyncIndicator();
  return next;
}

export function clearSyncConfig() {
  localStorage.removeItem(SYNC_CONFIG_KEY);
  refreshSyncIndicator();
}

export function isSyncConfigured() {
  const cfg = getSyncConfig();
  return Boolean(cfg.token && cfg.token.trim());
}

export function refreshSyncIndicator() {
  const cfg = getSyncConfig();
  if (!cfg.token) {
    setSyncStatus({ state: 'unconfigured', message: 'Solo local (sin nube)', lastSyncedAt: null });
  } else if (cfg.lastSyncedAt) {
    setSyncStatus({ state: 'synced', message: 'Sincronizado', lastSyncedAt: cfg.lastSyncedAt });
  } else {
    setSyncStatus({ state: 'idle', message: 'Gist conectado', lastSyncedAt: null });
  }
}

export function buildExportSnapshot() {
  return {
    app: 'Folio',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    books: state.books,
    entries: state.entries,
    tombstones: state.tombstones,
    prefs: state.prefs
  };
}

export function scheduleAutoSync() {
  const cfg = getSyncConfig();
  if (!cfg.token || !cfg.autoSync) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(() => {
    syncWithGist({ silent: true });
  }, 2400);
}

/**
 * Bidirectional sync with Private GitHub Gist:
 * 1. If no gistId yet, creates a new private Gist.
 * 2. Otherwise fetches remote JSON, merges by updatedAt + tombstones, writes merged locally, and pushes back.
 */
export async function syncWithGist({ silent = false } = {}) {
  const cfg = getSyncConfig();
  if (!cfg.token || !cfg.token.trim()) {
    setSyncStatus({ state: 'unconfigured', message: 'Solo local' });
    return { ok: false, error: 'Configura tu token de GitHub primero.' };
  }

  if (!navigator.onLine) {
    setSyncStatus({ state: 'idle', message: 'Sin conexión (cambios locales)' });
    return { ok: false, error: 'Sin conexión a internet.' };
  }

  setSyncStatus({ state: 'syncing', message: 'Sincronizando…' });
  const headers = {
    Authorization: `Bearer ${cfg.token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json'
  };

  try {
    let gistId = (cfg.gistId || '').trim();

    if (!gistId) {
      // Create new private Gist
      const payload = buildExportSnapshot();
      const res = await fetch('https://api.github.com/gists', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          description: 'Folio — Biblioteca personal y diario de lectura (privado)',
          public: false,
          files: {
            [GIST_FILENAME]: { content: JSON.stringify(payload, null, 2) }
          }
        })
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `Error HTTP ${res.status}`);
      }
      const created = await res.json();
      gistId = created.id;
      const now = new Date().toISOString();
      saveSyncConfig({ gistId, lastSyncedAt: now });
      setSyncStatus({ state: 'synced', message: 'Sincronizado', lastSyncedAt: now });
      return { ok: true, gistId, created: true };
    }

    // Fetch existing Gist
    const getRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, { headers });
    if (!getRes.ok) {
      const errBody = await getRes.json().catch(() => ({}));
      throw new Error(errBody.message || `No se pudo leer el Gist (${getRes.status})`);
    }
    const gistData = await getRes.json();
    const fileObj = gistData.files?.[GIST_FILENAME] || Object.values(gistData.files || {})[0];
    let remoteSnapshot = { books: [], entries: [], tombstones: { books: {}, entries: {} } };

    if (fileObj) {
      let rawText = fileObj.content;
      if (fileObj.truncated && fileObj.raw_url) {
        const rawRes = await fetch(fileObj.raw_url);
        rawText = await rawRes.text();
      }
      if (rawText && rawText.trim()) {
        const parsed = JSON.parse(rawText);
        if (parsed && (Array.isArray(parsed.books) || Array.isArray(parsed.entries))) {
          remoteSnapshot = parsed;
        }
      }
    }

    // Merge local + remote
    const merged = mergeDatasets(
      { books: state.books, entries: state.entries, tombstones: state.tombstones },
      remoteSnapshot
    );

    await applyImportedSnapshot(merged, 'replace');

    // Push merged snapshot back to Gist
    const updatedPayload = {
      app: 'Folio',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      books: merged.books,
      entries: merged.entries,
      tombstones: merged.tombstones
    };

    const patchRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: { content: JSON.stringify(updatedPayload, null, 2) }
        }
      })
    });

    if (!patchRes.ok) {
      const errBody = await patchRes.json().catch(() => ({}));
      throw new Error(errBody.message || `Error al guardar Gist (${patchRes.status})`);
    }

    const now = new Date().toISOString();
    saveSyncConfig({ lastSyncedAt: now });
    setSyncStatus({ state: 'synced', message: 'Sincronizado', lastSyncedAt: now });
    return { ok: true, gistId, books: merged.books.length, entries: merged.entries.length };
  } catch (err) {
    setSyncStatus({ state: 'error', message: 'Error de sync' });
    if (!silent) console.error('[Folio Sync]', err);
    return { ok: false, error: err.message || 'Error de conexión con GitHub.' };
  }
}

/* ============ EXPORT & IMPORT (JSON / CSV / MARKDOWN) ============ */

export function exportFullJSON() {
  const snap = buildExportSnapshot();
  downloadFile(
    `folio-backup-${todayISO()}.json`,
    JSON.stringify(snap, null, 2),
    'application/json;charset=utf-8'
  );
  recordBackupTimestamp();
}

export function exportLibraryCSV() {
  const headers = [
    'Título', 'Autor', 'Tipo', 'Estado', 'Formato', 'Saga', 'Entrega',
    'Género', 'Etiquetas', 'Páginas', 'Página actual', 'Relecturas',
    'Fecha inicio', 'Fecha fin', 'Nota global (/10)', 'Lo que me llevo'
  ];
  const rows = state.books.map((b) => [
    b.title,
    b.author,
    BOOK_TYPES[b.type]?.label || b.type,
    BOOK_STATUSES[b.status]?.label || b.status,
    BOOK_FORMATS[b.format]?.label || b.format,
    b.series || '',
    b.seriesOrder ?? '',
    b.genre || '',
    (b.tags || []).join(' | '),
    b.totalPages || 0,
    b.currentPage || 0,
    b.rereads || 0,
    b.startDate || '',
    b.endDate || '',
    b.ratingOverall ?? '',
    b.closure?.takeaway || ''
  ].map(csvCell).join(','));

  const bom = '\uFEFF';
  downloadFile(`folio-biblioteca-${todayISO()}.csv`, bom + [headers.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8');
}

export function exportEntriesCSV() {
  const bookMap = new Map(state.books.map((b) => [b.id, b]));
  const headers = ['Libro', 'Autor', 'Tipo', 'Página', 'Capítulo', 'Etiquetas', 'Spoiler', 'Estado Acción', 'Fecha', 'Contenido'];
  const rows = state.entries.map((e) => {
    const b = bookMap.get(e.bookId);
    return [
      b?.title || '',
      b?.author || '',
      ENTRY_TYPES[e.type]?.label || e.type,
      e.page ?? '',
      e.chapter || '',
      (e.tags || []).map((t) => `#${t}`).join(' '),
      e.isSpoiler ? 'Sí' : 'No',
      e.type === 'accion' ? (e.actionStatus || 'pendiente') : '',
      (e.createdAt || '').slice(0, 10),
      e.content || ''
    ].map(csvCell).join(',');
  });

  const bom = '\uFEFF';
  downloadFile(`folio-notas-y-citas-${todayISO()}.csv`, bom + [headers.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8');
}

export function exportBookMarkdown(book) {
  const entries = getEntriesForBook(book.id);
  const lines = [];
  lines.push(`# ${book.title}`);
  lines.push(`**Autor:** ${book.author || 'Desconocido'}`);
  if (book.series) lines.push(`**Saga:** ${formatSeriesLabel(book)}`);
  lines.push(`**Tipo:** ${BOOK_TYPES[book.type]?.label || book.type} · **Formato:** ${BOOK_FORMATS[book.format]?.label || book.format} · **Estado:** ${BOOK_STATUSES[book.status]?.label || book.status}`);
  if (book.genre) lines.push(`**Género:** ${book.genre}`);
  if (book.tags?.length) lines.push(`**Etiquetas:** ${book.tags.join(', ')}`);
  if (book.totalPages) lines.push(`**Páginas:** ${book.currentPage || 0} / ${book.totalPages}`);
  if (book.rereads) lines.push(`**Relecturas:** ${book.rereads}`);
  if (book.startDate || book.endDate) {
    lines.push(`**Fechas:** ${book.startDate ? formatDate(book.startDate) : '—'} → ${book.endDate ? formatDate(book.endDate) : 'en curso'}`);
  }
  if (book.ratingOverall !== null && book.ratingOverall !== undefined && book.ratingOverall !== '') {
    lines.push(`**Valoración global:** ${book.ratingOverall} / 10`);
  }
  lines.push('');

  // Dimension ratings
  const dims = RATING_DIMENSIONS[book.type] || RATING_DIMENSIONS.ficcion;
  const filledDims = dims.filter((d) => book.ratingDimensions?.[d.key] !== undefined && book.ratingDimensions?.[d.key] !== null && book.ratingDimensions?.[d.key] !== '');
  if (filledDims.length) {
    lines.push('## Valoración por dimensiones');
    for (const d of filledDims) {
      lines.push(`- **${d.label}:** ${book.ratingDimensions[d.key]}/10`);
    }
    lines.push('');
  }

  // Closure / Lo que me llevo
  const cl = book.closure || {};
  if (cl.takeaway || cl.learned || cl.changedMind || cl.memory || cl.favCharacter || cl.favScene || cl.favQuote) {
    lines.push('## Cierre — Lo que me llevo');
    if (cl.takeaway) lines.push(cl.takeaway, '');
    if (cl.learned) lines.push(`- **Qué he aprendido:** ${cl.learned}`);
    if (cl.changedMind) lines.push(`- **Qué opinión me ha cambiado:** ${cl.changedMind}`);
    if (cl.memory) lines.push(`- **Qué recuerdo me llevo:** ${cl.memory}`);
    if (cl.favCharacter) lines.push(`- **Personaje / referente favorito:** ${cl.favCharacter}`);
    if (cl.favScene) lines.push(`- **Escena / capítulo favorito:** ${cl.favScene}`);
    if (cl.favQuote) lines.push(`- **Frase favorita:** *«${cl.favQuote}»*`);
    lines.push('');
  }

  // World notes / Key ideas
  const wn = book.worldNotes || {};
  if (book.type === 'ficcion' && (wn.characters || wn.setting || wn.plot)) {
    lines.push('## Universo y Trama');
    if (wn.characters) lines.push('### Personajes', wn.characters, '');
    if (wn.setting) lines.push('### Ambientación', wn.setting, '');
    if (wn.plot) lines.push('### Trama y temas', wn.plot, '');
  } else if (book.type === 'no_ficcion' && wn.keyIdeas) {
    lines.push('## Ideas clave', wn.keyIdeas, '');
  }

  // Entries grouped cleanly
  if (entries.length) {
    lines.push('## Diario de lectura y Citas');
    const ordered = [...entries].sort((a, b) => (Number(a.page) || 999999) - (Number(b.page) || 999999));
    for (const e of ordered) {
      const typeLabel = ENTRY_TYPES[e.type]?.label || e.type;
      const loc = [e.page ? `p. ${e.page}` : '', e.chapter || ''].filter(Boolean).join(' · ');
      const tags = (e.tags || []).map((t) => `#${t}`).join(' ');
      const header = `### ${typeLabel}${loc ? ` (${loc})` : ''}${e.isSpoiler ? ' [SPOILER]' : ''}`;
      lines.push(header);
      if (e.type === 'cita') {
        lines.push(`> ${e.content.replace(/\n/g, '\n> ')}`);
      } else {
        lines.push(e.content);
      }
      if (e.type === 'accion') lines.push(`*Estado:* ${e.actionStatus || 'pendiente'}`);
      if (tags) lines.push(`*Etiquetas:* ${tags}`);
      if (e.reflections?.length) {
        for (const r of e.reflections) {
          lines.push(`- *Re-reflexión (${r.date}):* ${r.text}`);
        }
      }
      lines.push('');
    }
  }

  downloadFile(`${slugify(book.title)}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
}
