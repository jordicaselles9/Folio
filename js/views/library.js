import {
  state,
  getAllGenres,
  getAllBookTags,
  groupBySeries,
  groupByAuthor,
  getEntriesForBook
} from '../store.js';
import {
  BOOK_FORMATS,
  BOOK_STATUSES,
  BOOK_TYPES,
  calcProgressPercent,
  escapeHTML,
  formatDate,
  formatSeriesLabel,
  renderBookCover
} from '../utils.js';
import { openBookFormModal, openCompareModal } from './modals.js';

const viewState = {
  mode: 'status', // status | series | authors
  status: 'reading', // reading | queue | finished | paused | all
  typeFilter: 'all',
  genreFilter: 'all',
  tagFilter: 'all',
  sort: 'recent'
};

export function setLibraryParams(params = {}) {
  if (params.status) {
    viewState.mode = 'status';
    viewState.status = params.status;
  }
  if (params.mode) viewState.mode = params.mode;
  if (params.genre !== undefined) {
    viewState.mode = 'status';
    viewState.genreFilter = params.genre;
    viewState.tagFilter = 'all';
  }
  if (params.tag !== undefined) {
    viewState.mode = 'status';
    viewState.tagFilter = params.tag;
    viewState.genreFilter = 'all';
  }
}

export function renderLibrary(container, nav) {
  const counts = {
    all: state.books.length,
    reading: state.books.filter((b) => b.status === 'reading').length,
    queue: state.books.filter((b) => b.status === 'queue').length,
    finished: state.books.filter((b) => b.status === 'finished').length,
    paused: state.books.filter((b) => b.status === 'paused').length
  };

  // Auto-select non-empty status on first visit if reading is empty
  if (viewState.mode === 'status' && viewState.status === 'reading' && counts.reading === 0 && counts.all > 0) {
    viewState.status = counts.finished > 0 ? 'finished' : 'all';
  }

  const genres = getAllGenres();
  if (viewState.genreFilter !== 'all' && !genres.some((g) => g.name === viewState.genreFilter)) {
    viewState.genreFilter = 'all';
  }
  const bookTags = getAllBookTags();
  if (viewState.tagFilter !== 'all' && !bookTags.some((t) => t.name.toLowerCase() === viewState.tagFilter.toLowerCase())) {
    viewState.tagFilter = 'all';
  }

  container.innerHTML = `
    <div class="view-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Biblioteca</h1>
          <p class="page-subtitle">${counts.all} ${counts.all === 1 ? 'libro registrado' : 'libros registrados'} · ${counts.finished} terminados</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary btn-sm" id="libAddBookBtn">+ Añadir libro</button>
        </div>
      </div>

      <div class="library-toolbar">
        <div class="library-controls-row">
          <div class="tabs" role="tablist" aria-label="Modo de agrupación">
            <button class="tab-btn ${viewState.mode === 'status' ? 'active' : ''}" data-mode="status">Por estado</button>
            <button class="tab-btn ${viewState.mode === 'series' ? 'active' : ''}" data-mode="series">Por sagas</button>
            <button class="tab-btn ${viewState.mode === 'authors' ? 'active' : ''}" data-mode="authors">Por autores</button>
          </div>

          ${viewState.mode === 'status' ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <select id="libTypeFilter" class="select" style="width:auto;padding:7px 30px 7px 11px;font-size:0.82rem" aria-label="Filtrar por tipo">
                <option value="all" ${viewState.typeFilter === 'all' ? 'selected' : ''}>Ficción y No-ficción</option>
                <option value="ficcion" ${viewState.typeFilter === 'ficcion' ? 'selected' : ''}>Ficción</option>
                <option value="no_ficcion" ${viewState.typeFilter === 'no_ficcion' ? 'selected' : ''}>No-ficción</option>
              </select>
              <select id="libGenreFilter" class="select" style="width:auto;padding:7px 30px 7px 11px;font-size:0.82rem" aria-label="Filtrar por género">
                <option value="all" ${viewState.genreFilter === 'all' ? 'selected' : ''}>Todos los géneros</option>
                ${genres.map((g) => `<option value="${escapeHTML(g.name)}" ${viewState.genreFilter === g.name ? 'selected' : ''}>${escapeHTML(g.name)} (${g.count})</option>`).join('')}
              </select>
              <select id="libSort" class="select" style="width:auto;padding:7px 30px 7px 11px;font-size:0.82rem" aria-label="Ordenar biblioteca">
                <option value="recent" ${viewState.sort === 'recent' ? 'selected' : ''}>Actividad reciente</option>
                <option value="rating" ${viewState.sort === 'rating' ? 'selected' : ''}>Mejor valorados</option>
                <option value="title" ${viewState.sort === 'title' ? 'selected' : ''}>Título A–Z</option>
                <option value="priority" ${viewState.sort === 'priority' ? 'selected' : ''}>Prioridad en cola</option>
              </select>
            </div>
          ` : ''}
        </div>

        ${viewState.mode === 'status' ? `
          <div class="tabs" role="tablist" aria-label="Estados de lectura">
            <button class="tab-btn ${viewState.status === 'reading' ? 'active' : ''}" data-status="reading">Leyendo <span class="tab-count">${counts.reading}</span></button>
            <button class="tab-btn ${viewState.status === 'queue' ? 'active' : ''}" data-status="queue">Cola <span class="tab-count">${counts.queue}</span></button>
            <button class="tab-btn ${viewState.status === 'finished' ? 'active' : ''}" data-status="finished">Leídos <span class="tab-count">${counts.finished}</span></button>
            <button class="tab-btn ${viewState.status === 'paused' ? 'active' : ''}" data-status="paused">Pausados <span class="tab-count">${counts.paused}</span></button>
            <button class="tab-btn ${viewState.status === 'all' ? 'active' : ''}" data-status="all">Todos <span class="tab-count">${counts.all}</span></button>
          </div>

          ${bookTags.length ? `
            <div class="chip-row">
              <button class="pill pill-btn ${viewState.tagFilter === 'all' ? 'active' : ''}" data-book-tag="all">Todas las etiquetas</button>
              ${bookTags.slice(0, 12).map((t) => `
                <button class="pill pill-btn ${viewState.tagFilter.toLowerCase() === t.name.toLowerCase() ? 'active' : ''}" data-book-tag="${escapeHTML(t.name)}">#${escapeHTML(t.name)} <span class="subtle">${t.count}</span></button>
              `).join('')}
            </div>
          ` : ''}
        ` : ''}
      </div>

      <div id="libraryBody">
        ${viewState.mode === 'status' ? renderStatusList() : viewState.mode === 'series' ? renderSeriesView() : renderAuthorsView()}
      </div>
    </div>
  `;

  // Wire controls
  container.querySelector('#libAddBookBtn')?.addEventListener('click', () => {
    openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) });
  });

  container.querySelectorAll('[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.mode = btn.dataset.mode;
      renderLibrary(container, nav);
    });
  });

  container.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.status = btn.dataset.status;
      renderLibrary(container, nav);
    });
  });

  container.querySelectorAll('[data-book-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      viewState.tagFilter = btn.dataset.bookTag;
      renderLibrary(container, nav);
    });
  });

  container.querySelector('#libTypeFilter')?.addEventListener('change', (e) => {
    viewState.typeFilter = e.target.value;
    renderLibrary(container, nav);
  });

  container.querySelector('#libGenreFilter')?.addEventListener('change', (e) => {
    viewState.genreFilter = e.target.value;
    renderLibrary(container, nav);
  });

  container.querySelector('#libSort')?.addEventListener('change', (e) => {
    viewState.sort = e.target.value;
    renderLibrary(container, nav);
  });

  container.querySelectorAll('[data-open-book]').forEach((el) => {
    el.addEventListener('click', () => nav.openBook(el.dataset.openBook));
  });

  container.querySelectorAll('[data-compare-series]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = groupBySeries().find((g) => g.name === btn.dataset.compareSeries);
      if (!group) return;
      openCompareModal({
        title: `Saga: ${group.name}`,
        subtitle: `${group.books.length} entregas ordenadas cronológicamente · Notas y conclusiones comparadas`,
        books: group.books,
        onOpenBook: (id) => nav.openBook(id)
      });
    });
  });

  container.querySelectorAll('[data-compare-author]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const group = groupByAuthor().find((g) => g.name === btn.dataset.compareAuthor);
      if (!group) return;
      openCompareModal({
        title: group.name,
        subtitle: `${group.books.length} ${group.books.length === 1 ? 'libro' : 'libros'} en tu biblioteca`,
        books: group.books,
        onOpenBook: (id) => nav.openBook(id)
      });
    });
  });
}

function renderStatusList() {
  let list = [...state.books];
  if (viewState.status !== 'all') {
    list = list.filter((b) => b.status === viewState.status);
  }
  if (viewState.typeFilter !== 'all') {
    list = list.filter((b) => b.type === viewState.typeFilter);
  }
  if (viewState.genreFilter !== 'all') {
    list = list.filter((b) => (b.genre || '') === viewState.genreFilter);
  }
  if (viewState.tagFilter !== 'all') {
    const tf = viewState.tagFilter.toLowerCase();
    list = list.filter((b) => (b.tags || []).some((t) => t.toLowerCase() === tf));
  }

  list.sort((a, b) => {
    if (viewState.sort === 'rating') {
      return (Number(b.ratingOverall) || -1) - (Number(a.ratingOverall) || -1);
    }
    if (viewState.sort === 'title') {
      return (a.title || '').localeCompare(b.title || '', 'es');
    }
    if (viewState.sort === 'priority') {
      const r = { alta: 0, media: 1, baja: 2 };
      return (r[a.priority] ?? 1) - (r[b.priority] ?? 1);
    }
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  if (!list.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">No hay libros en esta vista</h3>
        <p class="empty-state-desc">Prueba a cambiar de filtro o añade un nuevo libro a tu biblioteca.</p>
      </div>
    `;
  }

  return `
    <div class="book-list-grid">
      ${list.map((b) => {
        const pct = calcProgressPercent(b);
        const series = formatSeriesLabel(b);
        const entriesCount = getEntriesForBook(b.id).length;
        return `
          <article class="book-row-card" data-open-book="${b.id}">
            ${renderBookCover(b)}
            <div class="book-row-body">
              <div class="book-row-head">
                <div class="book-row-title">${escapeHTML(b.title)}</div>
                ${b.ratingOverall !== null && b.ratingOverall !== '' ? `<div class="rating-badge">${b.ratingOverall}<span>/10</span></div>` : ''}
              </div>
              <div class="muted" style="font-size:0.83rem">${escapeHTML(b.author || 'Sin autor')}</div>

              <div class="chip-row" style="margin-top:2px">
                ${series ? `<span class="pill pill-accent">${escapeHTML(series)}</span>` : ''}
                ${b.genre ? `<span class="pill">${escapeHTML(b.genre)}</span>` : ''}
                <span class="pill">${BOOK_TYPES[b.type]?.label || 'Ficción'}</span>
                <span class="pill">${BOOK_FORMATS[b.format]?.label || 'Físico'}</span>
                ${b.rereads ? `<span class="pill">×${b.rereads} relect.</span>` : ''}
                ${entriesCount ? `<span class="pill">${entriesCount} notas</span>` : ''}
              </div>

              ${b.status === 'reading' ? `
                <div style="margin-top:6px">
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                  <div class="subtle mono" style="font-size:0.72rem;margin-top:3px">${pct}% ${b.totalPages ? `· p. ${b.currentPage || 0}/${b.totalPages}` : ''}</div>
                </div>
              ` : ''}

              ${b.status === 'finished' && (b.endDate || b.startDate) ? `
                <div class="subtle" style="font-size:0.76rem;margin-top:auto">
                  ${b.startDate ? formatDate(b.startDate) : ''}${b.startDate && b.endDate ? ' → ' : ''}${b.endDate ? formatDate(b.endDate) : ''}
                </div>
              ` : ''}

              ${b.status === 'queue' && b.queueReason ? `
                <div class="book-meta-note">«${escapeHTML(b.queueReason)}»</div>
              ` : ''}

              ${b.status === 'paused' && b.pauseReason ? `
                <div class="book-meta-note">Motivo: ${escapeHTML(b.pauseReason)}</div>
              ` : ''}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;
}

function renderSeriesView() {
  const groups = groupBySeries();
  if (!groups.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Aún no tienes sagas registradas</h3>
        <p class="empty-state-desc">Al añadir o editar un libro, rellena el campo <strong>Saga</strong> y su <strong>número de entrega</strong> (ej. Kingsbridge #2) para agruparlos aquí en orden de lectura.</p>
      </div>
    `;
  }

  return `
    <div class="group-stack">
      ${groups.map((g) => `
        <section class="group-card">
          <div class="group-card-header">
            <div>
              <h2 class="group-card-title">${escapeHTML(g.name)}</h2>
              <div class="muted" style="font-size:0.82rem">
                ${g.books.length} ${g.books.length === 1 ? 'entrega' : 'entregas'} · ${g.finished} ${g.finished === 1 ? 'leída' : 'leídas'}${g.avgRating !== null ? ` · Nota media ${g.avgRating.toFixed(1)}/10` : ''}
              </div>
            </div>
            <button class="btn btn-secondary btn-sm" data-compare-series="${escapeHTML(g.name)}">Comparar notas</button>
          </div>
          <div class="group-books-strip">
            ${g.books.map((b) => `
              <div class="group-book-mini" data-open-book="${b.id}">
                ${renderBookCover(b, 'book-cover-sm')}
                <div style="min-width:0;flex:1">
                  <div style="font-size:0.72rem;color:var(--accent)" class="mono">
                    ${b.seriesOrder !== '' && b.seriesOrder !== null ? `Entrega #${b.seriesOrder}` : 'Saga'} · ${BOOK_STATUSES[b.status]?.short || ''}
                  </div>
                  <div class="serif" style="font-size:0.96rem;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(b.title)}</div>
                  <div class="subtle" style="font-size:0.75rem">${b.ratingOverall ? `Nota ${b.ratingOverall}/10` : `${getEntriesForBook(b.id).length} apuntes`}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `).join('')}
    </div>
  `;
}

function renderAuthorsView() {
  const groups = groupByAuthor();
  if (!groups.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Sin autores aún</h3>
        <p class="empty-state-desc">Añade tus primeros libros para verlos organizados por autor.</p>
      </div>
    `;
  }

  return `
    <div class="group-stack">
      ${groups.map((g) => `
        <section class="group-card">
          <div class="group-card-header">
            <div>
              <h2 class="group-card-title">${escapeHTML(g.name)}</h2>
              <div class="muted" style="font-size:0.82rem">
                ${g.books.length} ${g.books.length === 1 ? 'libro' : 'libros'} · ${g.finished} ${g.finished === 1 ? 'leído' : 'leídos'}${g.avgRating !== null ? ` · Media ${g.avgRating.toFixed(1)}/10` : ''}
              </div>
            </div>
            <button class="btn btn-secondary btn-sm" data-compare-author="${escapeHTML(g.name)}">Ver notas y citas</button>
          </div>
          <div class="group-books-strip">
            ${g.books.map((b) => `
              <div class="group-book-mini" data-open-book="${b.id}">
                ${renderBookCover(b, 'book-cover-sm')}
                <div style="min-width:0;flex:1">
                  <div class="serif" style="font-size:0.96rem;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(b.title)}</div>
                  <div class="subtle" style="font-size:0.75rem">
                    ${BOOK_STATUSES[b.status]?.short || ''}${b.series ? ` · ${escapeHTML(formatSeriesLabel(b))}` : ''}${b.ratingOverall ? ` · ${b.ratingOverall}/10` : ''}
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `).join('')}
    </div>
  `;
}
