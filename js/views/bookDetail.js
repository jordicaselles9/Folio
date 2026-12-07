import {
  getBookById,
  getEntriesForBook,
  saveBook,
  deleteBook,
  saveEntry,
  deleteEntry,
  deleteSession,
  restoreFromTrash,
  addEntryReflection,
  cycleActionStatus,
  computeReadingPace
} from '../store.js';
import {
  ACTION_STATES,
  BOOK_FORMATS,
  BOOK_STATUSES,
  BOOK_TYPES,
  ENTRY_TYPES,
  RATING_DIMENSIONS,
  calcProgressPercent,
  escapeHTML,
  formatDate,
  formatMinutes,
  formatSeriesLabel,
  renderBookCover
} from '../utils.js';
import { renderMarkdown } from '../markdown.js';
import { exportBookMarkdown } from '../sync.js';
import { openBookFormModal, openProgressModal, openQuickCaptureModal } from './modals.js';

const detailState = {
  bookId: null,
  tab: 'journal', // journal | template | closure | sessions
  typeFilter: 'all',
  sortOrder: 'recent', // recent | book
  detailsOpen: false,
  revealedSpoilers: new Set(),
  replyingEntryId: null
};

function parseChapterNumber(chapter) {
  const raw = String(chapter || '').trim();
  if (!raw) return null;
  const digitMatch = raw.match(/\d+(?:[.,]\d+)?/);
  if (digitMatch) {
    const val = Number(digitMatch[0].replace(',', '.'));
    if (Number.isFinite(val)) return val;
  }
  const romanMatch = raw.match(/(?:^|\b(?:cap(?:[ií]tulo)?\.?|parte|libro|acto)\s+)([ivxlcdm]+)\b/i);
  if (romanMatch) {
    const roman = romanMatch[1].toUpperCase();
    const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let total = 0;
    for (let i = 0; i < roman.length; i++) {
      const curr = map[roman[i]];
      const next = map[roman[i + 1]] || 0;
      if (!curr) return null;
      total += curr < next ? -curr : curr;
    }
    if (total > 0) return total;
  }
  return null;
}

function getEntrySortMeta(entry) {
  const hasPage =
    entry.page !== '' &&
    entry.page !== null &&
    entry.page !== undefined &&
    !Number.isNaN(Number(entry.page));
  const chapterText = String(entry.chapter || '').trim();
  const chapterNum = parseChapterNumber(chapterText);
  return {
    hasPage,
    page: hasPage ? Number(entry.page) : null,
    hasChapter: Boolean(chapterText),
    chapterNum,
    chapterText
  };
}

let autoSaveTimer = null;
let pendingAutoSaveFn = null;

export function flushBookDetailAutoSave() {
  if (autoSaveTimer) {
    clearTimeout(autoSaveTimer);
    autoSaveTimer = null;
  }
  if (pendingAutoSaveFn) {
    const fn = pendingAutoSaveFn;
    pendingAutoSaveFn = null;
    fn();
  }
}

window.addEventListener('beforeunload', () => {
  flushBookDetailAutoSave();
});

export function setBookDetailParams(bookId, params = {}) {
  if (detailState.bookId !== bookId) {
    flushBookDetailAutoSave();
    detailState.bookId = bookId;
    detailState.tab = params.tab || 'journal';
    detailState.typeFilter = 'all';
    detailState.detailsOpen = false;
    detailState.revealedSpoilers.clear();
    detailState.replyingEntryId = null;
  } else if (params.tab) {
    flushBookDetailAutoSave();
    detailState.tab = params.tab;
  }
}

export function renderBookDetail(container, nav) {
  const book = getBookById(detailState.bookId);
  if (!book) {
    container.innerHTML = `
      <div class="view-container">
        <div class="empty-state">
          <h2 class="empty-state-title">Libro no encontrado</h2>
          <p class="empty-state-desc">Es posible que haya sido eliminado.</p>
          <button class="btn btn-primary" id="bdBackLib">Volver a la biblioteca</button>
        </div>
      </div>
    `;
    container.querySelector('#bdBackLib')?.addEventListener('click', () => nav.go('library'));
    return;
  }

  const entries = getEntriesForBook(book.id);
  const pct = calcProgressPercent(book);
  const pace = computeReadingPace(book);
  const series = formatSeriesLabel(book);
  const totalMinutes = (book.sessions || []).reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
  const isFiction = book.type === 'ficcion';

  const showCompactProgress =
    book.status === 'reading' ||
    (book.status === 'paused' && (Number(book.totalPages) > 0 || Number(book.currentPage) > 0));
  const progressSummary = book.totalPages
    ? `Pág. ${book.currentPage || 0} de ${book.totalPages}`
    : book.currentPage
      ? `Pág. ${book.currentPage}`
      : 'Progreso de lectura';

  container.innerHTML = `
    <div class="view-container">
      <div class="detail-topbar">
        <button class="btn btn-ghost btn-sm" id="bdBackBtn">← Volver</button>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-secondary btn-sm" id="bdEditBtn">Editar</button>
          <button class="btn btn-ghost btn-sm" id="bdDeleteBtn" style="color:var(--danger)">Eliminar</button>
        </div>
      </div>

      <!-- Compact Book Hero -->
      <section class="detail-hero">
        <div class="detail-hero-top">
          ${renderBookCover(book, 'book-cover-detail')}
          <div class="detail-hero-info">
            <div class="detail-title-row">
              <h1 class="detail-title">${escapeHTML(book.title)}</h1>
              ${book.ratingOverall !== null && book.ratingOverall !== '' ? `
                <div class="rating-badge" style="font-size:0.9rem;padding:3px 8px">${book.ratingOverall}<span>/10</span></div>
              ` : ''}
            </div>
            <div class="detail-author-line">
              <span>${escapeHTML(book.author || 'Autor desconocido')}</span>
              ${series ? `<span class="pill pill-accent">${escapeHTML(series)}</span>` : ''}
            </div>
            <div class="detail-status-inline">
              <select id="bdQuickStatus" class="select detail-status-select" aria-label="Estado de lectura">
                ${Object.values(BOOK_STATUSES).map((s) => `<option value="${s.id}" ${book.status === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>

        ${showCompactProgress ? `
          <div class="detail-progress-compact">
            <div class="detail-progress-line">
              <span class="mono muted">${progressSummary}</span>
              ${book.totalPages ? `<span class="subtle">·</span><span class="mono" style="color:var(--accent)">${pct}%</span>` : ''}
            </div>
            <div class="progress-track detail-progress-track">
              <div class="progress-fill" style="width:${pct}%"></div>
            </div>
          </div>
        ` : ''}

        <div class="detail-actions-row">
          <button class="btn btn-primary btn-sm" id="bdAddEntryBtn">+ Añadir apunte</button>
          ${book.status === 'reading' || book.status === 'paused' ? `
            <button class="btn btn-secondary btn-sm" id="bdUpdateProgressBtn">Actualizar progreso</button>
          ` : ''}
        </div>

        <details class="detail-more" id="bdDetailsMore" ${detailState.detailsOpen ? 'open' : ''}>
          <summary class="detail-more-toggle">
            <span class="detail-more-label">Ver detalles</span>
            <span class="detail-more-chevron" aria-hidden="true">▾</span>
          </summary>
          <div class="detail-more-body">
            <div class="chip-row">
              <span class="pill">${BOOK_TYPES[book.type]?.label || 'Ficción'}</span>
              <span class="pill">${BOOK_FORMATS[book.format]?.label || 'Físico'}</span>
              ${book.totalPages ? `<span class="pill mono">${book.totalPages} pág.</span>` : ''}
              ${totalMinutes > 0 ? `<span class="pill">${formatMinutes(totalMinutes)}</span>` : ''}
              <button type="button" class="pill pill-btn" id="bdRereadBtn" title="Sumar una relectura">
                Relecturas: <strong class="mono">${book.rereads || 0}</strong> +
              </button>
              ${book.genre ? `<button type="button" class="pill pill-btn" data-jump-genre="${escapeHTML(book.genre)}" title="Ver libros de este género">${escapeHTML(book.genre)}</button>` : ''}
              ${(book.tags || []).map((t) => `<button type="button" class="tag-chip" data-jump-book-tag="${escapeHTML(t)}">#${escapeHTML(t)}</button>`).join('')}
            </div>

            ${book.status === 'reading' && pace ? `
              <div class="reading-pace-line" style="margin-top:0">
                A tu ritmo actual (~${pace.pagesPerDay} pág/día), lo terminarías en ~${pace.estDays} ${pace.estDays === 1 ? 'día' : 'días'}
              </div>
            ` : ''}

            ${book.status === 'finished' && (book.startDate || book.endDate) ? `
              <div class="subtle" style="font-size:0.8rem">
                Leído: ${book.startDate ? formatDate(book.startDate) : '—'} → ${book.endDate ? formatDate(book.endDate) : '—'}
              </div>
            ` : book.startDate && book.status !== 'queue' ? `
              <div class="subtle" style="font-size:0.8rem">
                Empezado: ${formatDate(book.startDate)}
              </div>
            ` : ''}

            ${book.status === 'queue' && book.queueReason ? `
              <div class="detail-note-callout">
                <strong style="color:var(--text-primary)">Motivo en cola (${book.priority || 'media'}):</strong> ${escapeHTML(book.queueReason)}
              </div>
            ` : ''}

            ${book.status === 'paused' && book.pauseReason ? `
              <div class="detail-note-callout">
                <strong style="color:var(--text-primary)">Nota de pausa:</strong> ${escapeHTML(book.pauseReason)}
              </div>
            ` : ''}

            <div class="detail-more-footer">
              <button type="button" class="btn btn-secondary btn-xs" id="bdExportMd" title="Exportar notas y ficha a Markdown">Exportar .md</button>
            </div>
          </div>
        </details>
      </section>

      <!-- Internal Book Tabs -->
      <div class="tabs" role="tablist" style="margin-bottom:16px">
        <button class="tab-btn ${detailState.tab === 'journal' ? 'active' : ''}" data-bd-tab="journal">
          Diario <span class="tab-count">${entries.length}</span>
        </button>
        <button class="tab-btn ${detailState.tab === 'template' ? 'active' : ''}" data-bd-tab="template">
          ${isFiction ? 'Universo y Trama' : 'Ideas y Acciones'}
        </button>
        <button class="tab-btn ${detailState.tab === 'closure' ? 'active' : ''}" data-bd-tab="closure">
          Cierre y Valoración ${book.status === 'finished' && !book.closure?.takeaway ? '<span style="color:var(--accent)">•</span>' : ''}
        </button>
        <button class="tab-btn ${detailState.tab === 'sessions' ? 'active' : ''}" data-bd-tab="sessions">
          Sesiones <span class="tab-count">${(book.sessions || []).length}</span>
        </button>
      </div>

      <div id="bdTabBody">
        ${detailState.tab === 'journal' ? renderJournalTab(book, entries)
          : detailState.tab === 'template' ? renderTemplateTab(book, entries)
          : detailState.tab === 'closure' ? renderClosureTab(book, entries)
          : renderSessionsTab(book)}
      </div>
    </div>
  `;

  wireDetailEvents(container, book, entries, nav);
}

/* ============ TAB 1: JOURNAL ============ */

function renderJournalTab(book, entries) {
  const orderedTypes = book.type === 'ficcion'
    ? ['reflexion', 'cita', 'personaje', 'momento', 'teoria', 'pregunta', 'accion']
    : ['reflexion', 'cita', 'accion', 'pregunta', 'momento', 'teoria', 'personaje'];

  let filtered = [...entries];
  if (detailState.typeFilter !== 'all') {
    filtered = filtered.filter((e) => e.type === detailState.typeFilter);
  }

  if (detailState.sortOrder === 'book') {
    filtered.sort((a, b) => {
      const ma = getEntrySortMeta(a);
      const mb = getEntrySortMeta(b);

      const rankA = ma.hasPage ? 0 : ma.hasChapter ? 1 : 2;
      const rankB = mb.hasPage ? 0 : mb.hasChapter ? 1 : 2;
      if (rankA !== rankB) return rankA - rankB;

      if (rankA === 0) {
        const pageDiff = ma.page - mb.page;
        if (pageDiff !== 0) return pageDiff;
        if (ma.chapterNum !== null && mb.chapterNum !== null && ma.chapterNum !== mb.chapterNum) {
          return ma.chapterNum - mb.chapterNum;
        }
      } else if (rankA === 1) {
        if (ma.chapterNum !== null && mb.chapterNum !== null) {
          if (ma.chapterNum !== mb.chapterNum) return ma.chapterNum - mb.chapterNum;
        } else if (ma.chapterNum !== null) {
          return -1;
        } else if (mb.chapterNum !== null) {
          return 1;
        }
        const chCmp = ma.chapterText.localeCompare(mb.chapterText, 'es', { numeric: true, sensitivity: 'base' });
        if (chCmp !== 0) return chCmp;
      }

      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  } else {
    filtered.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  return `
    <div class="journal-controls">
      <div class="chip-row">
        <button class="pill pill-btn ${detailState.typeFilter === 'all' ? 'active' : ''}" data-entry-filter="all">Todos (${entries.length})</button>
        ${orderedTypes.map((tid) => {
          const count = entries.filter((e) => e.type === tid).length;
          if (!count && detailState.typeFilter !== tid) return '';
          return `<button class="pill pill-btn ${detailState.typeFilter === tid ? 'active' : ''}" data-entry-filter="${tid}">${ENTRY_TYPES[tid].label} (${count})</button>`;
        }).join('')}
      </div>
      <div class="journal-tools-right">
        <div class="sort-segmented" role="group" aria-label="Ordenar diario">
          <button type="button" class="sort-seg-btn ${detailState.sortOrder === 'recent' ? 'active' : ''}" data-entry-sort="recent">Recientes</button>
          <button type="button" class="sort-seg-btn ${detailState.sortOrder === 'book' ? 'active' : ''}" data-entry-sort="book">Orden del libro</button>
        </div>
      </div>
    </div>

    ${filtered.length ? `
      <div class="entries-list">
        ${filtered.map((entry) => renderEntryCard(entry)).join('')}
      </div>
    ` : `
      <div class="empty-state" style="padding:36px 18px">
        <h3 class="empty-state-title">${entries.length ? 'Sin apuntes que coincidan' : 'Tu diario de este libro está en blanco'}</h3>
        <p class="empty-state-desc">Guarda citas, reflexiones por capítulo, preguntas abiertas, teorías o aprendizajes aplicables.</p>
        <div class="empty-state-actions">
          <button class="btn btn-primary btn-sm" data-quick-entry="cita">+ Primera cita</button>
          <button class="btn btn-secondary btn-sm" data-quick-entry="reflexion">+ Primera reflexión</button>
        </div>
      </div>
    `}
  `;
}

function renderEntryCard(entry) {
  const isRevealed = detailState.revealedSpoilers.has(entry.id);
  const isBlurred = Boolean(entry.isSpoiler && !isRevealed);
  const isQuote = entry.type === 'cita';
  const isAction = entry.type === 'accion';
  const actionState = ACTION_STATES[entry.actionStatus] || ACTION_STATES.pendiente;

  return `
    <article class="entry-card" data-entry-id="${entry.id}">
      <div class="entry-head">
        <div class="entry-meta">
          <span class="type-badge type-${entry.type}">${ENTRY_TYPES[entry.type]?.label || entry.type}</span>
          ${entry.page !== '' && entry.page !== undefined ? `<span class="mono">p. ${entry.page}</span>` : ''}
          ${entry.chapter ? `<span>· ${escapeHTML(entry.chapter)}</span>` : ''}
          <span>· ${formatDate(entry.createdAt)}</span>
        </div>
        <div class="entry-actions">
          ${isQuote ? `
            <button class="icon-btn" data-copy-entry="${entry.id}" title="Copiar cita">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
            </button>
          ` : ''}
          <button class="icon-btn" data-toggle-spoiler-flag="${entry.id}" title="${entry.isSpoiler ? 'Quitar marca de spoiler' : 'Marcar como spoiler'}">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="${entry.isSpoiler ? 'var(--accent)' : 'currentColor'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>
          </button>
          <button class="icon-btn" data-edit-entry="${entry.id}" title="Editar">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button class="icon-btn" data-delete-entry="${entry.id}" title="Eliminar" style="color:var(--danger)">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      </div>

      ${entry.isSpoiler ? `
        <div class="spoiler-wrap ${isBlurred ? 'is-blurred' : ''}" data-spoiler-toggle="${entry.id}">
          <div class="spoiler-content md-body ${isQuote ? 'md-quote' : ''}">
            ${renderMarkdown(entry.content)}
          </div>
          <div class="spoiler-overlay">
            <span class="spoiler-pill">Spoiler oculto · Toca para revelar</span>
          </div>
        </div>
      ` : `
        <div class="md-body ${isQuote ? 'md-quote' : ''}">
          ${renderMarkdown(entry.content)}
        </div>
      `}

      ${entry.reflections?.length ? `
        <div class="echo-reflections" style="margin-top:2px">
          ${entry.reflections.map((r) => `
            <div class="echo-reflection-item">
              <span class="mono subtle" style="font-size:0.7rem">${formatDate(r.date)} · </span>
              <span>${escapeHTML(r.text)}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}

      ${detailState.replyingEntryId === entry.id ? `
        <form class="echo-reflect-form" data-reply-form="${entry.id}">
          <textarea class="textarea" style="min-height:70px" placeholder="Añade una respuesta, evolución o re-reflexión con fecha de hoy..." required></textarea>
          <div style="display:flex;justify-content:flex-end;gap:8px">
            <button type="button" class="btn btn-ghost btn-xs" data-cancel-reply>Cancelar</button>
            <button type="submit" class="btn btn-primary btn-xs">Guardar</button>
          </div>
        </form>
      ` : ''}

      <div class="entry-footer">
        <div class="chip-row">
          ${isAction ? `
            <button class="action-status-btn ${actionState.id}" data-cycle-action="${entry.id}" title="Cambiar estado de la acción">
              ${actionState.id === 'integrada' ? '✓' : actionState.id === 'en_practica' ? '◐' : '○'} ${actionState.label}
            </button>
          ` : ''}
          ${(entry.tags || []).map((t) => `<button class="tag-chip" data-jump-tag="${escapeHTML(t)}">#${escapeHTML(t)}</button>`).join('')}
        </div>
        ${entry.type === 'pregunta' || entry.type === 'cita' ? `
          <button class="btn btn-ghost btn-xs" data-open-reply="${entry.id}">
            ${entry.type === 'pregunta' ? '+ Responder / matizar' : '+ Re-reflexionar'}
          </button>
        ` : ''}
      </div>
    </article>
  `;
}

/* ============ TAB 2: ADAPTIVE TEMPLATE (FICCIÓN vs NO-FICCIÓN) ============ */

function renderTemplateTab(book, entries) {
  const wn = book.worldNotes || {};
  if (book.type === 'ficcion') {
    const storyEntries = entries.filter((e) => ['personaje', 'momento', 'teoria'].includes(e.type));
    return `
      <form id="worldNotesForm" class="form-grid">
        <div class="card form-grid">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
            <div>
              <h2 class="serif" style="font-size:1.2rem;font-weight:500">Universo y Trama (Ficción)</h2>
              <p class="subtle" style="font-size:0.8rem">Mapa personal del libro — autoguardado al escribir.</p>
            </div>
            <div style="display:flex;align-items:center;gap:10px">
              <span class="autosave-status" id="autoSaveIndicator" aria-live="polite"></span>
              <button type="submit" class="btn btn-secondary btn-sm">Guardar</button>
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="wnCharacters">Personajes clave</label>
            <textarea id="wnCharacters" class="textarea" placeholder="Relaciones, arcos, nombres que no quieres olvidar...">${escapeHTML(wn.characters || '')}</textarea>
          </div>
          <div class="field">
            <label class="field-label" for="wnSetting">Ambientación y atmósfera</label>
            <textarea id="wnSetting" class="textarea" style="min-height:86px" placeholder="Época, escenarios, tono sensorial...">${escapeHTML(wn.setting || '')}</textarea>
          </div>
          <div class="field">
            <label class="field-label" for="wnPlot">Trama, hilos y temas</label>
            <textarea id="wnPlot" class="textarea" style="min-height:86px" placeholder="Conflictos centrales, simbolismo, estructura...">${escapeHTML(wn.plot || '')}</textarea>
          </div>
        </div>
      </form>

      ${storyEntries.length ? `
        <div class="section-heading">
          <span class="section-label">Apuntes de personajes, momentos y teorías (${storyEntries.length})</span>
        </div>
        <div class="entries-list">
          ${storyEntries.map((e) => renderEntryCard(e)).join('')}
        </div>
      ` : ''}
    `;
  }

  // Non-fiction template: Key ideas + Applicable Actions
  const actions = entries.filter((e) => e.type === 'accion');
  return `
    <div class="form-grid">
      <form id="worldNotesForm" class="card form-grid">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <h2 class="serif" style="font-size:1.2rem;font-weight:500">Tesis e Ideas clave (No-ficción)</h2>
            <p class="subtle" style="font-size:0.8rem">Resume la arquitectura mental del libro — autoguardado al escribir.</p>
          </div>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="autosave-status" id="autoSaveIndicator" aria-live="polite"></span>
            <button type="submit" class="btn btn-secondary btn-sm">Guardar</button>
          </div>
        </div>
        <textarea id="wnKeyIdeas" class="textarea" style="min-height:140px" placeholder="- Idea central 1...&#10;- Modelo mental o marco de referencia...">${escapeHTML(wn.keyIdeas || '')}</textarea>
      </form>

      <div class="section-heading" style="margin-top:8px">
        <span class="section-label">Acciones aplicables (${actions.length})</span>
        <button class="btn btn-secondary btn-xs" data-quick-entry="accion">+ Nueva acción</button>
      </div>

      ${actions.length ? `
        <div class="entries-list">
          ${actions.map((e) => renderEntryCard(e)).join('')}
        </div>
      ` : `
        <div class="card subtle" style="font-size:0.86rem">
          Aún no has anotado acciones prácticas para este libro. Pulsa <strong>+ Nueva acción</strong> para convertir lo leído en experimentos concretos.
        </div>
      `}
    </div>
  `;
}

/* ============ TAB 3: CLOSURE ("LO QUE ME LLEVO") & 1-10 RATINGS ============ */

function renderClosureTab(book, entries) {
  const dims = RATING_DIMENSIONS[book.type] || RATING_DIMENSIONS.ficcion;
  const rd = book.ratingDimensions || {};
  const cl = book.closure || {};
  const quotes = entries.filter((e) => e.type === 'cita');
  const hasGuided = Boolean(cl.learned || cl.changedMind || cl.memory);

  return `
    <form id="closureForm" class="rating-panel">
      <!-- Rating 1-10 -->
      <div class="overall-rating-box">
        <div>
          <div class="section-label" style="margin-bottom:4px">Valoración global (1 a 10)</div>
          <div style="display:flex;align-items:center;gap:14px">
            <div class="overall-score-big" id="clOverallDisplay">
              ${book.ratingOverall !== null && book.ratingOverall !== '' ? book.ratingOverall : '—'}<span>/10</span>
            </div>
            <input id="clOverallInput" type="number" min="1" max="10" step="0.1" class="input mono" style="width:92px" placeholder="8.5" value="${escapeHTML(book.ratingOverall ?? '')}" />
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="autosave-status" id="autoSaveIndicator" aria-live="polite"></span>
          <button type="button" class="btn btn-secondary btn-sm" id="clCalcAvg">Calcular media</button>
          <button type="submit" class="btn btn-primary btn-sm">Guardar cierre</button>
        </div>
      </div>

      <details class="collapsible" ${Object.keys(rd).length ? 'open' : ''}>
        <summary>
          <span>Desglose por dimensiones (${book.type === 'ficcion' ? 'Ficción' : 'No-ficción'})</span>
          <span class="subtle" style="font-size:0.78rem">Opcional · 1–10</span>
        </summary>
        <div class="collapsible-body">
          <div class="dim-list">
            ${dims.map((d) => {
              const val = rd[d.key];
              const hasVal = val !== undefined && val !== null && val !== '';
              return `
                <div class="dim-item">
                  <div class="dim-head">
                    <span>${d.label}</span>
                    <div style="display:flex;align-items:center;gap:8px">
                      <span class="dim-val" data-dim-label="${d.key}">${hasVal ? `${val}/10` : '—'}</span>
                      ${hasVal ? `<button type="button" class="subtle" data-dim-clear="${d.key}" title="Limpiar" style="font-size:0.75rem">×</button>` : ''}
                    </div>
                  </div>
                  <input type="range" min="1" max="10" step="0.5" class="range-slider" data-dim-input="${d.key}" data-touched="${hasVal ? '1' : '0'}" value="${hasVal ? val : 7}" />
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </details>

      <!-- "Lo que me llevo" -->
      <div class="card form-grid">
        <div>
          <h2 class="serif" style="font-size:1.25rem;font-weight:500">Lo que me llevo</h2>
          <p class="subtle" style="font-size:0.8rem">Tu conclusión personal y libre sobre la huella que deja este libro en ti.</p>
        </div>
        <textarea id="clTakeaway" class="textarea textarea-editorial" style="min-height:130px" placeholder="Al cerrar este libro, me quedo con...">${escapeHTML(cl.takeaway || '')}</textarea>
      </div>

      <!-- Optional Collapsible Guided Prompts -->
      <details class="collapsible" ${hasGuided ? 'open' : ''}>
        <summary>
          <span>Preguntas guía de cierre</span>
          <span class="subtle" style="font-size:0.78rem">Opcionales</span>
        </summary>
        <div class="collapsible-body form-grid">
          <div class="field">
            <label class="field-label" for="clLearned">¿Qué he aprendido?</label>
            <textarea id="clLearned" class="textarea" style="min-height:74px" placeholder="Ideas nuevas, datos, matices o habilidades...">${escapeHTML(cl.learned || '')}</textarea>
          </div>
          <div class="field">
            <label class="field-label" for="clChangedMind">¿Qué opinión o creencia me ha cambiado?</label>
            <textarea id="clChangedMind" class="textarea" style="min-height:74px" placeholder="Dónde te ha desafiado o movido de posición...">${escapeHTML(cl.changedMind || '')}</textarea>
          </div>
          <div class="field">
            <label class="field-label" for="clMemory">¿Qué recuerdo o sensación me llevo?</label>
            <textarea id="clMemory" class="textarea" style="min-height:74px" placeholder="Una atmósfera, una conversación, el momento vital en que lo leíste...">${escapeHTML(cl.memory || '')}</textarea>
          </div>
        </div>
      </details>

      <!-- Quick Highlights -->
      <div class="card form-grid">
        <h3 class="serif" style="font-size:1.1rem;font-weight:500">Destacados rápidos</h3>
        <div class="form-row-2">
          <div class="field">
            <label class="field-label" for="clFavChar">${book.type === 'ficcion' ? 'Personaje favorito' : 'Referente / Concepto favorito'}</label>
            <input id="clFavChar" type="text" class="input" placeholder="Ej. Prior Philip" value="${escapeHTML(cl.favCharacter || '')}" />
          </div>
          <div class="field">
            <label class="field-label" for="clFavScene">${book.type === 'ficcion' ? 'Escena favorita' : 'Capítulo / Pasaje favorito'}</label>
            <input id="clFavScene" type="text" class="input" placeholder="Ej. El refugio interior" value="${escapeHTML(cl.favScene || '')}" />
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="clFavQuote">
            <span>Frase favorita</span>
            ${quotes.length ? `<span class="subtle" style="font-weight:400">O elige una de tus citas abajo</span>` : ''}
          </label>
          <textarea id="clFavQuote" class="textarea textarea-editorial" style="min-height:72px" placeholder="La frase que resume el libro para ti...">${escapeHTML(cl.favQuote || '')}</textarea>
          ${quotes.length ? `
            <div class="chip-row" style="margin-top:4px">
              ${quotes.slice(0, 4).map((q, idx) => `
                <button type="button" class="pill pill-btn" data-pick-quote="${escapeHTML(q.content)}">Usar cita #${idx + 1}${q.page ? ` (p.${q.page})` : ''}</button>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div style="display:flex;justify-content:flex-end">
          <button type="submit" class="btn btn-primary">Guardar cierre y valoración</button>
        </div>
      </div>
    </form>
  `;
}

/* ============ TAB 4: READING SESSIONS ============ */

function renderSessionsTab(book) {
  const sessions = [...(book.sessions || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const totalMin = sessions.reduce((acc, s) => acc + (Number(s.durationMinutes) || 0), 0);
  const totalPages = sessions.reduce((acc, s) => acc + (Number(s.pagesRead) || 0), 0);
  const pagesPerHour = totalMin > 0 && totalPages > 0 ? Math.round((totalPages / totalMin) * 60) : null;

  return `
    <div class="form-grid">
      <div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div style="display:flex;gap:22px;flex-wrap:wrap">
          <div>
            <div class="kpi-value" style="font-size:1.35rem">${sessions.length}</div>
            <div class="kpi-label">Sesiones</div>
          </div>
          <div>
            <div class="kpi-value" style="font-size:1.35rem">${formatMinutes(totalMin)}</div>
            <div class="kpi-label">Tiempo registrado</div>
          </div>
          ${pagesPerHour ? `
            <div>
              <div class="kpi-value" style="font-size:1.35rem">${pagesPerHour} <span style="font-size:0.85rem" class="subtle">pág/h</span></div>
              <div class="kpi-label">Velocidad media</div>
            </div>
          ` : ''}
        </div>
        <button class="btn btn-primary btn-sm" id="bdLogSessionBtn">+ Registrar sesión</button>
      </div>

      ${sessions.length ? `
        <div class="entries-list">
          ${sessions.map((s) => `
            <div class="card" style="padding:13px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px">
              <div>
                <div style="font-size:0.9rem;font-weight:500">
                  ${s.pagesRead > 0 ? `<span class="mono" style="color:var(--accent)">+${s.pagesRead} pág.</span> <span class="subtle mono" style="font-size:0.78rem">(${s.startPage} → ${s.endPage})</span>` : 'Sesión de lectura'}
                  ${s.durationMinutes > 0 ? ` · <span>${formatMinutes(s.durationMinutes)}</span>` : ''}
                </div>
                <div class="subtle" style="font-size:0.76rem">${formatDate(s.date)}</div>
              </div>
              <button class="icon-btn" data-delete-session="${s.id}" title="Eliminar sesión" style="color:var(--danger)">
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            </div>
          `).join('')}
        </div>
      ` : `
        <div class="card subtle" style="font-size:0.86rem">
          Cuando actualices tu progreso podrás indicar opcionalmente los minutos de lectura y quedarán registrados aquí.
        </div>
      `}
    </div>
  `;
}

/* ============ WIRE EVENTS ============ */

function wireDetailEvents(container, book, entries, nav) {
  container.querySelector('#bdBackBtn')?.addEventListener('click', () => nav.back());
  container.querySelector('#bdExportMd')?.addEventListener('click', () => {
    exportBookMarkdown(book);
    window.folioToast?.('Archivo Markdown exportado', 'success');
  });
  container.querySelector('#bdEditBtn')?.addEventListener('click', () => openBookFormModal(book));
  container.querySelector('#bdDeleteBtn')?.addEventListener('click', async () => {
    const notesLabel = entries.length === 1 ? '1 nota' : `${entries.length} notas`;
    if (confirm(`¿Eliminar «${book.title}» y sus ${notesLabel}? Podrás deshacerlo o restaurarlo en Archivo durante 48 h.`)) {
      const trashItem = await deleteBook(book.id);
      nav.go('library');
      window.folioToast?.(`«${book.title}» eliminado`, 'info', {
        duration: 10000,
        actionLabel: 'Deshacer',
        onAction: async () => {
          if (!trashItem) return;
          const res = await restoreFromTrash(trashItem.trashId);
          if (res.ok) {
            window.folioToast?.(`«${book.title}» restaurado`, 'success');
            nav.openBook(book.id);
          }
        }
      });
    }
  });

  container.querySelector('#bdRereadBtn')?.addEventListener('click', async () => {
    const next = (Number(book.rereads) || 0) + 1;
    await saveBook({ id: book.id, rereads: next });
    window.folioToast?.(`Relectura #${next} registrada`, 'success');
  });

  container.querySelector('#bdQuickStatus')?.addEventListener('change', async (e) => {
    const nextStatus = e.target.value;
    if (nextStatus === 'finished') {
      detailState.tab = 'closure';
    }
    await saveBook({ id: book.id, status: nextStatus });
    if (nextStatus === 'finished') {
      window.folioToast?.('Marcado como leído · Ya puedes completar el cierre', 'success');
    }
  });

  container.querySelector('#bdAddEntryBtn')?.addEventListener('click', () => {
    openQuickCaptureModal({ bookId: book.id, type: 'reflexion' });
  });

  container.querySelector('#bdUpdateProgressBtn')?.addEventListener('click', () => {
    openProgressModal(book, {
      onFinished: () => {
        detailState.tab = 'closure';
        renderBookDetail(container, nav);
      }
    });
  });

  container.querySelector('#bdLogSessionBtn')?.addEventListener('click', () => {
    openProgressModal(book);
  });

  container.querySelectorAll('[data-bd-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      flushBookDetailAutoSave();
      detailState.tab = btn.dataset.bdTab;
      renderBookDetail(container, nav);
    });
  });

  container.querySelectorAll('[data-entry-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailState.typeFilter = btn.dataset.entryFilter;
      renderBookDetail(container, nav);
    });
  });

  container.querySelectorAll('[data-entry-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailState.sortOrder = btn.dataset.entrySort;
      renderBookDetail(container, nav);
    });
  });

  const detailsMoreEl = container.querySelector('#bdDetailsMore');
  if (detailsMoreEl) {
    const labelEl = detailsMoreEl.querySelector('.detail-more-label');
    const syncDetailsLabel = () => {
      if (labelEl) labelEl.textContent = detailsMoreEl.open ? 'Ocultar detalles' : 'Ver detalles';
    };
    syncDetailsLabel();
    detailsMoreEl.addEventListener('toggle', () => {
      detailState.detailsOpen = detailsMoreEl.open;
      syncDetailsLabel();
    });
  }

  container.querySelectorAll('[data-quick-entry]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openQuickCaptureModal({ bookId: book.id, type: btn.dataset.quickEntry });
    });
  });

  // Spoiler reveal toggle
  container.querySelectorAll('[data-spoiler-toggle]').forEach((wrap) => {
    wrap.addEventListener('click', () => {
      const id = wrap.dataset.spoilerToggle;
      if (detailState.revealedSpoilers.has(id)) {
        detailState.revealedSpoilers.delete(id);
        wrap.classList.add('is-blurred');
      } else {
        detailState.revealedSpoilers.add(id);
        wrap.classList.remove('is-blurred');
      }
    });
  });

  // Toggle spoiler flag on entry
  container.querySelectorAll('[data-toggle-spoiler-flag]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const e = entries.find((x) => x.id === btn.dataset.toggleSpoilerFlag);
      if (!e) return;
      const nextFlag = !e.isSpoiler;
      detailState.revealedSpoilers.delete(e.id);
      await saveEntry({ id: e.id, isSpoiler: nextFlag });
      window.folioToast?.(nextFlag ? 'Nota ocultada como spoiler' : 'Marca de spoiler retirada', 'info');
    });
  });

  // Copy quote
  container.querySelectorAll('[data-copy-entry]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const e = entries.find((x) => x.id === btn.dataset.copyEntry);
      if (!e) return;
      const text = `«${e.content}» — ${book.title} (${book.author || 'Anónimo'})${e.page ? `, p. ${e.page}` : ''}`;
      try {
        await navigator.clipboard.writeText(text);
        window.folioToast?.('Cita copiada al portapapeles', 'success');
      } catch {
        window.folioToast?.('No se pudo copiar automáticamente', 'error');
      }
    });
  });

  // Edit / Delete entry
  container.querySelectorAll('[data-edit-entry]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const e = entries.find((x) => x.id === btn.dataset.editEntry);
      if (e) openQuickCaptureModal({ entry: e });
    });
  });

  container.querySelectorAll('[data-delete-entry]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const trashItem = await deleteEntry(btn.dataset.deleteEntry);
      window.folioToast?.('Nota eliminada', 'info', {
        duration: 10000,
        actionLabel: 'Deshacer',
        onAction: async () => {
          if (!trashItem) return;
          const res = await restoreFromTrash(trashItem.trashId);
          if (res.ok) window.folioToast?.('Nota restaurada', 'success');
        }
      });
    });
  });

  // Action status cycle
  container.querySelectorAll('[data-cycle-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await cycleActionStatus(btn.dataset.cycleAction);
    });
  });

  // Jump to genre in Library
  container.querySelectorAll('[data-jump-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      nav.go('library', { status: 'all', genre: btn.dataset.jumpGenre });
    });
  });

  // Jump to book tag in Library
  container.querySelectorAll('[data-jump-book-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      nav.go('library', { status: 'all', tag: btn.dataset.jumpBookTag });
    });
  });

  // Jump to thematic tag in Explore
  container.querySelectorAll('[data-jump-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      nav.go('explore', { query: `#${btn.dataset.jumpTag}` });
    });
  });

  // Inline reply / re-reflection on entry
  container.querySelectorAll('[data-open-reply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailState.replyingEntryId = btn.dataset.openReply;
      renderBookDetail(container, nav);
      container.querySelector(`[data-reply-form="${btn.dataset.openReply}"] textarea`)?.focus();
    });
  });

  container.querySelectorAll('[data-cancel-reply]').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailState.replyingEntryId = null;
      renderBookDetail(container, nav);
    });
  });

  container.querySelectorAll('[data-reply-form]').forEach((form) => {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const txt = form.querySelector('textarea').value.trim();
      if (!txt) return;
      detailState.replyingEntryId = null;
      await addEntryReflection(form.dataset.replyForm, txt);
      window.folioToast?.('Nota añadida', 'success');
    });
  });

  // Helper for subtle debounced autosave (~1.5s)
  const setAutoSaveLabel = (stateName) => {
    const el = container.querySelector('#autoSaveIndicator');
    if (!el) return;
    el.classList.remove('is-saved', 'is-pending');
    if (stateName === 'pending') {
      el.textContent = 'Guardando…';
      el.classList.add('is-pending');
    } else if (stateName === 'saved') {
      el.textContent = '✓ Guardado';
      el.classList.add('is-saved');
    } else {
      el.textContent = '';
    }
  };

  const scheduleAutoSave = (saveFn) => {
    setAutoSaveLabel('pending');
    pendingAutoSaveFn = saveFn;
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(async () => {
      autoSaveTimer = null;
      const fn = pendingAutoSaveFn;
      pendingAutoSaveFn = null;
      if (fn) {
        await fn();
        setAutoSaveLabel('saved');
      }
    }, 1500);
  };

  // World Notes / Key Ideas Form (with silent autosave)
  const worldForm = container.querySelector('#worldNotesForm');
  if (worldForm) {
    const collectWorldNotes = () => {
      const latest = getBookById(book.id) || book;
      return latest.type === 'ficcion'
        ? {
            ...(latest.worldNotes || {}),
            characters: worldForm.querySelector('#wnCharacters')?.value.trim() || '',
            setting: worldForm.querySelector('#wnSetting')?.value.trim() || '',
            plot: worldForm.querySelector('#wnPlot')?.value.trim() || ''
          }
        : {
            ...(latest.worldNotes || {}),
            keyIdeas: worldForm.querySelector('#wnKeyIdeas')?.value.trim() || ''
          };
    };

    const persistWorldNotesSilent = async () => {
      await saveBook({ id: book.id, worldNotes: collectWorldNotes() }, { silent: true });
    };

    worldForm.querySelectorAll('textarea').forEach((ta) => {
      ta.addEventListener('input', () => scheduleAutoSave(persistWorldNotesSilent));
    });

    worldForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
      pendingAutoSaveFn = null;
      await saveBook({ id: book.id, worldNotes: collectWorldNotes() }, { silent: true });
      setAutoSaveLabel('saved');
      window.folioToast?.('Guardado correctamente', 'success');
    });
  }

  // Closure & 1-10 Ratings Form (with silent autosave)
  const closureForm = container.querySelector('#closureForm');
  if (closureForm) {
    const overallInput = closureForm.querySelector('#clOverallInput');
    const overallDisplay = closureForm.querySelector('#clOverallDisplay');

    const collectClosurePayload = () => {
      const ratingDimensions = {};
      closureForm.querySelectorAll('[data-dim-input]').forEach((s) => {
        if (s.dataset.touched === '1') {
          ratingDimensions[s.dataset.dimInput] = Number(s.value);
        }
      });
      const rawOverall = overallInput.value.trim();
      const ratingOverall = rawOverall === '' ? null : Math.max(1, Math.min(10, Number(rawOverall)));

      const closure = {
        takeaway: closureForm.querySelector('#clTakeaway')?.value.trim() || '',
        learned: closureForm.querySelector('#clLearned')?.value.trim() || '',
        changedMind: closureForm.querySelector('#clChangedMind')?.value.trim() || '',
        memory: closureForm.querySelector('#clMemory')?.value.trim() || '',
        favCharacter: closureForm.querySelector('#clFavChar')?.value.trim() || '',
        favScene: closureForm.querySelector('#clFavScene')?.value.trim() || '',
        favQuote: closureForm.querySelector('#clFavQuote')?.value.trim() || ''
      };
      return { id: book.id, ratingOverall, ratingDimensions, closure };
    };

    const persistClosureSilent = async () => {
      await saveBook(collectClosurePayload(), { silent: true });
    };

    overallInput?.addEventListener('input', () => {
      const v = overallInput.value.trim();
      overallDisplay.innerHTML = `${v || '—'}<span>/10</span>`;
      scheduleAutoSave(persistClosureSilent);
    });

    closureForm.querySelectorAll('[data-dim-input]').forEach((slider) => {
      slider.addEventListener('input', () => {
        slider.dataset.touched = '1';
        const key = slider.dataset.dimInput;
        const lbl = closureForm.querySelector(`[data-dim-label="${key}"]`);
        if (lbl) lbl.textContent = `${slider.value}/10`;
        scheduleAutoSave(persistClosureSilent);
      });
    });

    closureForm.querySelectorAll('[data-dim-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.dimClear;
        const slider = closureForm.querySelector(`[data-dim-input="${key}"]`);
        const lbl = closureForm.querySelector(`[data-dim-label="${key}"]`);
        if (slider) slider.dataset.touched = '0';
        if (lbl) lbl.textContent = '—';
        btn.remove();
        scheduleAutoSave(persistClosureSilent);
      });
    });

    closureForm.querySelector('#clCalcAvg')?.addEventListener('click', () => {
      const vals = [];
      closureForm.querySelectorAll('[data-dim-input]').forEach((s) => {
        if (s.dataset.touched === '1') vals.push(Number(s.value));
      });
      if (!vals.length) {
        window.folioToast?.('Ajusta al menos una dimensión primero', 'info');
        return;
      }
      const avg = Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
      overallInput.value = avg;
      overallDisplay.innerHTML = `${avg}<span>/10</span>`;
      scheduleAutoSave(persistClosureSilent);
    });

    closureForm.querySelectorAll('[data-pick-quote]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const qBox = closureForm.querySelector('#clFavQuote');
        if (qBox) {
          qBox.value = btn.dataset.pickQuote;
          scheduleAutoSave(persistClosureSilent);
        }
      });
    });

    closureForm.querySelectorAll('textarea, input[type="text"]').forEach((field) => {
      field.addEventListener('input', () => scheduleAutoSave(persistClosureSilent));
    });

    closureForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
      pendingAutoSaveFn = null;
      await saveBook(collectClosurePayload());
      window.folioToast?.('Cierre y valoración guardados', 'success');
    });
  }

  // Delete session
  container.querySelectorAll('[data-delete-session]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const trashItem = await deleteSession(book.id, btn.dataset.deleteSession);
      window.folioToast?.('Sesión eliminada', 'info', {
        duration: 10000,
        actionLabel: 'Deshacer',
        onAction: async () => {
          if (!trashItem) return;
          const res = await restoreFromTrash(trashItem.trashId);
          if (res.ok) window.folioToast?.('Sesión restaurada', 'success');
        }
      });
    });
  });
}
