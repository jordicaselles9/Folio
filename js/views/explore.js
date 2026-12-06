import {
  state,
  searchAll,
  getBookById,
  getAllThematicTags,
  getPendingActions,
  cycleActionStatus
} from '../store.js';
import {
  ACTION_STATES,
  ENTRY_TYPES,
  escapeHTML,
  formatDate,
  renderBookCover
} from '../utils.js';
import { highlightPlain, renderMarkdown } from '../markdown.js';

const exploreState = {
  tab: 'search', // search | quotes | tags | actions
  query: '',
  quoteTag: 'all',
  revealedSpoilers: new Set()
};

export function setExploreParams(params = {}) {
  if (params.query !== undefined) {
    exploreState.query = params.query;
    exploreState.tab = 'search';
  }
  if (params.tab) exploreState.tab = params.tab;
}

export function renderExplore(container, nav, { focusInput = false } = {}) {
  const allQuotes = state.entries.filter((e) => e.type === 'cita');
  const allTags = getAllThematicTags();
  const actions = getPendingActions();
  const activeActionsCount = actions.filter((a) => a.actionStatus !== 'integrada').length;

  container.innerHTML = `
    <div class="view-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Explorar</h1>
          <p class="page-subtitle">Busca en toda tu biblioteca, cruza etiquetas temáticas y repasa citas o acciones.</p>
        </div>
      </div>

      <div class="search-box-wrap">
        <svg class="search-box-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="globalSearchInput" type="search" class="search-input-lg" placeholder="Buscar por título, autor, cita, reflexión o #etiqueta..." value="${escapeHTML(exploreState.query)}" />
        ${exploreState.query ? `
          <button class="icon-btn search-clear-btn" id="clearGlobalSearch" aria-label="Limpiar búsqueda">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        ` : ''}
      </div>

      <div class="tabs" role="tablist" style="margin-bottom:18px">
        <button class="tab-btn ${exploreState.tab === 'search' ? 'active' : ''}" data-ex-tab="search">Buscador</button>
        <button class="tab-btn ${exploreState.tab === 'quotes' ? 'active' : ''}" data-ex-tab="quotes">Citas <span class="tab-count">${allQuotes.length}</span></button>
        <button class="tab-btn ${exploreState.tab === 'tags' ? 'active' : ''}" data-ex-tab="tags">Temas <span class="tab-count">${allTags.length}</span></button>
        <button class="tab-btn ${exploreState.tab === 'actions' ? 'active' : ''}" data-ex-tab="actions">Acciones <span class="tab-count">${activeActionsCount}</span></button>
      </div>

      <div id="exploreBody">
        ${exploreState.tab === 'search' ? renderSearchResults()
          : exploreState.tab === 'quotes' ? renderQuotesIndex(allQuotes, allTags)
          : exploreState.tab === 'tags' ? renderTagsIndex(allTags)
          : renderActionsIndex(actions)}
      </div>
    </div>
  `;

  const searchInput = container.querySelector('#globalSearchInput');
  if (focusInput && searchInput) {
    setTimeout(() => {
      searchInput.focus();
      searchInput.select();
    }, 30);
  }

  searchInput?.addEventListener('input', (e) => {
    exploreState.query = e.target.value;
    if (exploreState.query.trim() && exploreState.tab !== 'search') {
      exploreState.tab = 'search';
    }
    const pos = e.target.selectionStart;
    renderExplore(container, nav);
    const next = container.querySelector('#globalSearchInput');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  container.querySelector('#clearGlobalSearch')?.addEventListener('click', () => {
    exploreState.query = '';
    renderExplore(container, nav, { focusInput: true });
  });

  container.querySelectorAll('[data-ex-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      exploreState.tab = btn.dataset.exTab;
      renderExplore(container, nav);
    });
  });

  container.querySelectorAll('[data-open-book]').forEach((el) => {
    el.addEventListener('click', () => nav.openBook(el.dataset.openBook));
  });

  container.querySelectorAll('[data-search-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      exploreState.query = `#${btn.dataset.searchTag}`;
      exploreState.tab = 'search';
      renderExplore(container, nav);
    });
  });

  container.querySelectorAll('[data-quote-tag]').forEach((btn) => {
    btn.addEventListener('click', () => {
      exploreState.quoteTag = btn.dataset.quoteTag;
      renderExplore(container, nav);
    });
  });

  container.querySelectorAll('[data-spoiler-toggle]').forEach((wrap) => {
    wrap.addEventListener('click', () => {
      const id = wrap.dataset.spoilerToggle;
      if (exploreState.revealedSpoilers.has(id)) {
        exploreState.revealedSpoilers.delete(id);
        wrap.classList.add('is-blurred');
      } else {
        exploreState.revealedSpoilers.add(id);
        wrap.classList.remove('is-blurred');
      }
    });
  });

  container.querySelectorAll('[data-cycle-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await cycleActionStatus(btn.dataset.cycleAction);
    });
  });
}

function renderSearchResults() {
  const q = exploreState.query.trim();
  if (!q) {
    const tags = getAllThematicTags().slice(0, 10);
    return `
      <div class="card">
        <p class="muted" style="font-size:0.9rem;margin-bottom:${tags.length ? '14px' : '0'}">
          Escribe cualquier palabra, autor, saga o etiqueta temática (ej. <code class="mono">#propósito</code>) para buscar instantáneamente en todos tus libros, citas y reflexiones.
        </p>
        ${tags.length ? `
          <div class="section-label" style="margin-bottom:8px">Etiquetas frecuentes</div>
          <div class="chip-row">
            ${tags.map((t) => `<button class="tag-chip" data-search-tag="${escapeHTML(t.name)}">#${escapeHTML(t.name)} <span class="subtle">${t.count}</span></button>`).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  const { books, entries } = searchAll(q);
  if (!books.length && !entries.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Sin coincidencias para «${escapeHTML(q)}»</h3>
        <p class="empty-state-desc">Prueba con otra palabra clave, autor o etiqueta temática.</p>
      </div>
    `;
  }

  const cleanQ = q.replace(/^#/, '');

  return `
    ${books.length ? `
      <div class="section-heading" style="margin-top:0">
        <span class="section-label">Libros (${books.length})</span>
      </div>
      <div class="book-list-grid" style="margin-bottom:22px">
        ${books.map((b) => `
          <div class="book-row-card" data-open-book="${b.id}">
            ${renderBookCover(b, 'book-cover-sm')}
            <div class="book-row-body">
              <div class="book-row-title" style="font-size:1rem">${highlightPlain(b.title, cleanQ)}</div>
              <div class="muted" style="font-size:0.82rem">${highlightPlain(b.author || '', cleanQ)}</div>
              ${b.closure?.takeaway ? `<div class="book-meta-note">${highlightPlain(b.closure.takeaway.slice(0, 120), cleanQ)}</div>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    ` : ''}

    ${entries.length ? `
      <div class="section-heading">
        <span class="section-label">Citas y apuntes (${entries.length})</span>
      </div>
      <div class="entries-list">
        ${entries.map((e) => renderCrossEntryCard(e, cleanQ)).join('')}
      </div>
    ` : ''}
  `;
}

function renderQuotesIndex(quotes, allTags) {
  const quoteTagNames = new Set();
  for (const q of quotes) {
    for (const t of q.tags || []) quoteTagNames.add(t);
  }
  const filterTags = allTags.filter((t) => quoteTagNames.has(t.name));
  const list = exploreState.quoteTag === 'all'
    ? quotes
    : quotes.filter((q) => (q.tags || []).some((t) => t.toLowerCase() === exploreState.quoteTag.toLowerCase()));

  if (!quotes.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Tu archivo de citas está vacío</h3>
        <p class="empty-state-desc">Usa la captura relámpago (+) mientras lees para ir construyendo tu cuaderno de citas.</p>
      </div>
    `;
  }

  return `
    ${filterTags.length ? `
      <div class="chip-row" style="margin-bottom:14px">
        <button class="pill pill-btn ${exploreState.quoteTag === 'all' ? 'active' : ''}" data-quote-tag="all">Todas (${quotes.length})</button>
        ${filterTags.map((t) => `<button class="pill pill-btn ${exploreState.quoteTag === t.name ? 'active' : ''}" data-quote-tag="${escapeHTML(t.name)}">#${escapeHTML(t.name)}</button>`).join('')}
      </div>
    ` : ''}
    <div class="entries-list">
      ${list.map((e) => renderCrossEntryCard(e)).join('')}
    </div>
  `;
}

function renderTagsIndex(allTags) {
  if (!allTags.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Sin etiquetas temáticas todavía</h3>
        <p class="empty-state-desc">Añade etiquetas como <strong>#propósito</strong>, <strong>#amor</strong> o <strong>#valores</strong> a tus apuntes para conectar ideas entre libros distintos.</p>
      </div>
    `;
  }

  return `
    <div class="tag-cloud-grid">
      ${allTags.map((t) => `
        <button class="tag-stat-card" data-search-tag="${escapeHTML(t.name)}">
          <span style="font-size:0.96rem;font-weight:500;color:var(--accent)">#${escapeHTML(t.name)}</span>
          <span class="subtle" style="font-size:0.78rem">
            ${t.count} ${t.count === 1 ? 'apunte' : 'apuntes'} · ${t.bookCount} ${t.bookCount === 1 ? 'libro' : 'libros'}
          </span>
        </button>
      `).join('')}
    </div>
  `;
}

function renderActionsIndex(actions) {
  if (!actions.length) {
    return `
      <div class="empty-state">
        <h3 class="empty-state-title">Sin acciones registradas</h3>
        <p class="empty-state-desc">Cuando leas no-ficción, guarda apuntes de tipo <strong>Aprendizaje / Acción</strong> para seguir aquí lo que quieres llevar a la práctica.</p>
      </div>
    `;
  }

  return `
    <div class="entries-list">
      ${actions.map((e) => renderCrossEntryCard(e)).join('')}
    </div>
  `;
}

function renderCrossEntryCard(entry, highlightQuery = '') {
  const book = getBookById(entry.bookId);
  const isBlurred = Boolean(entry.isSpoiler && !exploreState.revealedSpoilers.has(entry.id));
  const isQuote = entry.type === 'cita';
  const isAction = entry.type === 'accion';
  const actionState = ACTION_STATES[entry.actionStatus] || ACTION_STATES.pendiente;

  return `
    <article class="entry-card">
      <div class="entry-head">
        <div class="entry-meta">
          <span class="type-badge type-${entry.type}">${ENTRY_TYPES[entry.type]?.label || entry.type}</span>
          ${book ? `<button style="color:var(--text-primary);font-weight:500" data-open-book="${book.id}">${escapeHTML(book.title)}</button>` : ''}
          ${entry.page ? `<span class="mono">· p. ${entry.page}</span>` : ''}
          <span>· ${formatDate(entry.createdAt)}</span>
        </div>
        ${book ? `<button class="btn btn-ghost btn-xs" data-open-book="${book.id}">Abrir →</button>` : ''}
      </div>

      ${entry.isSpoiler ? `
        <div class="spoiler-wrap ${isBlurred ? 'is-blurred' : ''}" data-spoiler-toggle="${entry.id}">
          <div class="spoiler-content md-body ${isQuote ? 'md-quote' : ''}">
            ${renderMarkdown(entry.content, highlightQuery)}
          </div>
          <div class="spoiler-overlay">
            <span class="spoiler-pill">Spoiler oculto · Toca para revelar</span>
          </div>
        </div>
      ` : `
        <div class="md-body ${isQuote ? 'md-quote' : ''}">
          ${renderMarkdown(entry.content, highlightQuery)}
        </div>
      `}

      <div class="entry-footer">
        <div class="chip-row">
          ${isAction ? `
            <button class="action-status-btn ${actionState.id}" data-cycle-action="${entry.id}">
              ${actionState.id === 'integrada' ? '✓' : actionState.id === 'en_practica' ? '◐' : '○'} ${actionState.label}
            </button>
          ` : ''}
          ${(entry.tags || []).map((t) => `<button class="tag-chip" data-search-tag="${escapeHTML(t)}">#${escapeHTML(t)}</button>`).join('')}
        </div>
        ${book?.author ? `<span class="subtle" style="font-size:0.75rem">${escapeHTML(book.author)}</span>` : ''}
      </div>
    </article>
  `;
}
