import {
  state,
  saveBook,
  saveEntry,
  updateBookProgress,
  getBookById,
  getReadingBooks,
  getEntriesForBook,
  getAllBookTags,
  getAllAuthors,
  getAllSeries,
  getContextualThematicTags
} from '../store.js';
import {
  ALL_PRESET_GENRES,
  BOOK_FORMATS,
  BOOK_GENRES,
  BOOK_STATUSES,
  BOOK_TYPES,
  ENTRY_TYPES,
  calcProgressPercent,
  escapeHTML,
  formatSeriesLabel,
  parseTagsInput,
  renderBookCover,
  todayISO
} from '../utils.js';
import { renderMarkdown } from '../markdown.js';
import { searchBooksOnline } from '../bookSearch.js';

let activeOnClose = null;

export function closeModal() {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  root.classList.remove('open');
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '';
  document.body.style.overflow = '';
  if (activeOnClose) {
    const fn = activeOnClose;
    activeOnClose = null;
    fn();
  }
}

export function openModal({ title, bodyHTML, footerHTML = '', onMount, onClose, maxWidth = 600 }) {
  const root = document.getElementById('modalRoot');
  if (!root) return;
  activeOnClose = onClose || null;

  root.innerHTML = `
    <div class="modal-sheet" style="max-width:${maxWidth}px" role="dialog" aria-modal="true" aria-label="${escapeHTML(title)}">
      <div class="modal-header">
        <h2 class="modal-title">${escapeHTML(title)}</h2>
        <button type="button" class="icon-btn" id="modalCloseBtn" aria-label="Cerrar">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div class="modal-body">${bodyHTML}</div>
      ${footerHTML ? `
        <div class="modal-footer">
          <div id="modalErrorBanner" class="form-error-banner" role="alert"></div>
          <div class="modal-footer-actions">${footerHTML}</div>
        </div>
      ` : ''}
    </div>
  `;

  root.classList.add('open');
  root.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
  root.querySelector('#modalCloseBtn')?.addEventListener('click', closeModal);

  if (onMount) onMount(root);
}

function showModalError(root, message, invalidEl = null) {
  root.querySelectorAll('.input-error').forEach((el) => el.classList.remove('input-error'));
  const banner = root.querySelector('#modalErrorBanner');
  if (banner) {
    banner.textContent = message;
    banner.classList.add('visible');
  }
  if (invalidEl) {
    const parentDetails = invalidEl.closest('details');
    if (parentDetails && !parentDetails.open) parentDetails.open = true;
    invalidEl.classList.add('input-error');
    invalidEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    invalidEl.focus();
  }
}

function clearModalError(root) {
  root.querySelectorAll('.input-error').forEach((el) => el.classList.remove('input-error'));
  const banner = root.querySelector('#modalErrorBanner');
  if (banner) {
    banner.textContent = '';
    banner.classList.remove('visible');
  }
}

function parseOptionalNumber(raw, { allowDecimal = false, min = 0, label = 'Este campo' } = {}) {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return { ok: true, empty: true, value: '' };
  const normalized = allowDecimal ? trimmed.replace(',', '.') : trimmed;
  const pattern = allowDecimal ? /^-?\d+(?:\.\d+)?$/ : /^-?\d+$/;
  if (!pattern.test(normalized)) {
    return {
      ok: false,
      error: allowDecimal
        ? `El campo «${label}» debe ser un número válido (ej. 1, 2 o 1.5).`
        : `El campo «${label}» debe ser un número entero válido (sin letras ni decimales).`
    };
  }
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < min) {
    return { ok: false, error: `El campo «${label}» no puede ser menor que ${min}.` };
  }
  return { ok: true, empty: false, value: num };
}

function formatErrorDetails(err) {
  if (!err) return 'Error desconocido';
  const name = err.name ? `${err.name}: ` : '';
  return `${name}${err.message || String(err)}`;
}

/* ============ 1. CAPTURA RELÁMPAGO & NOTE EDITOR ============ */

export function openQuickCaptureModal({ bookId = null, type = 'cita', entry = null, onSaved = null } = {}) {
  if (!state.books.length) {
    openBookFormModal(null);
    return;
  }

  const isEdit = Boolean(entry);
  const reading = getReadingBooks();
  const initialBookId = isEdit
    ? entry.bookId
    : (bookId || reading[0]?.id || state.books[0]?.id);
  const initialBook = getBookById(initialBookId) || state.books[0];
  let selectedType = isEdit ? entry.type : type;
  const initialPage = isEdit
    ? (entry.page ?? '')
    : (initialBook?.currentPage || '');

  const bookOptions = [...reading, ...state.books.filter((b) => b.status !== 'reading')]
    .map((b) => {
      const prefix = b.status === 'reading' ? '● ' : '';
      return `<option value="${b.id}" ${b.id === initialBook?.id ? 'selected' : ''}>${prefix}${escapeHTML(b.title)} — ${escapeHTML(b.author || 'Sin autor')}</option>`;
    })
    .join('');

  const typeButtons = Object.values(ENTRY_TYPES)
    .map((t) => `<button type="button" class="type-select-btn ${t.id === selectedType ? 'active' : ''}" data-type="${t.id}">${t.label}</button>`)
    .join('');

  openModal({
    title: isEdit ? 'Editar apunte' : 'Captura relámpago',
    bodyHTML: `
      <form id="quickCaptureForm" class="form-grid" novalidate>
        <div class="field">
          <label class="field-label" for="qcBook">Libro</label>
          <select id="qcBook" class="select" ${isEdit ? 'disabled' : ''}>${bookOptions}</select>
        </div>

        <div class="field">
          <span class="field-label">Tipo de anotación</span>
          <div class="type-selector" id="qcTypeSelector">${typeButtons}</div>
        </div>

        <div class="field">
          <div class="field-label">
            <label for="qcContent">Contenido *</label>
            <div class="md-toolbar" role="toolbar" aria-label="Formato rápido">
              <button type="button" class="md-tool-btn" data-md-fmt="bold" title="Negrita"><strong>B</strong></button>
              <button type="button" class="md-tool-btn" data-md-fmt="italic" title="Cursiva"><em>I</em></button>
              <button type="button" class="md-tool-btn" data-md-fmt="underline" title="Subrayado"><span style="text-decoration:underline;text-underline-offset:2px">U</span></button>
              <button type="button" class="md-tool-btn" data-md-fmt="list" title="Lista">•</button>
            </div>
          </div>
          <textarea id="qcContent" class="textarea ${selectedType === 'cita' ? 'textarea-editorial' : ''}" placeholder="${escapeHTML(ENTRY_TYPES[selectedType]?.placeholder || '')}">${escapeHTML(isEdit ? entry.content : '')}</textarea>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label class="field-label" for="qcPage">Página</label>
            <input id="qcPage" type="text" inputmode="numeric" class="input mono" placeholder="Ej. 142" value="${escapeHTML(initialPage)}" />
          </div>
          <div class="field">
            <label class="field-label" for="qcChapter">Capítulo / Parte (opcional)</label>
            <input id="qcChapter" type="text" class="input" placeholder="Ej. Cap. 7" value="${escapeHTML(isEdit ? entry.chapter : '')}" />
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="qcTags">
            <span>Etiquetas temáticas (separadas por coma)</span>
            <span id="qcTagContextHint" class="subtle" style="font-weight:400"></span>
          </label>
          <input id="qcTags" type="text" class="input" placeholder="#propósito, #amor, #valores" value="${escapeHTML(isEdit ? (entry.tags || []).map((t) => `#${t}`).join(', ') : '')}" />
          <div id="qcTagSuggestions" class="chip-row" style="margin-top:4px"></div>
        </div>

        <label class="toggle-row">
          <div>
            <div style="font-size:0.86rem;font-weight:500">Contiene spoiler</div>
            <div class="subtle" style="font-size:0.75rem">Difumina esta nota hasta que hagas clic para revelarla</div>
          </div>
          <span class="toggle-switch">
            <input type="checkbox" id="qcSpoiler" ${isEdit && entry.isSpoiler ? 'checked' : ''} />
            <span class="toggle-slider"></span>
          </span>
        </label>
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-ghost" id="qcCancel">Cancelar</button>
      <button type="button" id="qcSubmitBtn" class="btn btn-primary">${isEdit ? 'Guardar cambios' : 'Guardar apunte'}</button>
    `,
    onMount: (root) => {
      const form = root.querySelector('#quickCaptureForm');
      const bookSelect = root.querySelector('#qcBook');
      const contentEl = root.querySelector('#qcContent');
      const pageEl = root.querySelector('#qcPage');
      const tagsEl = root.querySelector('#qcTags');
      const tagSuggestionsEl = root.querySelector('#qcTagSuggestions');
      const tagContextHintEl = root.querySelector('#qcTagContextHint');
      const submitBtn = root.querySelector('#qcSubmitBtn');
      let submitting = false;

      setTimeout(() => contentEl?.focus(), 60);
      root.querySelector('#qcCancel')?.addEventListener('click', closeModal);

      form?.addEventListener('input', () => clearModalError(root));

      // Quick Markdown formatting toolbar (B, I, U, List)
      const applyFormat = (fmt) => {
        if (!contentEl) return;
        const val = contentEl.value;
        const start = contentEl.selectionStart ?? val.length;
        const end = contentEl.selectionEnd ?? val.length;
        const selected = val.slice(start, end);

        let replacement = '';
        let nextSelStart = start;
        let nextSelEnd = end;

        if (fmt === 'bold' || fmt === 'italic' || fmt === 'underline') {
          const marker = fmt === 'bold' ? '**' : fmt === 'italic' ? '*' : '++';
          if (selected) {
            replacement = `${marker}${selected}${marker}`;
            nextSelStart = start + marker.length;
            nextSelEnd = nextSelStart + selected.length;
          } else {
            replacement = `${marker}${marker}`;
            nextSelStart = start + marker.length;
            nextSelEnd = nextSelStart;
          }
        } else if (fmt === 'list') {
          if (selected) {
            const lines = selected.split('\n').map((l) => (l.trim() ? `- ${l.replace(/^[-*•]\s+/, '')}` : l));
            replacement = lines.join('\n');
            nextSelStart = start;
            nextSelEnd = start + replacement.length;
          } else {
            const lineStart = val.lastIndexOf('\n', start - 1) + 1;
            const beforeCursorOnLine = val.slice(lineStart, start);
            const prefix = beforeCursorOnLine.trim() === '' ? '- ' : '\n- ';
            replacement = prefix;
            nextSelStart = start + prefix.length;
            nextSelEnd = nextSelStart;
          }
        }

        contentEl.value = val.slice(0, start) + replacement + val.slice(end);
        contentEl.focus();
        contentEl.setSelectionRange(nextSelStart, nextSelEnd);
      };

      root.querySelectorAll('[data-md-fmt]').forEach((btn) => {
        // Keep textarea selection alive on desktop click
        btn.addEventListener('mousedown', (ev) => ev.preventDefault());
        btn.addEventListener('click', () => applyFormat(btn.dataset.mdFmt));
      });

      // Contextual #tag suggestions filtered by book's main genre & live input
      const renderContextualTags = () => {
        if (!tagSuggestionsEl) return;
        const activeBookId = isEdit ? entry.bookId : bookSelect.value;
        const raw = tagsEl?.value || '';
        const parts = raw.split(',');
        const partial = parts[parts.length - 1].trim();
        const existingLower = new Set(parseTagsInput(raw).map((t) => t.toLowerCase()));

        const { genre, isContextual, tags } = getContextualThematicTags(activeBookId, partial, 8);
        const visibleTags = tags.filter((t) => !existingLower.has(t.name.toLowerCase()) || partial.replace(/^#+/, '').toLowerCase() === t.name.toLowerCase());

        if (tagContextHintEl) {
          if (visibleTags.length && isContextual && genre) {
            tagContextHintEl.textContent = `Sugeridas para ${genre}`;
          } else if (visibleTags.length) {
            tagContextHintEl.textContent = 'Etiquetas usadas';
          } else {
            tagContextHintEl.textContent = '';
          }
        }

        if (!visibleTags.length) {
          tagSuggestionsEl.innerHTML = '';
          return;
        }

        tagSuggestionsEl.innerHTML = visibleTags
          .map((t) => `<button type="button" class="tag-chip qc-tag-suggest" data-tag="${escapeHTML(t.name)}">#${escapeHTML(t.name)}</button>`)
          .join('');

        tagSuggestionsEl.querySelectorAll('.qc-tag-suggest').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tag = btn.dataset.tag;
            const rawParts = (tagsEl.value || '').split(',');
            // Replace trailing partial token if user was typing one
            if (rawParts.length && rawParts[rawParts.length - 1].trim()) {
              rawParts.pop();
            }
            const current = parseTagsInput(rawParts.join(','));
            if (!current.some((t) => t.toLowerCase() === tag.toLowerCase())) {
              current.push(tag);
            }
            tagsEl.value = current.map((t) => `#${t}`).join(', ') + ', ';
            tagsEl.focus();
            renderContextualTags();
          });
        });
      };

      renderContextualTags();
      tagsEl?.addEventListener('input', renderContextualTags);

      bookSelect?.addEventListener('change', () => {
        if (!isEdit) {
          const bk = getBookById(bookSelect.value);
          if (bk && bk.currentPage) pageEl.value = bk.currentPage;
          else pageEl.value = '';
        }
        renderContextualTags();
      });

      root.querySelectorAll('.type-select-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedType = btn.dataset.type;
          root.querySelectorAll('.type-select-btn').forEach((b) => b.classList.toggle('active', b === btn));
          contentEl.placeholder = ENTRY_TYPES[selectedType]?.placeholder || '';
          contentEl.classList.toggle('textarea-editorial', selectedType === 'cita');
        });
      });

      const handleCaptureSubmit = async () => {
        if (submitting) return;
        clearModalError(root);

        const content = contentEl.value.trim();
        if (!content) {
          showModalError(root, 'El campo «Contenido» es obligatorio.', contentEl);
          return;
        }

        const pageParsed = parseOptionalNumber(pageEl.value, { allowDecimal: false, min: 0, label: 'Página' });
        if (!pageParsed.ok) {
          showModalError(root, pageParsed.error, pageEl);
          return;
        }

        submitting = true;
        if (submitBtn) submitBtn.disabled = true;

        try {
          const payload = {
            bookId: isEdit ? entry.bookId : bookSelect.value,
            type: selectedType,
            content,
            page: pageParsed.empty ? '' : pageParsed.value,
            chapter: root.querySelector('#qcChapter').value.trim(),
            tags: parseTagsInput(tagsEl.value),
            isSpoiler: root.querySelector('#qcSpoiler').checked
          };
          if (isEdit) payload.id = entry.id;
          const saved = await saveEntry(payload);
          closeModal();
          window.folioToast?.(isEdit ? 'Apunte actualizado' : 'Apunte guardado en tu diario', 'success');
          if (onSaved) onSaved(saved);
        } catch (err) {
          console.error('[Folio] Error al guardar apunte:', err);
          submitting = false;
          if (submitBtn) submitBtn.disabled = false;
          const msg = `Error al guardar el apunte (${formatErrorDetails(err)})`;
          showModalError(root, msg);
          window.folioToast?.(msg, 'error');
        }
      };

      submitBtn?.addEventListener('click', handleCaptureSubmit);
      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        handleCaptureSubmit();
      });
    }
  });
}

/* ============ 2. ADD / EDIT BOOK MODAL ============ */

export function openBookFormModal(existingBook = null, { onSaved = null } = {}) {
  const isEdit = Boolean(existingBook);
  const b = existingBook || {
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
    totalPages: '',
    currentPage: '',
    rereads: 0,
    startDate: todayISO(),
    endDate: '',
    priority: 'media',
    queueReason: '',
    pauseReason: '',
    ratingOverall: ''
  };

  const knownBookTags = getAllBookTags().slice(0, 8);
  const knownAuthors = getAllAuthors();
  const knownSeries = getAllSeries();

  const currentGenre = (b.genre || '').trim();
  const isCustomGenre = Boolean(currentGenre && !ALL_PRESET_GENRES.some((g) => g.toLowerCase() === currentGenre.toLowerCase()));
  const matchedPresetGenre = !isCustomGenre && currentGenre
    ? ALL_PRESET_GENRES.find((g) => g.toLowerCase() === currentGenre.toLowerCase()) || ''
    : '';

  openModal({
    title: isEdit ? 'Editar libro' : 'Nuevo libro',
    maxWidth: 640,
    bodyHTML: `
      <form id="bookForm" class="form-grid" novalidate>
        <div class="book-lookup-box">
          <div class="field-label" style="margin:0">
            <span>Autocompletar ficha y portada (opcional)</span>
            <span class="subtle" style="font-weight:400">Google Books / Open Library</span>
          </div>
          <div class="book-lookup-row">
            <input id="bfLookupQuery" type="search" class="input" style="padding:8px 11px" placeholder="Busca un título o autor…" value="${escapeHTML(isEdit ? `${b.title} ${b.author}`.trim() : '')}" />
            <button type="button" id="bfLookupBtn" class="btn btn-secondary btn-sm">Buscar</button>
          </div>
          <div id="bfLookupStatus" class="subtle" style="font-size:0.76rem;display:none"></div>
          <div id="bfLookupResults" class="book-lookup-results" style="display:none"></div>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label class="field-label" for="bfTitle">Título *</label>
            <input id="bfTitle" type="text" class="input" placeholder="Ej. Los pilares de la Tierra" value="${escapeHTML(b.title)}" />
          </div>
          <div class="field">
            <label class="field-label" for="bfAuthor">Autor</label>
            <input id="bfAuthor" type="text" list="bfAuthorList" class="input" placeholder="Ej. Ken Follett" value="${escapeHTML(b.author)}" />
            <datalist id="bfAuthorList">
              ${knownAuthors.map((a) => `<option value="${escapeHTML(a)}"></option>`).join('')}
            </datalist>
          </div>
        </div>

        <div class="form-row-2">
          <div class="field">
            <label class="field-label" for="bfStatus">Estado</label>
            <select id="bfStatus" class="select">
              ${Object.values(BOOK_STATUSES).map((s) => `<option value="${s.id}" ${b.status === s.id ? 'selected' : ''}>${s.label}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="bfTotalPages">Páginas</label>
            <input id="bfTotalPages" type="text" inputmode="numeric" class="input mono" placeholder="320" value="${escapeHTML(b.totalPages || '')}" />
          </div>
        </div>

        <details class="collapsible modal-more-details" id="bfMoreDetails">
          <summary>
            <span>Más detalles (opcional)</span>
            <span class="subtle" style="font-size:0.76rem">Género, saga, portada…<span class="collapsible-chevron" aria-hidden="true">▾</span></span>
          </summary>
          <div class="collapsible-body form-grid">
            <div class="form-row-3">
              <div class="field">
                <label class="field-label" for="bfType">Tipo</label>
                <select id="bfType" class="select">
                  ${Object.values(BOOK_TYPES).map((t) => `<option value="${t.id}" ${b.type === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label" for="bfFormat">Formato</label>
                <select id="bfFormat" class="select">
                  ${Object.values(BOOK_FORMATS).map((f) => `<option value="${f.id}" ${b.format === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label class="field-label" for="bfCurrentPage">Página actual</label>
                <input id="bfCurrentPage" type="text" inputmode="numeric" class="input mono" placeholder="0" value="${escapeHTML(b.currentPage || '')}" />
              </div>
            </div>

            <div class="form-row-2">
              <div class="field">
                <label class="field-label" for="bfGenre">Género principal</label>
                <select id="bfGenre" class="select">
                  <option value="">Sin especificar</option>
                  <optgroup label="Ficción">
                    ${BOOK_GENRES.ficcion.map((g) => `<option value="${escapeHTML(g)}" ${matchedPresetGenre === g ? 'selected' : ''}>${escapeHTML(g)}</option>`).join('')}
                  </optgroup>
                  <optgroup label="No-ficción">
                    ${BOOK_GENRES.no_ficcion.map((g) => `<option value="${escapeHTML(g)}" ${matchedPresetGenre === g ? 'selected' : ''}>${escapeHTML(g)}</option>`).join('')}
                  </optgroup>
                  <option value="__custom__" ${isCustomGenre ? 'selected' : ''}>Otro género…</option>
                </select>
              </div>
              <div class="field" id="bfGenreCustomField" style="display:${isCustomGenre ? 'flex' : 'none'}">
                <label class="field-label" for="bfGenreCustom">Especifica el género</label>
                <input id="bfGenreCustom" type="text" class="input" placeholder="Ej. Novela negra, Teatro..." value="${escapeHTML(isCustomGenre ? currentGenre : '')}" />
              </div>
            </div>

            <div class="form-row-3">
              <div class="field" style="grid-column: span 2">
                <label class="field-label" for="bfSeries">Saga (opcional)</label>
                <input id="bfSeries" type="text" list="bfSeriesList" class="input" placeholder="Ej. Kingsbridge" value="${escapeHTML(b.series || '')}" />
                <datalist id="bfSeriesList">
                  ${knownSeries.map((s) => `<option value="${escapeHTML(s)}"></option>`).join('')}
                </datalist>
              </div>
              <div class="field">
                <label class="field-label" for="bfSeriesOrder">Entrega #</label>
                <input id="bfSeriesOrder" type="text" inputmode="decimal" class="input mono" placeholder="2" value="${escapeHTML(b.seriesOrder ?? '')}" />
              </div>
            </div>

            <div class="form-row-2">
              <div class="field">
                <label class="field-label" for="bfTags">Etiquetas libres (separadas por coma)</label>
                <input id="bfTags" type="text" class="input" placeholder="imprescindible, verano, regalo..." value="${escapeHTML((b.tags || []).join(', '))}" />
                ${knownBookTags.length ? `
                  <div class="chip-row" style="margin-top:4px">
                    ${knownBookTags.map((t) => `<button type="button" class="tag-chip bf-tag-suggest" data-tag="${escapeHTML(t.name)}">${escapeHTML(t.name)}</button>`).join('')}
                  </div>
                ` : ''}
              </div>
              <div class="field">
                <label class="field-label" for="bfRereads">Relecturas</label>
                <input id="bfRereads" type="text" inputmode="numeric" class="input mono" value="${escapeHTML(b.rereads || 0)}" />
              </div>
            </div>

            <!-- Status-specific dynamic fields -->
            <div id="bfDatesRow" class="form-row-2">
              <div class="field">
                <label class="field-label" for="bfStartDate">Fecha de inicio</label>
                <input id="bfStartDate" type="date" class="input mono" value="${escapeHTML(b.startDate || '')}" />
              </div>
              <div class="field" id="bfEndDateField">
                <label class="field-label" for="bfEndDate">Fecha de fin</label>
                <input id="bfEndDate" type="date" class="input mono" value="${escapeHTML(b.endDate || '')}" />
              </div>
            </div>

            <div id="bfQueueBlock" class="form-grid" style="display:none">
              <div class="field">
                <label class="field-label" for="bfPriority">Prioridad en cola</label>
                <select id="bfPriority" class="select">
                  <option value="alta" ${b.priority === 'alta' ? 'selected' : ''}>Alta — Próxima lectura</option>
                  <option value="media" ${b.priority === 'media' || !b.priority ? 'selected' : ''}>Media</option>
                  <option value="baja" ${b.priority === 'baja' ? 'selected' : ''}>Baja — Algún día</option>
                </select>
              </div>
              <div class="field">
                <label class="field-label" for="bfQueueReason">¿Por qué quieres leerlo?</label>
                <textarea id="bfQueueReason" class="textarea" style="min-height:74px" placeholder="Quién te lo recomendó o qué te llamó la atención...">${escapeHTML(b.queueReason || '')}</textarea>
              </div>
            </div>

            <div id="bfPauseBlock" class="field" style="display:none">
              <label class="field-label" for="bfPauseReason">Nota de pausa / abandono</label>
              <textarea id="bfPauseReason" class="textarea" style="min-height:74px" placeholder="¿Por qué lo dejaste o cuándo te gustaría retomarlo?">${escapeHTML(b.pauseReason || '')}</textarea>
            </div>

            <div class="field">
              <label class="field-label" for="bfCoverUrl">
                <span>URL de portada (opcional)</span>
                <span class="subtle" style="font-weight:400">Vacío = portada automática</span>
              </label>
              <div class="cover-url-preview-row">
                <div id="bfCoverPreview" class="cover-mini-preview" style="display:${b.coverUrl ? 'block' : 'none'}">
                  ${b.coverUrl ? `<img src="${escapeHTML(b.coverUrl)}" alt="" onerror="this.parentElement.style.display='none'" />` : ''}
                </div>
                <input id="bfCoverUrl" type="text" inputmode="url" class="input" placeholder="https://..." value="${escapeHTML(b.coverUrl || '')}" />
              </div>
            </div>
          </div>
        </details>
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-ghost" id="bfCancel">Cancelar</button>
      <button type="button" id="bfSubmitBtn" class="btn btn-primary">${isEdit ? 'Guardar cambios' : 'Añadir libro'}</button>
    `,
    onMount: (root) => {
      const form = root.querySelector('#bookForm');
      const statusSel = root.querySelector('#bfStatus');
      const datesRow = root.querySelector('#bfDatesRow');
      const endDateField = root.querySelector('#bfEndDateField');
      const queueBlock = root.querySelector('#bfQueueBlock');
      const pauseBlock = root.querySelector('#bfPauseBlock');
      const genreSel = root.querySelector('#bfGenre');
      const genreCustomField = root.querySelector('#bfGenreCustomField');
      const genreCustomInput = root.querySelector('#bfGenreCustom');
      const tagsInput = root.querySelector('#bfTags');
      const submitBtn = root.querySelector('#bfSubmitBtn');
      let submitting = false;

      const syncVisibility = () => {
        const st = statusSel.value;
        queueBlock.style.display = st === 'queue' ? 'grid' : 'none';
        pauseBlock.style.display = st === 'paused' ? 'flex' : 'none';
        datesRow.style.display = st === 'queue' ? 'none' : 'grid';
        endDateField.style.display = st === 'finished' ? 'flex' : 'none';
      };
      syncVisibility();
      statusSel.addEventListener('change', syncVisibility);

      genreSel?.addEventListener('change', () => {
        const showCustom = genreSel.value === '__custom__';
        if (genreCustomField) genreCustomField.style.display = showCustom ? 'flex' : 'none';
        if (showCustom) genreCustomInput?.focus();
      });

      form?.addEventListener('input', () => clearModalError(root));

      root.querySelectorAll('.bf-tag-suggest').forEach((btn) => {
        btn.addEventListener('click', () => {
          const t = btn.dataset.tag;
          const cur = parseTagsInput(tagsInput.value);
          if (!cur.some((x) => x.toLowerCase() === t.toLowerCase())) {
            cur.push(t);
            tagsInput.value = cur.join(', ');
          }
        });
      });

      root.querySelector('#bfCancel')?.addEventListener('click', closeModal);
      if (window.matchMedia('(min-width: 769px) and (pointer: fine)').matches) {
        setTimeout(() => root.querySelector('#bfTitle')?.focus(), 50);
      }

      // Live mini preview for cover URL
      const coverUrlInput = root.querySelector('#bfCoverUrl');
      const coverPreviewBox = root.querySelector('#bfCoverPreview');
      const updateCoverPreview = (rawUrl) => {
        if (!coverPreviewBox) return;
        const val = String(rawUrl || '').trim();
        if (!val) {
          coverPreviewBox.style.display = 'none';
          coverPreviewBox.innerHTML = '';
          return;
        }
        const safeUrl = /^https?:\/\//i.test(val) || val.startsWith('data:') ? val : `https://${val}`;
        coverPreviewBox.style.display = 'block';
        coverPreviewBox.innerHTML = `<img src="${escapeHTML(safeUrl)}" alt="" onerror="this.parentElement.style.display='none'" />`;
      };
      coverUrlInput?.addEventListener('input', () => updateCoverPreview(coverUrlInput.value));

      // Online Book & Cover Lookup (Google Books / Open Library)
      const lookupInput = root.querySelector('#bfLookupQuery');
      const lookupBtn = root.querySelector('#bfLookupBtn');
      const lookupStatus = root.querySelector('#bfLookupStatus');
      const lookupResultsBox = root.querySelector('#bfLookupResults');
      let lastLookupResults = [];

      const runLookup = async () => {
        const q = (lookupInput?.value || root.querySelector('#bfTitle')?.value || '').trim();
        if (!q || q.length < 2) {
          if (lookupStatus) {
            lookupStatus.style.display = 'block';
            lookupStatus.textContent = 'Escribe al menos 2 caracteres para buscar en el catálogo.';
          }
          lookupInput?.focus();
          return;
        }
        if (lookupBtn) {
          lookupBtn.disabled = true;
          lookupBtn.textContent = 'Buscando…';
        }
        if (lookupStatus) {
          lookupStatus.style.display = 'block';
          lookupStatus.textContent = 'Consultando Google Books / Open Library…';
        }
        if (lookupResultsBox) {
          lookupResultsBox.style.display = 'none';
          lookupResultsBox.innerHTML = '';
        }

        const res = await searchBooksOnline(q);

        if (lookupBtn) {
          lookupBtn.disabled = false;
          lookupBtn.textContent = 'Buscar';
        }

        if (!res.ok) {
          if (lookupStatus) {
            lookupStatus.style.display = 'block';
            lookupStatus.textContent = res.error || 'No se pudo completar la búsqueda.';
          }
          return;
        }

        lastLookupResults = res.results || [];
        if (!lastLookupResults.length) {
          if (lookupStatus) {
            lookupStatus.style.display = 'block';
            lookupStatus.textContent = 'Sin coincidencias. Puedes rellenar los datos a mano.';
          }
          return;
        }

        if (lookupStatus) {
          lookupStatus.style.display = 'block';
          lookupStatus.textContent = `${lastLookupResults.length} resultados (${res.source}) · Toca uno para rellenar la ficha:`;
        }
        if (lookupResultsBox) {
          lookupResultsBox.style.display = 'flex';
          lookupResultsBox.innerHTML = lastLookupResults.map((item, idx) => `
            <button type="button" class="book-lookup-item" data-lookup-pick="${idx}">
              ${item.coverUrl
                ? `<img class="book-lookup-thumb" src="${escapeHTML(item.coverUrl)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=book-lookup-thumb>Aa</div>'" />`
                : `<div class="book-lookup-thumb">Aa</div>`}
              <div style="min-width:0;flex:1">
                <div class="serif" style="font-size:0.95rem;font-weight:500;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(item.title)}</div>
                <div class="muted" style="font-size:0.78rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                  ${escapeHTML(item.author || 'Autor desconocido')}${item.year ? ` · ${escapeHTML(item.year)}` : ''}${item.totalPages ? ` · ${item.totalPages} pág.` : ''}
                </div>
              </div>
            </button>
          `).join('');

          lookupResultsBox.querySelectorAll('[data-lookup-pick]').forEach((pickBtn) => {
            pickBtn.addEventListener('click', () => {
              const picked = lastLookupResults[Number(pickBtn.dataset.lookupPick)];
              if (!picked) return;
              const titleInput = root.querySelector('#bfTitle');
              const authorInput = root.querySelector('#bfAuthor');
              const pagesInput = root.querySelector('#bfTotalPages');
              const typeSelect = root.querySelector('#bfType');

              if (titleInput && picked.title) titleInput.value = picked.title;
              if (authorInput && picked.author) authorInput.value = picked.author;
              if (pagesInput && picked.totalPages) pagesInput.value = picked.totalPages;
              if (coverUrlInput && picked.coverUrl) {
                coverUrlInput.value = picked.coverUrl;
                updateCoverPreview(picked.coverUrl);
              }
              if (picked.typeHint && typeSelect && !isEdit) {
                typeSelect.value = picked.typeHint;
              }
              if (picked.genreHint && genreSel && (!genreSel.value || !isEdit)) {
                genreSel.value = picked.genreHint;
                if (genreCustomField) genreCustomField.style.display = 'none';
              }

              lookupResultsBox.style.display = 'none';
              if (lookupStatus) {
                lookupStatus.textContent = `Ficha rellenada desde ${picked.source}. Revisa y guarda.`;
              }
              clearModalError(root);
            });
          });
        }
      };

      lookupBtn?.addEventListener('click', runLookup);
      lookupInput?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          ev.stopPropagation();
          runLookup();
        }
      });

      const handleBookSubmit = async () => {
        if (submitting) return;
        clearModalError(root);

        const titleEl = root.querySelector('#bfTitle');
        const authorEl = root.querySelector('#bfAuthor');
        const seriesOrderEl = root.querySelector('#bfSeriesOrder');
        const totalPagesEl = root.querySelector('#bfTotalPages');
        const currentPageEl = root.querySelector('#bfCurrentPage');
        const rereadsEl = root.querySelector('#bfRereads');
        const startDateEl = root.querySelector('#bfStartDate');
        const endDateEl = root.querySelector('#bfEndDate');
        const coverUrlEl = root.querySelector('#bfCoverUrl');

        const title = titleEl.value.trim();
        if (!title) {
          showModalError(root, 'El campo «Título» es obligatorio.', titleEl);
          return;
        }

        const seriesOrderParsed = parseOptionalNumber(seriesOrderEl.value, {
          allowDecimal: true,
          min: 0,
          label: 'Entrega #'
        });
        if (!seriesOrderParsed.ok) {
          showModalError(root, seriesOrderParsed.error, seriesOrderEl);
          return;
        }

        const totalPagesParsed = parseOptionalNumber(totalPagesEl.value, {
          allowDecimal: false,
          min: 0,
          label: 'Páginas totales'
        });
        if (!totalPagesParsed.ok) {
          showModalError(root, totalPagesParsed.error, totalPagesEl);
          return;
        }

        const currentPageParsed = parseOptionalNumber(currentPageEl.value, {
          allowDecimal: false,
          min: 0,
          label: 'Página actual'
        });
        if (!currentPageParsed.ok) {
          showModalError(root, currentPageParsed.error, currentPageEl);
          return;
        }

        const totalPages = totalPagesParsed.empty ? 0 : totalPagesParsed.value;
        const currentPage = currentPageParsed.empty ? 0 : currentPageParsed.value;
        if (totalPages > 0 && currentPage > totalPages) {
          showModalError(root, `«Página actual» (${currentPage}) no puede ser mayor que «Páginas totales» (${totalPages}).`, currentPageEl);
          return;
        }

        const rereadsParsed = parseOptionalNumber(rereadsEl.value, {
          allowDecimal: false,
          min: 0,
          label: 'Relecturas'
        });
        if (!rereadsParsed.ok) {
          showModalError(root, rereadsParsed.error, rereadsEl);
          return;
        }

        const startDate = startDateEl.value.trim();
        const endDate = endDateEl.value.trim();
        if (statusSel.value === 'finished' && startDate && endDate && endDate < startDate) {
          showModalError(root, 'La «Fecha de fin» no puede ser anterior a la «Fecha de inicio».', endDateEl);
          return;
        }

        let coverUrl = coverUrlEl.value.trim();
        if (coverUrl) {
          if (/\s/.test(coverUrl)) {
            showModalError(root, 'La «URL de portada» no debe contener espacios (déjala vacía para usar la portada automática).', coverUrlEl);
            return;
          }
          if (!/^https?:\/\//i.test(coverUrl) && !coverUrl.startsWith('data:')) {
            coverUrl = `https://${coverUrl}`;
          }
          if (!coverUrl.startsWith('data:')) {
            try {
              const parsedUrl = new URL(coverUrl);
              if (!parsedUrl.hostname || !parsedUrl.hostname.includes('.')) {
                throw new Error('Dominio incompleto');
              }
            } catch {
              showModalError(root, 'La «URL de portada» no parece una dirección web válida (ej. https://ejemplo.com/portada.jpg).', coverUrlEl);
              return;
            }
          }
        }

        const resolvedGenre = genreSel.value === '__custom__'
          ? (genreCustomInput?.value.trim() || '')
          : genreSel.value.trim();

        submitting = true;
        if (submitBtn) submitBtn.disabled = true;

        try {
          const payload = {
            title,
            author: authorEl.value.trim(),
            coverUrl,
            type: root.querySelector('#bfType').value,
            status: statusSel.value,
            format: root.querySelector('#bfFormat').value,
            genre: resolvedGenre,
            tags: parseTagsInput(tagsInput.value),
            series: root.querySelector('#bfSeries').value.trim(),
            seriesOrder: seriesOrderParsed.empty ? '' : seriesOrderParsed.value,
            totalPages,
            currentPage,
            rereads: rereadsParsed.empty ? 0 : rereadsParsed.value,
            startDate,
            endDate,
            priority: root.querySelector('#bfPriority').value,
            queueReason: root.querySelector('#bfQueueReason').value.trim(),
            pauseReason: root.querySelector('#bfPauseReason').value.trim()
          };
          if (isEdit) payload.id = existingBook.id;

          const saved = await saveBook(payload);
          closeModal();
          window.folioToast?.(isEdit ? 'Libro actualizado' : `«${saved.title}» añadido a tu biblioteca`, 'success');
          if (onSaved) onSaved(saved);
        } catch (err) {
          console.error('[Folio] Error al guardar libro:', err);
          submitting = false;
          if (submitBtn) submitBtn.disabled = false;
          const msg = `Error al guardar en IndexedDB (${formatErrorDetails(err)})`;
          showModalError(root, msg);
          window.folioToast?.(msg, 'error');
        }
      };

      submitBtn?.addEventListener('click', handleBookSubmit);
      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        handleBookSubmit();
      });
    }
  });
}

/* ============ 3. UPDATE PROGRESS + OPTIONAL READING SESSION ============ */

export function openProgressModal(book, { onFinished = null, initialMinutes = null, onSaved = null } = {}) {
  if (!book) return;
  const total = Number(book.totalPages) || 0;
  const curPage = Number(book.currentPage) || 0;
  const curPct = calcProgressPercent(book);
  const prefillMin = initialMinutes !== null && Number(initialMinutes) > 0 ? Math.round(Number(initialMinutes)) : '';

  openModal({
    title: 'Actualizar lectura',
    maxWidth: 480,
    bodyHTML: `
      <form id="progressForm" class="form-grid" novalidate>
        <div style="display:flex;gap:12px;align-items:center;padding-bottom:6px;border-bottom:1px solid var(--border-subtle)">
          ${renderBookCover(book, 'book-cover-sm')}
          <div style="min-width:0">
            <div class="serif" style="font-size:1.05rem;font-weight:500">${escapeHTML(book.title)}</div>
            <div class="muted" style="font-size:0.8rem">${escapeHTML(book.author || '')}${total ? ` · ${total} pág.` : ''}</div>
          </div>
        </div>

        ${total > 0 ? `
          <div class="field">
            <label class="field-label" for="pgPage">
              <span>Página actual</span>
              <span class="mono subtle">de ${total}</span>
            </label>
            <input id="pgPage" type="text" inputmode="numeric" class="input mono" value="${curPage}" />
            <div class="quick-chips" style="margin-top:4px">
              <button type="button" class="pill pill-btn pg-delta" data-delta="10">+10 pág</button>
              <button type="button" class="pill pill-btn pg-delta" data-delta="25">+25 pág</button>
              <button type="button" class="pill pill-btn pg-delta" data-delta="50">+50 pág</button>
              <button type="button" class="pill pill-btn" id="pgFinishQuick">Terminar (${total})</button>
            </div>
          </div>
        ` : ''}

        <div class="field">
          <label class="field-label" for="pgPercent">
            <span>Progreso en porcentaje</span>
            <span class="mono" style="color:var(--accent)" id="pgPctDisplay">${curPct}%</span>
          </label>
          <input id="pgPercent" type="range" min="0" max="100" value="${curPct}" class="range-slider" />
        </div>

        <div style="padding-top:10px;border-top:1px solid var(--border-subtle)" class="form-grid">
          <div class="form-row-2">
            <div class="field">
              <label class="field-label" for="pgMinutes">
                <span>Tiempo de sesión (opcional)</span>
                ${prefillMin ? `<span style="color:var(--accent);font-weight:400">cronometrado</span>` : ''}
              </label>
              <input id="pgMinutes" type="text" inputmode="numeric" class="input mono" placeholder="Minutos (ej. 30)" value="${escapeHTML(prefillMin)}" />
            </div>
            <div class="field">
              <label class="field-label" for="pgDate">Fecha de sesión</label>
              <input id="pgDate" type="date" class="input mono" value="${todayISO()}" />
            </div>
          </div>
          <div class="quick-chips">
            <button type="button" class="pill pill-btn min-chip" data-min="15">15 min</button>
            <button type="button" class="pill pill-btn min-chip" data-min="30">30 min</button>
            <button type="button" class="pill pill-btn min-chip" data-min="45">45 min</button>
            <button type="button" class="pill pill-btn min-chip" data-min="60">1 h</button>
            <button type="button" class="pill pill-btn min-chip" data-min="90">1 h 30</button>
          </div>
        </div>
      </form>
    `,
    footerHTML: `
      <button type="button" class="btn btn-ghost" id="pgCancel">Cancelar</button>
      <button type="button" id="pgSubmitBtn" class="btn btn-primary">Guardar progreso</button>
    `,
    onMount: (root) => {
      const form = root.querySelector('#progressForm');
      const pageEl = root.querySelector('#pgPage');
      const pctEl = root.querySelector('#pgPercent');
      const pctDisplay = root.querySelector('#pgPctDisplay');
      const minEl = root.querySelector('#pgMinutes');
      const submitBtn = root.querySelector('#pgSubmitBtn');
      let submitting = false;

      root.querySelector('#pgCancel')?.addEventListener('click', closeModal);
      form?.addEventListener('input', () => clearModalError(root));

      const syncFromPage = () => {
        if (!pageEl || !total) return;
        const val = Math.max(0, Math.min(total, Number(pageEl.value) || 0));
        const pct = Math.round((val / total) * 100);
        pctEl.value = pct;
        pctDisplay.textContent = `${pct}%`;
      };

      const syncFromPct = () => {
        const pct = Number(pctEl.value) || 0;
        pctDisplay.textContent = `${pct}%`;
        if (pageEl && total) {
          pageEl.value = Math.round((pct / 100) * total);
        }
      };

      pageEl?.addEventListener('input', syncFromPage);
      pctEl?.addEventListener('input', syncFromPct);

      root.querySelectorAll('.pg-delta').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!pageEl) return;
          const next = Math.min(total, (Number(pageEl.value) || 0) + Number(btn.dataset.delta));
          pageEl.value = next;
          syncFromPage();
        });
      });

      root.querySelector('#pgFinishQuick')?.addEventListener('click', () => {
        if (pageEl && total) pageEl.value = total;
        pctEl.value = 100;
        pctDisplay.textContent = '100%';
      });

      root.querySelectorAll('.min-chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          minEl.value = btn.dataset.min;
        });
      });

      const handleProgressSubmit = async () => {
        if (submitting) return;
        clearModalError(root);

        if (pageEl) {
          const pParsed = parseOptionalNumber(pageEl.value, { allowDecimal: false, min: 0, label: 'Página actual' });
          if (!pParsed.ok) {
            showModalError(root, pParsed.error, pageEl);
            return;
          }
          if (total > 0 && !pParsed.empty && pParsed.value > total) {
            showModalError(root, `«Página actual» no puede superar las ${total} páginas del libro.`, pageEl);
            return;
          }
        }

        const minParsed = parseOptionalNumber(minEl.value, { allowDecimal: false, min: 0, label: 'Tiempo de sesión' });
        if (!minParsed.ok) {
          showModalError(root, minParsed.error, minEl);
          return;
        }

        submitting = true;
        if (submitBtn) submitBtn.disabled = true;

        try {
          const wasFinished = book.status === 'finished';
          const updated = await updateBookProgress(book.id, {
            currentPage: pageEl ? pageEl.value.trim() : undefined,
            progressPercent: pctEl.value,
            durationMinutes: minParsed.empty ? 0 : minParsed.value,
            date: root.querySelector('#pgDate').value || todayISO()
          });
          closeModal();
          if (onSaved) onSaved(updated);
          if (!wasFinished && updated?.status === 'finished') {
            window.folioToast?.(`¡Libro terminado! Ya puedes escribir tu cierre de «${updated.title}».`, 'success');
            if (onFinished) onFinished(updated);
          } else {
            window.folioToast?.('Progreso guardado', 'success');
          }
        } catch (err) {
          console.error('[Folio] Error al guardar progreso:', err);
          submitting = false;
          if (submitBtn) submitBtn.disabled = false;
          const msg = `Error al guardar el progreso (${formatErrorDetails(err)})`;
          showModalError(root, msg);
          window.folioToast?.(msg, 'error');
        }
      };

      submitBtn?.addEventListener('click', handleProgressSubmit);
      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        handleProgressSubmit();
      });
    }
  });
}

/* ============ 4. COMPARE SERIES / AUTHOR NOTES MODAL ============ */

export function openCompareModal({ title, subtitle = '', books = [], onOpenBook }) {
  const blocks = books.map((b) => {
    const entries = getEntriesForBook(b.id);
    const highlights = entries.filter((e) => e.type === 'cita' || e.type === 'reflexion').slice(0, 3);
    const seriesTxt = formatSeriesLabel(b);
    return `
      <div class="compare-book-block">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:8px">
          <div>
            <button type="button" class="serif" data-jump-book="${b.id}" style="font-size:1.1rem;font-weight:500;text-align:left;color:var(--text-primary)">
              ${escapeHTML(b.title)}
            </button>
            <div class="subtle" style="font-size:0.78rem">
              ${seriesTxt ? `${escapeHTML(seriesTxt)} · ` : ''}${BOOK_STATUSES[b.status]?.short || ''} · ${entries.length} apuntes
            </div>
          </div>
          ${b.ratingOverall !== null && b.ratingOverall !== '' ? `<div class="rating-badge">${b.ratingOverall}<span>/10</span></div>` : ''}
        </div>
        ${b.closure?.takeaway ? `
          <div style="margin-bottom:8px;padding:8px 10px;border-radius:8px;background:rgba(217,155,82,0.07);border:1px solid var(--accent-border)">
            <div style="font-size:0.7rem;text-transform:uppercase;letter-spacing:0.06em;color:var(--accent);margin-bottom:3px">Lo que me llevo</div>
            <div class="md-body" style="font-size:0.86rem">${renderMarkdown(b.closure.takeaway)}</div>
          </div>
        ` : ''}
        ${highlights.length ? `
          <div style="display:flex;flex-direction:column;gap:7px">
            ${highlights.map((e) => `
              <div style="font-size:0.84rem;color:var(--text-secondary)">
                <span class="type-badge type-${e.type}" style="margin-right:6px">${ENTRY_TYPES[e.type]?.label}</span>
                ${e.isSpoiler ? `<span class="subtle" style="font-style:italic">[Nota con spoiler — ábrela en el libro]</span>` : `<span>${escapeHTML(e.content.slice(0, 180))}${e.content.length > 180 ? '…' : ''}</span>`}
              </div>
            `).join('')}
          </div>
        ` : `<div class="subtle" style="font-size:0.8rem">Sin citas ni reflexiones aún.</div>`}
      </div>
    `;
  }).join('');

  openModal({
    title,
    maxWidth: 680,
    bodyHTML: `
      ${subtitle ? `<p class="muted" style="font-size:0.86rem;margin-bottom:14px">${escapeHTML(subtitle)}</p>` : ''}
      ${blocks}
    `,
    footerHTML: `<button type="button" class="btn btn-secondary" id="cmpClose">Cerrar</button>`,
    onMount: (root) => {
      root.querySelector('#cmpClose')?.addEventListener('click', closeModal);
      root.querySelectorAll('[data-jump-book]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.jumpBook;
          closeModal();
          if (onOpenBook) onOpenBook(id);
        });
      });
    }
  });
}
