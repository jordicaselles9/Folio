import * as db from './db.js';
import {
  XP_LEVELS,
  calcProgressPercent,
  todayISO,
  uid
} from './utils.js';

const listeners = new Set();
export const TRASH_TTL_MS = 48 * 3600 * 1000; // 48 hours

export const state = {
  books: [],
  entries: [],
  tombstones: { books: {}, entries: {} },
  trash: [],
  prefs: {
    echoesGenre: 'all'
  },
  loaded: false,
  currentEchoId: null,
  recentEchoIds: [],
  syncStatus: {
    state: 'idle', // idle | synced | syncing | error | unconfigured
    message: 'Solo local',
    lastSyncedAt: null
  }
};

let onMutationHook = null;

export function setOnMutationHook(fn) {
  onMutationHook = fn;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify(reason = 'data') {
  for (const fn of listeners) fn(state, reason);
}

export function setSyncStatus(patch) {
  state.syncStatus = { ...state.syncStatus, ...patch };
  notify('sync');
}

function dedupeStrings(arr) {
  const seen = new Set();
  const out = [];
  for (const raw of arr || []) {
    const val = String(raw ?? '').replace(/^#+/, '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(val);
    }
  }
  return out;
}

/**
 * Migrates legacy books ({ genres: [...] }) to ({ genre: '...', tags: [...] })
 * without losing any existing tags or altering updatedAt unnecessarily.
 */
export function migrateBookRecord(raw) {
  if (!raw || typeof raw !== 'object') return { book: raw, changed: false };
  let changed = false;
  const copy = { ...raw };

  if (copy.genre === undefined) {
    const legacy = Array.isArray(copy.genres) ? dedupeStrings(copy.genres) : [];
    copy.genre = legacy[0] || '';
    const existingTags = Array.isArray(copy.tags) ? copy.tags : [];
    copy.tags = dedupeStrings([...existingTags, ...legacy.slice(1)]);
    changed = true;
  } else {
    const cleanGenre = String(copy.genre || '').trim();
    if (cleanGenre !== copy.genre) {
      copy.genre = cleanGenre;
      changed = true;
    }
    const cleanTags = dedupeStrings(Array.isArray(copy.tags) ? copy.tags : []);
    if (!Array.isArray(copy.tags) || cleanTags.length !== copy.tags.length) {
      copy.tags = cleanTags;
      changed = true;
    }
  }

  if (Object.prototype.hasOwnProperty.call(copy, 'genres')) {
    delete copy.genres;
    changed = true;
  }

  return { book: copy, changed };
}

export async function initStore() {
  const [rawBooks, entries, tombstones, rawTrash, rawPrefs] = await Promise.all([
    db.getAll('books'),
    db.getAll('entries'),
    db.getMeta('tombstones', { books: {}, entries: {} }),
    db.getMeta('trash', []),
    db.getMeta('prefs', { echoesGenre: 'all' })
  ]);

  const migratedBooks = [];
  const toPersist = [];
  for (const b of rawBooks) {
    const { book, changed } = migrateBookRecord(b);
    migratedBooks.push(book);
    if (changed) toPersist.push(book);
  }
  if (toPersist.length) {
    await Promise.all(toPersist.map((b) => db.putRecord('books', b)));
  }

  // Auto-purge trash items older than 48 hours
  const nowMs = Date.now();
  const validTrash = Array.isArray(rawTrash)
    ? rawTrash.filter((item) => {
        if (!item || !item.trashId || !item.deletedAt) return false;
        const age = nowMs - new Date(item.deletedAt).getTime();
        return Number.isFinite(age) && age >= 0 && age <= TRASH_TTL_MS;
      })
    : [];
  if (Array.isArray(rawTrash) && validTrash.length !== rawTrash.length) {
    await db.setMeta('trash', validTrash);
  }

  state.books = migratedBooks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  state.entries = entries.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  state.tombstones = tombstones && tombstones.books ? tombstones : { books: {}, entries: {} };
  state.trash = validTrash.sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
  state.prefs = { echoesGenre: 'all', ...(rawPrefs && typeof rawPrefs === 'object' ? rawPrefs : {}) };
  state.loaded = true;
  notify();
}

export async function setEchoesGenre(genre) {
  const next = String(genre || 'all').trim() || 'all';
  state.prefs = { ...state.prefs, echoesGenre: next };
  state.currentEchoId = null;
  state.recentEchoIds = [];
  await db.setMeta('prefs', state.prefs);
  notify();
}

async function pushTrashItem(item) {
  const nowMs = Date.now();
  const cleaned = (state.trash || []).filter((x) => {
    const age = nowMs - new Date(x.deletedAt).getTime();
    return Number.isFinite(age) && age <= TRASH_TTL_MS;
  });
  state.trash = [item, ...cleaned];
  await db.setMeta('trash', state.trash);
  return item;
}

export async function restoreFromTrash(trashId) {
  const item = state.trash.find((x) => x.trashId === trashId);
  if (!item) return { ok: false, error: 'Elemento no encontrado en la papelera.' };

  if (item.kind === 'book') {
    const book = migrateBookRecord(item.data.book).book;
    const restoredEntries = Array.isArray(item.data.entries) ? item.data.entries : [];
    await db.putRecord('books', book);
    delete state.tombstones.books[book.id];
    for (const e of restoredEntries) {
      await db.putRecord('entries', e);
      delete state.tombstones.entries[e.id];
    }
    await db.setMeta('tombstones', state.tombstones);
    state.books = [book, ...state.books.filter((b) => b.id !== book.id)]
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    const restoredIds = new Set(restoredEntries.map((e) => e.id));
    state.entries = [...restoredEntries, ...state.entries.filter((e) => !restoredIds.has(e.id))]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } else if (item.kind === 'entry') {
    const entry = item.data.entry;
    if (!state.books.some((b) => b.id === entry.bookId)) {
      return { ok: false, error: 'El libro de esta nota también está eliminado. Restaura primero el libro.' };
    }
    await db.putRecord('entries', entry);
    delete state.tombstones.entries[entry.id];
    await db.setMeta('tombstones', state.tombstones);
    state.entries = [entry, ...state.entries.filter((e) => e.id !== entry.id)]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } else if (item.kind === 'session') {
    const { bookId, session } = item.data;
    const book = state.books.find((b) => b.id === bookId);
    if (!book) {
      return { ok: false, error: 'El libro de esta sesión está eliminado. Restaura primero el libro.' };
    }
    const existing = Array.isArray(book.sessions) ? book.sessions : [];
    const nextSessions = [...existing.filter((s) => s.id !== session.id), session];
    const updated = { ...book, sessions: nextSessions, updatedAt: new Date().toISOString() };
    await db.putRecord('books', updated);
    state.books = state.books.map((b) => (b.id === updated.id ? updated : b));
  }

  state.trash = state.trash.filter((x) => x.trashId !== trashId);
  await db.setMeta('trash', state.trash);
  triggerMutation();
  return { ok: true, item };
}

export async function removeTrashItem(trashId) {
  state.trash = state.trash.filter((x) => x.trashId !== trashId);
  await db.setMeta('trash', state.trash);
  notify();
}

export async function emptyTrash() {
  state.trash = [];
  await db.setMeta('trash', []);
  notify();
}

function triggerMutation() {
  notify();
  if (onMutationHook) onMutationHook();
}

/* ============ BOOK CRUD ============ */

export function normalizeBook(data, existing = null) {
  const now = new Date().toISOString();
  const cleanData = Object.fromEntries(
    Object.entries(data || {}).filter(([, v]) => v !== undefined)
  );
  const base = existing ? migrateBookRecord(existing).book : {
    id: uid('bk'),
    title: '',
    author: '',
    coverUrl: '',
    type: 'ficcion',
    status: 'reading',
    format: 'fisico',
    genre: '',
    tags: [],
    series: '',
    seriesOrder: '',
    totalPages: 0,
    currentPage: 0,
    progressPercent: 0,
    rereads: 0,
    startDate: '',
    endDate: '',
    priority: 'media',
    queueReason: '',
    pauseReason: '',
    ratingOverall: null,
    ratingDimensions: {},
    worldNotes: {},
    closure: {},
    sessions: [],
    createdAt: now,
    updatedAt: now
  };

  const merged = {
    ...base,
    ...cleanData,
    id: existing?.id || cleanData.id || base.id || uid('bk'),
    genre: String(cleanData.genre ?? base.genre ?? '').trim(),
    tags: dedupeStrings(Array.isArray(cleanData.tags) ? cleanData.tags : base.tags),
    totalPages: Math.max(0, Number(cleanData.totalPages ?? base.totalPages) || 0),
    currentPage: Math.max(0, Number(cleanData.currentPage ?? base.currentPage) || 0),
    rereads: Math.max(0, Number(cleanData.rereads ?? base.rereads) || 0),
    updatedAt: now
  };
  delete merged.genres;

  if (merged.totalPages > 0 && merged.currentPage > merged.totalPages) {
    merged.currentPage = merged.totalPages;
  }

  if (merged.status === 'reading' && !merged.startDate) {
    merged.startDate = todayISO();
  }
  if (merged.status === 'finished') {
    if (!merged.endDate) merged.endDate = todayISO();
    if (merged.totalPages > 0) merged.currentPage = merged.totalPages;
    merged.progressPercent = 100;
  } else if (merged.totalPages > 0) {
    merged.progressPercent = Math.round((merged.currentPage / merged.totalPages) * 100);
  }

  return merged;
}

export async function saveBook(data, { silent = false } = {}) {
  const existing = data.id ? state.books.find((b) => b.id === data.id) : null;
  const book = normalizeBook(data, existing);
  await db.putRecord('books', book);
  if (state.tombstones.books[book.id]) {
    delete state.tombstones.books[book.id];
    await db.setMeta('tombstones', state.tombstones);
  }
  if (existing) {
    state.books = state.books.map((b) => (b.id === book.id ? book : b));
  } else {
    state.books = [book, ...state.books];
  }
  if (silent) {
    notify('silent');
    if (onMutationHook) onMutationHook();
  } else {
    triggerMutation();
  }
  return book;
}

export async function deleteBook(bookId) {
  const book = state.books.find((b) => b.id === bookId);
  if (!book) return null;
  const now = new Date().toISOString();
  const bookEntries = state.entries.filter((e) => e.bookId === bookId);

  const trashItem = await pushTrashItem({
    trashId: uid('tr'),
    kind: 'book',
    deletedAt: now,
    label: book.title || 'Libro sin título',
    detail: `Libro${bookEntries.length ? ` + ${bookEntries.length} ${bookEntries.length === 1 ? 'nota' : 'notas'}` : ''}`,
    data: { book, entries: bookEntries }
  });

  await db.deleteRecord('books', bookId);
  for (const e of bookEntries) {
    await db.deleteRecord('entries', e.id);
    state.tombstones.entries[e.id] = now;
  }
  state.tombstones.books[bookId] = now;
  await db.setMeta('tombstones', state.tombstones);

  state.books = state.books.filter((b) => b.id !== bookId);
  state.entries = state.entries.filter((e) => e.bookId !== bookId);
  if (state.currentEchoId && bookEntries.some((e) => e.id === state.currentEchoId)) {
    state.currentEchoId = null;
  }
  triggerMutation();
  return trashItem;
}

export async function updateBookProgress(bookId, { currentPage, progressPercent, durationMinutes = 0, date = todayISO(), markFinished = false }) {
  const book = state.books.find((b) => b.id === bookId);
  if (!book) return null;

  const prevPage = Number(book.currentPage) || 0;
  const total = Number(book.totalPages) || 0;
  let nextPage = prevPage;
  let nextPercent = Number(book.progressPercent) || 0;

  if (total > 0) {
    if (currentPage !== undefined && currentPage !== null && currentPage !== '') {
      nextPage = Math.max(0, Math.min(total, Math.round(Number(currentPage) || 0)));
      nextPercent = Math.round((nextPage / total) * 100);
    } else if (progressPercent !== undefined && progressPercent !== null && progressPercent !== '') {
      nextPercent = Math.max(0, Math.min(100, Math.round(Number(progressPercent) || 0)));
      nextPage = Math.round((nextPercent / 100) * total);
    }
  } else if (progressPercent !== undefined && progressPercent !== null && progressPercent !== '') {
    nextPercent = Math.max(0, Math.min(100, Math.round(Number(progressPercent) || 0)));
  }

  const pagesRead = Math.max(0, nextPage - prevPage);
  const mins = Math.max(0, Math.round(Number(durationMinutes) || 0));
  const sessions = Array.isArray(book.sessions) ? [...book.sessions] : [];

  if (pagesRead > 0 || mins > 0) {
    sessions.push({
      id: uid('ses'),
      date: date || todayISO(),
      startPage: prevPage,
      endPage: nextPage,
      pagesRead,
      durationMinutes: mins
    });
  }

  const isDone = markFinished || (total > 0 && nextPage >= total) || nextPercent >= 100;
  const patch = {
    id: book.id,
    currentPage: isDone && total > 0 ? total : nextPage,
    progressPercent: isDone ? 100 : nextPercent,
    sessions
  };

  if (isDone && book.status !== 'finished') {
    patch.status = 'finished';
    patch.endDate = date || todayISO();
  } else if (book.status === 'queue' && (nextPage > 0 || nextPercent > 0)) {
    patch.status = 'reading';
    if (!book.startDate) patch.startDate = date || todayISO();
  }

  return saveBook(patch);
}

export async function deleteSession(bookId, sessionId) {
  const book = state.books.find((b) => b.id === bookId);
  if (!book) return null;
  const session = (book.sessions || []).find((s) => s.id === sessionId);
  if (!session) return null;

  const parts = [];
  if (session.pagesRead > 0) parts.push(`+${session.pagesRead} pág.`);
  if (session.durationMinutes > 0) parts.push(`${session.durationMinutes} min`);
  const trashItem = await pushTrashItem({
    trashId: uid('tr'),
    kind: 'session',
    deletedAt: new Date().toISOString(),
    label: parts.join(' · ') || 'Sesión de lectura',
    detail: `Sesión · ${book.title}`,
    data: { bookId, session }
  });

  const sessions = (book.sessions || []).filter((s) => s.id !== sessionId);
  await saveBook({ id: book.id, sessions });
  return trashItem;
}

/* ============ ENTRY CRUD ============ */

export async function saveEntry(data) {
  const now = new Date().toISOString();
  const cleanData = Object.fromEntries(
    Object.entries(data || {}).filter(([, v]) => v !== undefined)
  );
  const existing = cleanData.id ? state.entries.find((e) => e.id === cleanData.id) : null;
  const entry = existing
    ? {
        ...existing,
        ...cleanData,
        id: existing.id,
        page: Object.prototype.hasOwnProperty.call(cleanData, 'page')
          ? (cleanData.page === '' || cleanData.page === null ? '' : Number(cleanData.page))
          : existing.page,
        updatedAt: now
      }
    : {
        id: cleanData.id || uid('ent'),
        bookId: cleanData.bookId,
        type: cleanData.type || 'reflexion',
        content: cleanData.content || '',
        page: cleanData.page === '' || cleanData.page === null || cleanData.page === undefined ? '' : Number(cleanData.page),
        chapter: cleanData.chapter || '',
        tags: Array.isArray(cleanData.tags) ? cleanData.tags : [],
        isSpoiler: Boolean(cleanData.isSpoiler),
        actionStatus: cleanData.actionStatus || 'pendiente',
        reflections: Array.isArray(cleanData.reflections) ? cleanData.reflections : [],
        createdAt: now,
        updatedAt: now
      };

  await db.putRecord('entries', entry);
  if (state.tombstones.entries[entry.id]) {
    delete state.tombstones.entries[entry.id];
    await db.setMeta('tombstones', state.tombstones);
  }

  if (existing) {
    state.entries = state.entries.map((e) => (e.id === entry.id ? entry : e));
  } else {
    state.entries = [entry, ...state.entries];
  }

  // Touch book's updatedAt subtly so recently active books float up
  const book = state.books.find((b) => b.id === entry.bookId);
  if (book && entry.page !== '' && book.status === 'reading' && Number(entry.page) > (Number(book.currentPage) || 0)) {
    // Only update book's currentPage if user logged a note ahead of current page and within totalPages
    if (!book.totalPages || Number(entry.page) <= book.totalPages) {
      await saveBook({ id: book.id, currentPage: Number(entry.page) });
      return entry;
    }
  }

  triggerMutation();
  return entry;
}

export async function deleteEntry(entryId) {
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry) return null;
  const book = state.books.find((b) => b.id === entry.bookId);
  const now = new Date().toISOString();

  const snippet = (entry.content || '').replace(/\s+/g, ' ').trim();
  const trashItem = await pushTrashItem({
    trashId: uid('tr'),
    kind: 'entry',
    deletedAt: now,
    label: snippet.length > 68 ? `${snippet.slice(0, 68)}…` : (snippet || 'Nota sin texto'),
    detail: `Apunte · ${book?.title || 'Libro'}`,
    data: { entry }
  });

  await db.deleteRecord('entries', entryId);
  state.tombstones.entries[entryId] = now;
  await db.setMeta('tombstones', state.tombstones);
  state.entries = state.entries.filter((e) => e.id !== entryId);
  if (state.currentEchoId === entryId) state.currentEchoId = null;
  triggerMutation();
  return trashItem;
}

export async function addEntryReflection(entryId, text) {
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry || !text.trim()) return null;
  const reflections = [
    ...(entry.reflections || []),
    { id: uid('ref'), date: todayISO(), text: text.trim() }
  ];
  return saveEntry({ id: entry.id, reflections });
}

export async function cycleActionStatus(entryId) {
  const entry = state.entries.find((e) => e.id === entryId);
  if (!entry) return null;
  const order = ['pendiente', 'en_practica', 'integrada'];
  const next = order[(order.indexOf(entry.actionStatus || 'pendiente') + 1) % order.length];
  return saveEntry({ id: entry.id, actionStatus: next });
}

export function isSampleBook(book) {
  if (!book) return false;
  if (book.isSample === true) return true;
  // Backward-compatible detection for sample libraries loaded before v1.1
  const title = (book.title || '').trim();
  const author = (book.author || '').trim();
  if (title === 'Los pilares de la Tierra' && author === 'Ken Follett') {
    return book.closure?.favQuote === 'La belleza es una forma de esperanza que no necesita permiso para existir.';
  }
  if (title === 'Un mundo sin fin' && author === 'Ken Follett') {
    return (book.worldNotes?.plot || '').includes('secreto enterrado en el bosque');
  }
  if (title === 'Meditaciones' && author === 'Marco Aurelio') {
    return book.closure?.favScene === 'Libro IV — El refugio interior';
  }
  if (title === 'El hombre en busca de sentido' && author === 'Viktor E. Frankl') {
    return (book.queueReason || '').includes('subrayado en Marco Aurelio');
  }
  return false;
}

export function getSampleBooks() {
  return state.books.filter((b) => isSampleBook(b));
}

export async function clearSampleBooks() {
  const sampleBooks = getSampleBooks();
  if (!sampleBooks.length) return { removedBooks: 0, removedEntries: 0 };

  const sampleIds = new Set(sampleBooks.map((b) => b.id));
  const relatedEntries = state.entries.filter((e) => sampleIds.has(e.bookId));
  const now = new Date().toISOString();

  for (const b of sampleBooks) {
    await db.deleteRecord('books', b.id);
    state.tombstones.books[b.id] = now;
  }
  for (const e of relatedEntries) {
    await db.deleteRecord('entries', e.id);
    state.tombstones.entries[e.id] = now;
  }

  await db.setMeta('tombstones', state.tombstones);
  state.books = state.books.filter((b) => !sampleIds.has(b.id));
  state.entries = state.entries.filter((e) => !sampleIds.has(e.bookId));
  if (state.currentEchoId && relatedEntries.some((e) => e.id === state.currentEchoId)) {
    state.currentEchoId = null;
  }

  triggerMutation();
  return { removedBooks: sampleBooks.length, removedEntries: relatedEntries.length };
}

export async function loadSampleData() {
  const sample = db.createSampleLibrary();
  await db.replaceAllData({
    books: sample.books,
    entries: sample.entries,
    tombstones: { books: {}, entries: {} }
  });
  await initStore();
  if (onMutationHook) onMutationHook();
}

export async function applyImportedSnapshot(snapshot, mode = 'merge') {
  const incomingBooks = Array.isArray(snapshot.books)
    ? snapshot.books.map((b) => migrateBookRecord(b).book)
    : [];
  const incomingEntries = Array.isArray(snapshot.entries) ? snapshot.entries : [];
  const incomingTombs = snapshot.tombstones && snapshot.tombstones.books
    ? snapshot.tombstones
    : { books: {}, entries: {} };

  if (mode === 'replace') {
    await db.replaceAllData({
      books: incomingBooks,
      entries: incomingEntries,
      tombstones: incomingTombs
    });
    if (snapshot.prefs && typeof snapshot.prefs === 'object') {
      await db.setMeta('prefs', { echoesGenre: 'all', ...snapshot.prefs });
    }
    await initStore();
    return { books: incomingBooks.length, entries: incomingEntries.length };
  }

  // Smart timestamp-based merge
  const merged = mergeDatasets(
    { books: state.books, entries: state.entries, tombstones: state.tombstones },
    { books: incomingBooks, entries: incomingEntries, tombstones: incomingTombs }
  );

  await db.replaceAllData(merged);
  if (snapshot.prefs && typeof snapshot.prefs === 'object' && (!state.prefs?.echoesGenre || state.prefs.echoesGenre === 'all')) {
    await db.setMeta('prefs', { echoesGenre: 'all', ...snapshot.prefs });
  }
  await initStore();
  return { books: merged.books.length, entries: merged.entries.length };
}

export function mergeDatasets(local, remote) {
  const tombsBooks = { ...(local.tombstones?.books || {}) };
  for (const [id, ts] of Object.entries(remote.tombstones?.books || {})) {
    if (!tombsBooks[id] || ts > tombsBooks[id]) tombsBooks[id] = ts;
  }
  const tombsEntries = { ...(local.tombstones?.entries || {}) };
  for (const [id, ts] of Object.entries(remote.tombstones?.entries || {})) {
    if (!tombsEntries[id] || ts > tombsEntries[id]) tombsEntries[id] = ts;
  }

  const mergeCollection = (locList, remList, tombs) => {
    const map = new Map();
    for (const item of [...locList, ...remList]) {
      if (!item || !item.id) continue;
      const deletedAt = tombs[item.id];
      const itemUpdated = item.updatedAt || item.createdAt || '';
      if (deletedAt && deletedAt >= itemUpdated) continue;
      const cur = map.get(item.id);
      if (!cur || itemUpdated > (cur.updatedAt || cur.createdAt || '')) {
        map.set(item.id, item);
      }
    }
    return [...map.values()];
  };

  const books = mergeCollection(local.books || [], remote.books || [], tombsBooks)
    .map((b) => migrateBookRecord(b).book);
  const validBookIds = new Set(books.map((b) => b.id));
  const entries = mergeCollection(local.entries || [], remote.entries || [], tombsEntries)
    .filter((e) => validBookIds.has(e.bookId));

  return {
    books,
    entries,
    tombstones: { books: tombsBooks, entries: tombsEntries }
  };
}

/* ============ SELECTORS & DERIVED INTELLIGENCE ============ */

export function getBookById(id) {
  return state.books.find((b) => b.id === id) || null;
}

export function getEntriesForBook(bookId) {
  return state.entries
    .filter((e) => e.bookId === bookId)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function getReadingBooks() {
  return state.books
    .filter((b) => b.status === 'reading')
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

/**
 * Organic Reading Pace (zero pressure, no guilt alerts)
 */
export function computeReadingPace(book) {
  if (!book || book.status !== 'reading') return null;
  const total = Number(book.totalPages) || 0;
  const cur = Number(book.currentPage) || 0;
  const remaining = Math.max(0, total - cur);
  if (total <= 0 || remaining <= 0) return null;

  const sessions = (book.sessions || []).filter((s) => (Number(s.pagesRead) || 0) > 0 && s.date);
  let pagesPerDay = 0;

  if (sessions.length >= 2) {
    const sorted = [...sessions].sort((a, b) => a.date.localeCompare(b.date));
    const recent = sorted.slice(-10);
    const firstDate = new Date(`${recent[0].date}T12:00:00`);
    const lastDate = new Date(`${recent[recent.length - 1].date}T12:00:00`);
    const daysSinceLast = Math.floor((Date.now() - lastDate.getTime()) / 86400000);
    // If paused quietly for > 21 days, hide pace estimate gracefully
    if (daysSinceLast > 21) return null;
    const spanDays = Math.max(1, Math.round((lastDate - firstDate) / 86400000) + 1);
    const sumPages = recent.reduce((acc, s) => acc + (Number(s.pagesRead) || 0), 0);
    pagesPerDay = sumPages / spanDays;
  } else if (cur >= 20 && book.startDate) {
    const start = new Date(`${book.startDate}T12:00:00`);
    const elapsedDays = Math.max(1, Math.floor((Date.now() - start.getTime()) / 86400000) + 1);
    if (elapsedDays > 60 && sessions.length === 0) return null;
    pagesPerDay = cur / elapsedDays;
  }

  if (!pagesPerDay || pagesPerDay < 1) return null;
  const roundedPace = Math.round(pagesPerDay);
  const estDays = Math.max(1, Math.ceil(remaining / pagesPerDay));
  return { pagesPerDay: roundedPace, estDays, remaining };
}

/**
 * Echoes ("Ecos"): Resurface a quote or question from past readings
 * Respects optional genre filter saved in state.prefs.echoesGenre.
 */
export function getEchoGenres() {
  const bookMap = new Map(state.books.map((b) => [b.id, b]));
  const counts = new Map();
  for (const e of state.entries) {
    if ((e.type !== 'cita' && e.type !== 'pregunta') || e.isSpoiler) continue;
    const book = bookMap.get(e.bookId);
    const g = (book?.genre || '').trim();
    if (!g) continue;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'));
}

export function getEchoCandidates() {
  const bookMap = new Map(state.books.map((b) => [b.id, b]));
  const genreFilter = (state.prefs?.echoesGenre || 'all').trim();

  const eligible = state.entries.filter((e) => {
    if (e.type !== 'cita' && e.type !== 'pregunta') return false;
    if (e.isSpoiler) return false;
    const book = bookMap.get(e.bookId);
    if (!book) return false;
    if (genreFilter && genreFilter !== 'all') {
      return (book.genre || '').trim().toLowerCase() === genreFilter.toLowerCase();
    }
    return true;
  });
  // Prefer finished books if available
  const fromFinished = eligible.filter((e) => bookMap.get(e.bookId)?.status === 'finished');
  return fromFinished.length >= 2 ? fromFinished : eligible;
}

export function getCurrentEcho() {
  const candidates = getEchoCandidates();
  if (!candidates.length) return null;
  if (state.currentEchoId) {
    const found = candidates.find((e) => e.id === state.currentEchoId);
    if (found) return { entry: found, book: getBookById(found.bookId) };
  }
  return pickNextEcho();
}

export function pickNextEcho() {
  const candidates = getEchoCandidates();
  if (!candidates.length) {
    state.currentEchoId = null;
    return null;
  }
  let pool = candidates.filter((e) => !state.recentEchoIds.includes(e.id));
  if (!pool.length) {
    state.recentEchoIds = state.currentEchoId ? [state.currentEchoId] : [];
    pool = candidates.filter((e) => e.id !== state.currentEchoId);
    if (!pool.length) pool = candidates;
  }
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  state.currentEchoId = chosen.id;
  state.recentEchoIds = [...state.recentEchoIds.slice(-6), chosen.id];
  return { entry: chosen, book: getBookById(chosen.bookId) };
}

/**
 * Minimalist Reader XP & Levels
 */
export function computeXP() {
  let totalPagesRead = 0;
  let finishedBooks = 0;
  let closuresDone = 0;
  let timedSessions = 0;

  for (const b of state.books) {
    const pages = b.status === 'finished' ? (Number(b.totalPages) || 0) : (Number(b.currentPage) || 0);
    const rereadPages = (Number(b.rereads) || 0) * (Number(b.totalPages) || 0);
    totalPagesRead += pages + rereadPages;
    if (b.status === 'finished') finishedBooks += 1 + (Number(b.rereads) || 0);
    if (b.closure && b.closure.takeaway && b.closure.takeaway.trim().length > 10) closuresDone += 1;
    timedSessions += (b.sessions || []).filter((s) => (Number(s.durationMinutes) || 0) > 0).length;
  }

  const totalEntries = state.entries.length;
  const integratedActions = state.entries.filter((e) => e.type === 'accion' && e.actionStatus === 'integrada').length;
  const reflectionsCount = state.entries.reduce((acc, e) => acc + (e.reflections?.length || 0), 0);

  const pagesXp = totalPagesRead * 1;
  const booksXp = finishedBooks * 150;
  const notesXp = totalEntries * 25 + reflectionsCount * 15;
  const depthXp = closuresDone * 40 + timedSessions * 15 + integratedActions * 25;

  const totalXp = pagesXp + booksXp + notesXp + depthXp;

  let current = XP_LEVELS[0];
  let next = XP_LEVELS[1] || null;
  for (let i = 0; i < XP_LEVELS.length; i++) {
    if (totalXp >= XP_LEVELS[i].minXp) {
      current = XP_LEVELS[i];
      next = XP_LEVELS[i + 1] || null;
    }
  }

  const progressPct = next
    ? Math.min(100, Math.round(((totalXp - current.minXp) / (next.minXp - current.minXp)) * 100))
    : 100;

  return {
    totalXp,
    level: current.level,
    title: current.title,
    nextLevel: next,
    xpToNext: next ? Math.max(0, next.minXp - totalXp) : 0,
    progressPct,
    breakdown: {
      pagesXp,
      booksXp,
      notesXp,
      depthXp,
      totalPagesRead,
      finishedBooks,
      totalEntries
    }
  };
}

/**
 * Clean Reading Statistics
 */
export function getAvailableYears() {
  const years = new Set([String(new Date().getFullYear())]);
  for (const b of state.books) {
    if (b.endDate && b.endDate.length >= 4) years.add(b.endDate.slice(0, 4));
    for (const s of b.sessions || []) {
      if (s.date && s.date.length >= 4) years.add(s.date.slice(0, 4));
    }
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

export function computeStats(yearFilter = 'all') {
  const isAll = yearFilter === 'all';
  const finishedBooks = state.books.filter((b) => {
    if (b.status !== 'finished') return false;
    if (isAll) return true;
    const refDate = b.endDate || b.updatedAt || '';
    return refDate.startsWith(yearFilter);
  });

  // Monthly finished books
  const monthly = new Array(12).fill(0);
  for (const b of finishedBooks) {
    const refDate = b.endDate || b.updatedAt || '';
    const m = Number(refDate.slice(5, 7)) - 1;
    if (m >= 0 && m < 12) monthly[m] += 1;
  }

  // Pages read: finished books + current progress in reading books (if all or current year)
  let totalPages = 0;
  let totalMinutes = 0;

  for (const b of finishedBooks) {
    totalPages += Number(b.totalPages) || 0;
  }
  // Add reading-in-progress pages from sessions in selected year or currentPage if all
  if (isAll) {
    for (const b of state.books) {
      if (b.status !== 'finished') totalPages += Number(b.currentPage) || 0;
      for (const s of b.sessions || []) {
        totalMinutes += Number(s.durationMinutes) || 0;
      }
    }
  } else {
    for (const b of state.books) {
      for (const s of b.sessions || []) {
        if (s.date && s.date.startsWith(yearFilter)) {
          totalMinutes += Number(s.durationMinutes) || 0;
          if (b.status !== 'finished') totalPages += Number(s.pagesRead) || 0;
        }
      }
    }
  }

  // Average rating
  const rated = finishedBooks.filter((b) => b.ratingOverall !== null && b.ratingOverall !== undefined && b.ratingOverall !== '');
  const avgRating = rated.length
    ? rated.reduce((acc, b) => acc + Number(b.ratingOverall), 0) / rated.length
    : null;

  // Entries count in period
  const entriesInPeriod = state.entries.filter((e) => {
    if (isAll) return true;
    return (e.createdAt || '').startsWith(yearFilter);
  });

  // Genre distribution (across finished or all books if no finished in year)
  const sampleBooks = finishedBooks.length ? finishedBooks : (isAll ? state.books : []);
  const genreCounts = new Map();
  const formatCounts = { fisico: 0, digital: 0, audiolibro: 0 };
  const typeCounts = { ficcion: 0, no_ficcion: 0 };
  const authorMap = new Map();

  for (const b of sampleBooks) {
    if (b.genre && b.genre.trim()) {
      const g = b.genre.trim();
      genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
    }
    if (formatCounts[b.format] !== undefined) formatCounts[b.format] += 1;
    if (typeCounts[b.type] !== undefined) typeCounts[b.type] += 1;

    const author = (b.author || 'Sin autor').trim();
    const cur = authorMap.get(author) || { author, count: 0, ratingSum: 0, ratedCount: 0 };
    cur.count += 1;
    if (b.ratingOverall !== null && b.ratingOverall !== undefined && b.ratingOverall !== '') {
      cur.ratingSum += Number(b.ratingOverall);
      cur.ratedCount += 1;
    }
    authorMap.set(author, cur);
  }

  const genres = [...genreCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const topAuthors = [...authorMap.values()]
    .map((a) => ({
      ...a,
      avgRating: a.ratedCount ? a.ratingSum / a.ratedCount : null
    }))
    .sort((a, b) => b.count - a.count || (b.avgRating || 0) - (a.avgRating || 0))
    .slice(0, 6);

  return {
    booksFinished: finishedBooks.length,
    totalPages,
    totalMinutes,
    avgRating,
    entriesCount: entriesInPeriod.length,
    monthly,
    genres,
    formatCounts,
    typeCounts,
    topAuthors,
    sampleCount: sampleBooks.length
  };
}

/* ============ SERIES & AUTHORS GROUPING ============ */

export function groupBySeries() {
  const map = new Map();
  for (const b of state.books) {
    const s = (b.series || '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (!map.has(key)) map.set(key, { name: s, books: [] });
    map.get(key).books.push(b);
  }
  return [...map.values()]
    .map((g) => {
      g.books.sort((a, b) => {
        const oa = a.seriesOrder === '' || a.seriesOrder === null ? 9999 : Number(a.seriesOrder);
        const ob = b.seriesOrder === '' || b.seriesOrder === null ? 9999 : Number(b.seriesOrder);
        return oa - ob || a.title.localeCompare(b.title);
      });
      const finished = g.books.filter((b) => b.status === 'finished').length;
      const rated = g.books.filter((b) => b.ratingOverall !== null && b.ratingOverall !== '');
      const avgRating = rated.length
        ? rated.reduce((s, b) => s + Number(b.ratingOverall), 0) / rated.length
        : null;
      return { ...g, finished, avgRating };
    })
    .sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
}

export function groupByAuthor() {
  const map = new Map();
  for (const b of state.books) {
    const a = (b.author || 'Autor desconocido').trim();
    const key = a.toLowerCase();
    if (!map.has(key)) map.set(key, { name: a, books: [] });
    map.get(key).books.push(b);
  }
  return [...map.values()]
    .map((g) => {
      g.books.sort((a, b) => (b.endDate || b.updatedAt || '').localeCompare(a.endDate || a.updatedAt || ''));
      const finished = g.books.filter((b) => b.status === 'finished').length;
      const rated = g.books.filter((b) => b.ratingOverall !== null && b.ratingOverall !== '');
      const avgRating = rated.length
        ? rated.reduce((s, b) => s + Number(b.ratingOverall), 0) / rated.length
        : null;
      return { ...g, finished, avgRating };
    })
    .sort((a, b) => b.books.length - a.books.length || a.name.localeCompare(b.name));
}

/* ============ GLOBAL SEARCH & CROSS-BOOK INDEX ============ */

export function searchAll(rawQuery) {
  const q = (rawQuery || '').trim().toLowerCase();
  if (!q) return { books: [], entries: [] };
  const cleanTagQ = q.replace(/^#/, '');

  const books = state.books.filter((b) => {
    const haystack = [
      b.title,
      b.author,
      b.series,
      b.genre,
      ...(b.tags || []),
      b.queueReason,
      b.pauseReason,
      b.closure?.takeaway,
      b.closure?.learned,
      b.closure?.favCharacter,
      b.closure?.favQuote,
      b.worldNotes?.characters,
      b.worldNotes?.setting,
      b.worldNotes?.plot,
      b.worldNotes?.keyIdeas
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return haystack.includes(q) || haystack.includes(cleanTagQ);
  });

  const entries = state.entries.filter((e) => {
    const tagMatch = (e.tags || []).some((t) => t.toLowerCase().includes(cleanTagQ));
    if (tagMatch) return true;
    const textMatch = [
      e.content,
      e.chapter,
      ...(e.reflections || []).map((r) => r.text)
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
    return textMatch;
  });

  return { books, entries };
}

export function getAllGenres() {
  const counts = new Map();
  for (const b of state.books) {
    const g = (b.genre || '').trim();
    if (!g) continue;
    counts.set(g, (counts.get(g) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'));
}

export function getAllBookTags() {
  const map = new Map();
  for (const b of state.books) {
    for (const t of b.tags || []) {
      const key = t.toLowerCase();
      const cur = map.get(key) || { name: t, count: 0 };
      cur.count += 1;
      map.set(key, cur);
    }
  }
  return [...map.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'));
}

export function getAllAuthors() {
  const seen = new Map();
  for (const b of state.books) {
    const a = (b.author || '').trim();
    if (!a) continue;
    const key = a.toLowerCase();
    if (!seen.has(key)) seen.set(key, a);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

export function getAllSeries() {
  const seen = new Map();
  for (const b of state.books) {
    const s = (b.series || '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (!seen.has(key)) seen.set(key, s);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'es'));
}

/**
 * Rename a tag globally across books ('book') or journal entries ('entry').
 * Automatically deduplicates if the target name already exists on an item.
 */
export async function renameTagGlobal(scope, oldTag, rawNewTag) {
  const newTag = String(rawNewTag || '').replace(/^#+/, '').trim();
  const oldKey = String(oldTag || '').replace(/^#+/, '').trim().toLowerCase();
  if (!oldKey || !newTag) return { updatedCount: 0 };

  const now = new Date().toISOString();
  let updatedCount = 0;

  if (scope === 'book') {
    const updatedBooks = [];
    for (const b of state.books) {
      const tags = b.tags || [];
      if (!tags.some((t) => t.toLowerCase() === oldKey)) continue;
      const nextTags = dedupeStrings(tags.map((t) => (t.toLowerCase() === oldKey ? newTag : t)));
      const updated = { ...b, tags: nextTags, updatedAt: now };
      await db.putRecord('books', updated);
      updatedBooks.push(updated);
      updatedCount += 1;
    }
    if (updatedCount > 0) {
      const map = new Map(updatedBooks.map((b) => [b.id, b]));
      state.books = state.books.map((b) => map.get(b.id) || b);
      triggerMutation();
    }
  } else if (scope === 'entry') {
    const updatedEntries = [];
    for (const e of state.entries) {
      const tags = e.tags || [];
      if (!tags.some((t) => t.toLowerCase() === oldKey)) continue;
      const nextTags = dedupeStrings(tags.map((t) => (t.toLowerCase() === oldKey ? newTag : t)));
      const updated = { ...e, tags: nextTags, updatedAt: now };
      await db.putRecord('entries', updated);
      updatedEntries.push(updated);
      updatedCount += 1;
    }
    if (updatedCount > 0) {
      const map = new Map(updatedEntries.map((e) => [e.id, e]));
      state.entries = state.entries.map((e) => map.get(e.id) || e);
      triggerMutation();
    }
  }

  return { updatedCount };
}

/**
 * Delete a tag globally across books ('book') or journal entries ('entry').
 */
export async function deleteTagGlobal(scope, targetTag) {
  const targetKey = String(targetTag || '').replace(/^#+/, '').trim().toLowerCase();
  if (!targetKey) return { updatedCount: 0 };

  const now = new Date().toISOString();
  let updatedCount = 0;

  if (scope === 'book') {
    const updatedBooks = [];
    for (const b of state.books) {
      const tags = b.tags || [];
      if (!tags.some((t) => t.toLowerCase() === targetKey)) continue;
      const nextTags = tags.filter((t) => t.toLowerCase() !== targetKey);
      const updated = { ...b, tags: nextTags, updatedAt: now };
      await db.putRecord('books', updated);
      updatedBooks.push(updated);
      updatedCount += 1;
    }
    if (updatedCount > 0) {
      const map = new Map(updatedBooks.map((b) => [b.id, b]));
      state.books = state.books.map((b) => map.get(b.id) || b);
      triggerMutation();
    }
  } else if (scope === 'entry') {
    const updatedEntries = [];
    for (const e of state.entries) {
      const tags = e.tags || [];
      if (!tags.some((t) => t.toLowerCase() === targetKey)) continue;
      const nextTags = tags.filter((t) => t.toLowerCase() !== targetKey);
      const updated = { ...e, tags: nextTags, updatedAt: now };
      await db.putRecord('entries', updated);
      updatedEntries.push(updated);
      updatedCount += 1;
    }
    if (updatedCount > 0) {
      const map = new Map(updatedEntries.map((e) => [e.id, e]));
      state.entries = state.entries.map((e) => map.get(e.id) || e);
      triggerMutation();
    }
  }

  return { updatedCount };
}

export function getAllThematicTags() {
  const map = new Map();
  for (const e of state.entries) {
    for (const t of e.tags || []) {
      const key = t.toLowerCase();
      const cur = map.get(key) || { name: t, count: 0, books: new Set() };
      cur.count += 1;
      cur.books.add(e.bookId);
      map.set(key, cur);
    }
  }
  return [...map.values()]
    .map((x) => ({ name: x.name, count: x.count, bookCount: x.books.size }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * Contextual #tag suggestions for a book's main genre.
 * - When not typing a query: shows tags from books of the SAME genre first; falls back to global tags if genre has none yet.
 * - When typing a partial query: prioritizes matching tags from the same genre, followed by matching tags from other genres.
 */
export function getContextualThematicTags(bookId, queryFilter = '', limit = 8) {
  const book = getBookById(bookId);
  const targetGenre = (book?.genre || '').trim();
  const targetGenreKey = targetGenre.toLowerCase();
  const bookGenreMap = new Map(state.books.map((b) => [b.id, (b.genre || '').trim().toLowerCase()]));

  const sameMap = new Map();
  const otherMap = new Map();

  for (const e of state.entries) {
    const isSame = Boolean(targetGenreKey && bookGenreMap.get(e.bookId) === targetGenreKey);
    const targetMap = isSame ? sameMap : otherMap;
    for (const t of e.tags || []) {
      const key = t.toLowerCase();
      const cur = targetMap.get(key) || { name: t, count: 0, sameGenre: isSame };
      cur.count += 1;
      targetMap.set(key, cur);
    }
  }

  const sortFn = (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es');
  const sameList = [...sameMap.values()].sort(sortFn);
  const sameKeys = new Set(sameList.map((x) => x.name.toLowerCase()));
  const otherList = [...otherMap.values()]
    .filter((x) => !sameKeys.has(x.name.toLowerCase()))
    .sort(sortFn);

  const q = String(queryFilter || '').replace(/^#+/, '').trim().toLowerCase();

  if (q) {
    const matchedSame = sameList.filter((x) => x.name.toLowerCase().includes(q));
    const matchedOther = otherList.filter((x) => x.name.toLowerCase().includes(q));
    return {
      genre: targetGenre,
      isContextual: matchedSame.length > 0,
      tags: [...matchedSame, ...matchedOther].slice(0, limit)
    };
  }

  if (sameList.length > 0) {
    return {
      genre: targetGenre,
      isContextual: true,
      tags: sameList.slice(0, limit)
    };
  }

  return {
    genre: targetGenre,
    isContextual: false,
    tags: otherList.slice(0, limit)
  };
}

export function getPendingActions() {
  return state.entries
    .filter((e) => e.type === 'accion')
    .sort((a, b) => {
      const rank = { pendiente: 0, en_practica: 1, integrada: 2 };
      return (rank[a.actionStatus] ?? 0) - (rank[b.actionStatus] ?? 0) || (b.createdAt || '').localeCompare(a.createdAt || '');
    });
}

export function getBookStatsSummary(book) {
  const entries = getEntriesForBook(book.id);
  const totalMinutes = (book.sessions || []).reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
  return {
    entriesCount: entries.length,
    quotesCount: entries.filter((e) => e.type === 'cita').length,
    totalMinutes,
    progressPct: calcProgressPercent(book)
  };
}
