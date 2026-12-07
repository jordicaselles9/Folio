import {
  state,
  getReadingBooks,
  computeReadingPace,
  getCurrentEcho,
  pickNextEcho,
  addEntryReflection,
  computeXP,
  loadSampleData,
  getSampleBooks,
  clearSampleBooks
} from '../store.js';
import {
  BOOK_FORMATS,
  ENTRY_TYPES,
  calcProgressPercent,
  escapeHTML,
  formatDate,
  formatSeriesLabel,
  renderBookCover
} from '../utils.js';
import { renderMarkdown } from '../markdown.js';
import {
  getActiveTimer,
  getTimerForBook,
  getElapsedMs,
  getElapsedMinutes,
  formatElapsedClock,
  startTimer,
  pauseTimer,
  toggleTimer,
  clearTimer
} from '../timer.js';
import { openBookFormModal, openProgressModal, openQuickCaptureModal } from './modals.js';

let reflectingEcho = false;
let timerIntervalId = null;

export function cleanupHomeTimer() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function startHomeClockLoop(container) {
  cleanupHomeTimer();
  const active = getActiveTimer();
  if (!active || !active.running) return;
  timerIntervalId = setInterval(() => {
    const cur = getActiveTimer();
    if (!cur || !cur.running) {
      cleanupHomeTimer();
      return;
    }
    const clockEl = container.querySelector(`[data-timer-clock="${cur.bookId}"]`);
    if (clockEl) {
      clockEl.textContent = formatElapsedClock(getElapsedMs(cur));
    } else {
      cleanupHomeTimer();
    }
  }, 1000);
}

export function renderHome(container, nav) {
  const reading = getReadingBooks();
  const xp = computeXP();
  const echo = getCurrentEcho();

  if (!state.books.length) {
    cleanupHomeTimer();
    container.innerHTML = `
      <div class="view-container">
        <div class="page-header">
          <div>
            <h1 class="page-title">Tu espacio de lectura</h1>
            <p class="page-subtitle">Un refugio tranquilo para tus libros, citas y reflexiones.</p>
          </div>
        </div>
        <div class="empty-state">
          <h2 class="empty-state-title">Tu mesilla está vacía</h2>
          <p class="empty-state-desc">
            Añade el libro que estás leyendo ahora o carga cuatro lecturas de ejemplo para explorar el diario, los spoilers, las sagas, los «Ecos» y las estadísticas.
          </p>
          <div class="empty-state-actions">
            <button class="btn btn-primary" id="emptyAddBook">Añadir mi primer libro</button>
            <button class="btn btn-secondary" id="emptyLoadSample">Explorar con libros de ejemplo</button>
          </div>
        </div>
      </div>
    `;
    container.querySelector('#emptyAddBook')?.addEventListener('click', () => {
      openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) });
    });
    container.querySelector('#emptyLoadSample')?.addEventListener('click', async () => {
      await loadSampleData();
      window.folioToast?.('Biblioteca de ejemplo cargada', 'info');
    });
    return;
  }

  const sampleBooks = getSampleBooks();

  const queueTop = state.books
    .filter((b) => b.status === 'queue')
    .sort((a, b) => {
      const rank = { alta: 0, media: 1, baja: 2 };
      return (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1);
    })
    .slice(0, 3);

  container.innerHTML = `
    <div class="view-container">
      <div class="home-greeting-bar">
        <div>
          <h1 class="page-title">En la mesilla</h1>
          <p class="page-subtitle">${reading.length ? `${reading.length} ${reading.length === 1 ? 'lectura activa' : 'lecturas activas'}` : 'Sin lecturas en curso ahora mismo'}</p>
        </div>
        <div class="page-actions">
          <button class="xp-pill-inline" id="homeXpBtn" title="Ver nivel y estadísticas">
            <span style="font-size:0.78rem;color:var(--text-primary);font-weight:500">Nv. ${xp.level} · ${escapeHTML(xp.title)}</span>
            <span class="xp-pill-bar"><span style="width:${xp.progressPct}%"></span></span>
            <span class="mono" style="font-size:0.72rem;color:var(--accent)">${xp.totalXp} XP</span>
          </button>
          <button class="btn btn-secondary btn-sm" id="homeAddBookBtn">+ Libro</button>
        </div>
      </div>

      ${reading.length ? `
        <div class="reading-grid">
          ${reading.map((book) => {
            const pct = calcProgressPercent(book);
            const pace = computeReadingPace(book);
            const series = formatSeriesLabel(book);
            const bookTimer = getTimerForBook(book.id);
            const elapsedStr = bookTimer ? formatElapsedClock(getElapsedMs(bookTimer)) : '';
            return `
              <article class="reading-card">
                <div class="reading-card-top" data-open-book="${book.id}">
                  ${renderBookCover(book)}
                  <div class="reading-card-info">
                    <div>
                      <div class="reading-book-title">${escapeHTML(book.title)}</div>
                      <div class="reading-book-author">${escapeHTML(book.author || 'Autor desconocido')}</div>
                      <div class="chip-row" style="margin-top:6px">
                        ${series ? `<span class="pill pill-accent">${escapeHTML(series)}</span>` : ''}
                        <span class="pill">${BOOK_FORMATS[book.format]?.label || 'Físico'}</span>
                        ${book.rereads ? `<span class="pill">Relectura ×${book.rereads}</span>` : ''}
                      </div>
                    </div>
                    <div>
                      <div class="reading-progress-meta">
                        <span class="mono muted">${book.totalPages ? `p. ${book.currentPage || 0} / ${book.totalPages}` : 'Progreso'}</span>
                        <span class="mono" style="color:var(--accent)">${pct}%</span>
                      </div>
                      <div class="progress-track">
                        <div class="progress-fill" style="width:${pct}%"></div>
                      </div>
                      ${pace ? `
                        <div class="reading-pace-line">
                          A tu ritmo actual (~${pace.pagesPerDay} pág/día), lo acabarías en ~${pace.estDays} ${pace.estDays === 1 ? 'día' : 'días'}
                        </div>
                      ` : ''}
                    </div>
                  </div>
                </div>
                ${bookTimer ? `
                  <div class="session-timer-bar">
                    <div class="session-timer-left">
                      <span class="timer-dot ${bookTimer.running ? 'running' : ''}"></span>
                      <span class="timer-clock" data-timer-clock="${book.id}">${elapsedStr}</span>
                      <span class="timer-state-label">${bookTimer.running ? 'Leyendo…' : 'En pausa'}</span>
                    </div>
                    <div class="session-timer-controls">
                      <button class="btn btn-ghost btn-xs" data-timer-toggle="${book.id}" title="${bookTimer.running ? 'Pausar sesión' : 'Reanudar sesión'}">
                        ${bookTimer.running ? 'Pausar' : 'Reanudar'}
                      </button>
                      <button class="btn btn-primary btn-xs" data-timer-stop="${book.id}" title="Detener y registrar progreso">
                        Terminar
                      </button>
                      <button class="icon-btn" style="width:26px;height:26px" data-timer-discard="${book.id}" title="Descartar cronómetro" aria-label="Descartar cronómetro">
                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
                      </button>
                    </div>
                  </div>
                ` : ''}
                <div class="reading-card-actions">
                  <button class="btn btn-secondary btn-sm" data-update-progress="${book.id}">Actualizar pág.</button>
                  ${!bookTimer ? `
                    <button class="btn btn-ghost btn-sm" data-timer-start="${book.id}" title="Iniciar cronómetro de sesión">
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
                      <span>Sesión</span>
                    </button>
                  ` : ''}
                  <button class="btn btn-ghost btn-sm" data-quick-type="cita" data-quick-book="${book.id}">+ Cita</button>
                  <button class="btn btn-ghost btn-sm" data-quick-type="reflexion" data-quick-book="${book.id}">+ Nota</button>
                  <button class="btn btn-ghost btn-sm" style="margin-left:auto" data-open-book="${book.id}">Diario →</button>
                </div>
              </article>
            `;
          }).join('')}
        </div>
      ` : `
        <div class="card" style="text-align:center;padding:30px 18px">
          <p class="serif" style="font-size:1.15rem;margin-bottom:6px">No tienes ningún libro abierto ahora mismo</p>
          <p class="muted" style="font-size:0.86rem;margin-bottom:14px">Puedes empezar uno de tu cola o añadir una nueva lectura.</p>
          <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" id="homeStartNew">Añadir lectura</button>
            <button class="btn btn-secondary btn-sm" id="homeGoQueue">Ver mi cola</button>
          </div>
        </div>
      `}

      <!-- Ecos de lectura -->
      <div class="section-heading">
        <span class="section-label">Ecos de lecturas anteriores</span>
        ${echo ? `<button class="btn btn-ghost btn-xs" id="nextEchoBtn">Otro eco ↻</button>` : ''}
      </div>

      ${echo ? `
        <section class="echo-card">
          <div class="echo-header">
            <span class="type-badge type-${echo.entry.type}">${ENTRY_TYPES[echo.entry.type]?.label || 'Eco'}</span>
            <div style="display:flex;gap:6px;align-items:center">
              ${echo.entry.page ? `<span class="mono subtle" style="font-size:0.75rem">p. ${echo.entry.page}</span>` : ''}
              <button class="btn btn-ghost btn-xs" id="toggleEchoReflect">${reflectingEcho ? 'Cerrar' : 'Reflexionar hoy'}</button>
            </div>
          </div>

          <div class="md-body ${echo.entry.type === 'cita' ? 'md-quote' : ''}">
            ${renderMarkdown(echo.entry.content)}
          </div>

          <div class="echo-source">
            <button class="muted" data-open-book="${echo.book?.id || ''}" style="text-align:left">
              <strong style="color:var(--text-primary);font-weight:500">${escapeHTML(echo.book?.title || '')}</strong> · ${escapeHTML(echo.book?.author || '')}
            </button>
            <span class="subtle" style="font-size:0.74rem">${formatDate(echo.entry.createdAt)}</span>
          </div>

          ${echo.entry.reflections?.length ? `
            <div class="echo-reflections">
              ${echo.entry.reflections.map((r) => `
                <div class="echo-reflection-item">
                  <span class="mono subtle" style="font-size:0.7rem">${formatDate(r.date)} · </span>
                  <span>${escapeHTML(r.text)}</span>
                </div>
              `).join('')}
            </div>
          ` : ''}

          ${reflectingEcho ? `
            <form id="echoReflectForm" class="echo-reflect-form">
              <textarea id="echoReflectText" class="textarea" style="min-height:76px" placeholder="¿Cómo resuena esta idea contigo hoy?" required></textarea>
              <div style="display:flex;justify-content:flex-end;gap:8px">
                <button type="button" class="btn btn-ghost btn-sm" id="cancelEchoReflect">Cancelar</button>
                <button type="submit" class="btn btn-primary btn-sm">Guardar re-reflexión</button>
              </div>
            </form>
          ` : ''}
        </section>
      ` : `
        <div class="card subtle" style="font-size:0.86rem">
          ${state.prefs?.echoesGenre && state.prefs.echoesGenre !== 'all'
            ? `No hay citas ni preguntas en el género <strong>${escapeHTML(state.prefs.echoesGenre)}</strong> todavía. Puedes ajustar este filtro en <strong>Archivo y Datos</strong>.`
            : 'Guarda algunas <strong>citas</strong> o <strong>preguntas</strong> en tus libros y aquí aparecerán de vez en cuando para dialogar con tus lecturas pasadas.'}
        </div>
      `}

      ${queueTop.length ? `
        <div class="section-heading">
          <span class="section-label">Próximas en tu cola</span>
          <button class="btn btn-ghost btn-xs" id="seeAllQueueBtn">Ver biblioteca →</button>
        </div>
        <div class="book-list-grid">
          ${queueTop.map((b) => `
            <div class="book-row-card" data-open-book="${b.id}">
              ${renderBookCover(b, 'book-cover-sm')}
              <div class="book-row-body">
                <div class="book-row-head">
                  <div class="book-row-title" style="font-size:0.98rem">${escapeHTML(b.title)}</div>
                  <span class="pill ${b.priority === 'alta' ? 'pill-accent' : ''}">${b.priority === 'alta' ? 'Prioridad alta' : b.priority === 'baja' ? 'Baja' : 'Media'}</span>
                </div>
                <div class="muted" style="font-size:0.8rem">${escapeHTML(b.author || '')}</div>
                ${b.queueReason ? `<div class="book-meta-note">«${escapeHTML(b.queueReason)}»</div>` : ''}
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
      ${sampleBooks.length ? `
        <div class="sample-notice-bar">
          <span class="subtle" style="font-size:0.8rem">
            ${sampleBooks.length === 1 ? 'Hay 1 libro de ejemplo en tu biblioteca.' : `Hay ${sampleBooks.length} libros de ejemplo en tu biblioteca.`}
          </span>
          <button type="button" class="btn btn-ghost btn-xs" id="homeClearSampleBtn">Limpiar libros de ejemplo</button>
        </div>
      ` : ''}
    </div>
  `;

  // Wire events
  container.querySelector('#homeXpBtn')?.addEventListener('click', () => nav.go('archive'));
  container.querySelector('#homeAddBookBtn')?.addEventListener('click', () => openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) }));
  container.querySelector('#homeStartNew')?.addEventListener('click', () => openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) }));
  container.querySelector('#homeGoQueue')?.addEventListener('click', () => nav.go('library', { status: 'queue' }));
  container.querySelector('#seeAllQueueBtn')?.addEventListener('click', () => nav.go('library', { status: 'queue' }));

  container.querySelector('#homeClearSampleBtn')?.addEventListener('click', async () => {
    const count = sampleBooks.length;
    const label = count === 1 ? 'el libro de ejemplo y sus apuntes' : `los ${count} libros de ejemplo y sus apuntes`;
    if (!confirm(`¿Quitar ${label}? Tus propios libros no se tocarán.`)) return;
    const res = await clearSampleBooks();
    window.folioToast?.(
      res.removedBooks === 1 ? 'Libro de ejemplo eliminado' : `${res.removedBooks} libros de ejemplo eliminados`,
      'info'
    );
  });

  container.querySelectorAll('[data-open-book]').forEach((el) => {
    el.addEventListener('click', () => {
      if (el.dataset.openBook) nav.openBook(el.dataset.openBook);
    });
  });

  container.querySelectorAll('[data-update-progress]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const book = state.books.find((b) => b.id === btn.dataset.updateProgress);
      const bookTimer = getTimerForBook(book?.id);
      const prefill = bookTimer && getElapsedMs(bookTimer) >= 15000 ? getElapsedMinutes(bookTimer) : null;
      openProgressModal(book, {
        initialMinutes: prefill,
        onSaved: (updated) => {
          if (bookTimer) {
            clearTimer();
            if (updated?.status !== 'finished') renderHome(container, nav);
          }
        },
        onFinished: (updated) => nav.openBook(updated.id, { tab: 'closure' })
      });
    });
  });

  // Reading Session Timer Controls
  container.querySelectorAll('[data-timer-start]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.timerStart;
      const existing = getActiveTimer();
      if (existing && existing.bookId !== targetId && getElapsedMs(existing) >= 60000) {
        if (!confirm('Hay otra sesión cronometrada en curso. ¿Deseas sustituirla por este libro?')) {
          return;
        }
      }
      startTimer(targetId);
      renderHome(container, nav);
    });
  });

  container.querySelectorAll('[data-timer-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleTimer(btn.dataset.timerToggle);
      renderHome(container, nav);
    });
  });

  container.querySelectorAll('[data-timer-stop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const bookId = btn.dataset.timerStop;
      const paused = pauseTimer();
      const minutes = getElapsedMinutes(paused);
      const book = state.books.find((b) => b.id === bookId);
      renderHome(container, nav);
      if (book) {
        openProgressModal(book, {
          initialMinutes: minutes,
          onSaved: (updated) => {
            clearTimer();
            if (updated?.status !== 'finished') renderHome(container, nav);
          },
          onFinished: (updated) => nav.openBook(updated.id, { tab: 'closure' })
        });
      }
    });
  });

  container.querySelectorAll('[data-timer-discard]').forEach((btn) => {
    btn.addEventListener('click', () => {
      clearTimer();
      renderHome(container, nav);
    });
  });

  startHomeClockLoop(container);

  container.querySelectorAll('[data-quick-book]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openQuickCaptureModal({
        bookId: btn.dataset.quickBook,
        type: btn.dataset.quickType || 'cita'
      });
    });
  });

  container.querySelector('#nextEchoBtn')?.addEventListener('click', () => {
    reflectingEcho = false;
    pickNextEcho();
    renderHome(container, nav);
  });

  container.querySelector('#toggleEchoReflect')?.addEventListener('click', () => {
    reflectingEcho = !reflectingEcho;
    renderHome(container, nav);
    if (reflectingEcho) {
      setTimeout(() => container.querySelector('#echoReflectText')?.focus(), 40);
    }
  });

  container.querySelector('#cancelEchoReflect')?.addEventListener('click', () => {
    reflectingEcho = false;
    renderHome(container, nav);
  });

  container.querySelector('#echoReflectForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const txt = container.querySelector('#echoReflectText')?.value.trim();
    if (!txt || !echo) return;
    reflectingEcho = false;
    await addEntryReflection(echo.entry.id, txt);
    window.folioToast?.('Re-reflexión añadida al eco', 'success');
  });
}
