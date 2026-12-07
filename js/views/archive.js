import {
  state,
  TRASH_TTL_MS,
  computeXP,
  computeStats,
  getAvailableYears,
  getAllBookTags,
  getAllThematicTags,
  getEchoGenres,
  setEchoesGenre,
  renameTagGlobal,
  deleteTagGlobal,
  restoreFromTrash,
  removeTrashItem,
  emptyTrash,
  applyImportedSnapshot,
  getSampleBooks,
  clearSampleBooks
} from '../store.js';
import {
  BOOK_FORMATS,
  MONTHS_SHORT,
  escapeHTML,
  formatDate,
  formatMinutes,
  formatRelativeDate
} from '../utils.js';
import {
  getSyncConfig,
  saveSyncConfig,
  clearSyncConfig,
  syncWithGist,
  getLastBackupAt,
  exportFullJSON,
  exportLibraryCSV,
  exportEntriesCSV
} from '../sync.js';

let selectedYear = String(new Date().getFullYear());
let editingTagState = null; // { scope: 'book' | 'entry', name: string }
let tagManagerOpen = false;
let trashDetailsOpen = false;
let advancedSettingsOpen = false;

function formatHoursLeft(deletedAt) {
  const ageMs = Math.max(0, Date.now() - new Date(deletedAt).getTime());
  const leftHours = Math.max(1, Math.ceil((TRASH_TTL_MS - ageMs) / 3600000));
  return leftHours === 1 ? 'expira en ~1 h' : `expira en ~${leftHours} h`;
}

function renderTagManagerList(scope, tags, unitSingular, unitPlural) {
  if (!tags.length) {
    return `<p class="subtle" style="font-size:0.82rem">Sin etiquetas en esta categoría todavía.</p>`;
  }
  return `
    <div class="tag-manager-list">
      ${tags.map((t) => {
        const isEditing = editingTagState && editingTagState.scope === scope && editingTagState.name.toLowerCase() === t.name.toLowerCase();
        if (isEditing) {
          return `
            <div class="tag-manager-row">
              <form class="tag-manager-edit-form" data-tag-rename-form="${scope}" data-old-tag="${escapeHTML(t.name)}">
                <input type="text" class="input" style="padding:5px 9px;font-size:0.84rem" value="${escapeHTML(t.name)}" aria-label="Nuevo nombre de etiqueta" required />
                <button type="submit" class="btn btn-primary btn-xs">Guardar</button>
                <button type="button" class="btn btn-ghost btn-xs" data-tag-cancel-edit>Cancelar</button>
              </form>
            </div>
          `;
        }
        return `
          <div class="tag-manager-row">
            <div style="min-width:0;display:flex;align-items:baseline;gap:8px;overflow:hidden">
              <span style="font-size:0.86rem;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">#${escapeHTML(t.name)}</span>
              <span class="mono subtle" style="font-size:0.72rem;flex-shrink:0">${t.count} ${t.count === 1 ? unitSingular : unitPlural}</span>
            </div>
            <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
              <button type="button" class="btn btn-ghost btn-xs" data-tag-start-rename="${scope}" data-tag-name="${escapeHTML(t.name)}">Renombrar</button>
              <button type="button" class="btn btn-ghost btn-xs" style="color:var(--danger)" data-tag-delete="${scope}" data-tag-name="${escapeHTML(t.name)}" data-tag-count="${t.count}">Eliminar</button>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderArchive(container) {
  const years = getAvailableYears();
  if (selectedYear !== 'all' && !years.includes(selectedYear)) {
    selectedYear = years[0] || 'all';
  }

  const xp = computeXP();
  const stats = computeStats(selectedYear);
  const bookTags = getAllBookTags();
  const entryTags = getAllThematicTags();
  const totalTagsCount = bookTags.length + entryTags.length;
  const echoGenres = getEchoGenres();
  const currentEchoGenre = state.prefs?.echoesGenre || 'all';
  const trashItems = state.trash || [];
  const sampleBooks = getSampleBooks();
  const maxMonth = Math.max(1, ...stats.monthly);
  const maxGenre = Math.max(1, ...(stats.genres.map((g) => g.count)));
  const syncCfg = getSyncConfig();
  const lastBackupAt = getLastBackupAt();
  const backupDaysAgo = lastBackupAt
    ? Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / 86400000)
    : null;
  const backupIsStale = state.books.length > 0 && (backupDaysAgo === null || backupDaysAgo >= 14);
  const ficTotal = stats.typeCounts.ficcion + stats.typeCounts.no_ficcion;
  const ficPct = ficTotal ? Math.round((stats.typeCounts.ficcion / ficTotal) * 100) : 0;

  container.innerHTML = `
    <div class="view-container">
      <div class="page-header">
        <div>
          <h1 class="page-title">Archivo y Datos</h1>
          <p class="page-subtitle">Estadísticas serenas, tu progreso lector y copias de seguridad.</p>
        </div>
        <div class="page-actions">
          <select id="statsYearSelect" class="select" style="width:auto;padding:7px 32px 7px 12px;font-size:0.84rem">
            <option value="all" ${selectedYear === 'all' ? 'selected' : ''}>Todo el histórico</option>
            ${years.map((y) => `<option value="${y}" ${selectedYear === y ? 'selected' : ''}>Año ${y}</option>`).join('')}
          </select>
        </div>
      </div>

      <!-- Minimalist Reader Level & XP Card -->
      <section class="xp-hero-card">
        <div class="xp-hero-top">
          <div>
            <div class="section-label" style="margin-bottom:4px">Nivel lector · ${xp.level}</div>
            <div class="xp-level-title">${escapeHTML(xp.title)}</div>
          </div>
          <div style="text-align:right">
            <div class="mono" style="font-size:1.1rem;color:var(--accent);font-weight:500">${xp.totalXp.toLocaleString('es-ES')} XP</div>
            <div class="subtle" style="font-size:0.76rem">
              ${xp.nextLevel ? `Faltan ${xp.xpToNext.toLocaleString('es-ES')} XP para «${escapeHTML(xp.nextLevel.title)}»` : 'Nivel máximo alcanzado'}
            </div>
          </div>
        </div>
        <div class="progress-track" style="height:6px">
          <div class="progress-fill" style="width:${xp.progressPct}%"></div>
        </div>
        <div class="xp-breakdown-grid">
          <div>
            <div class="mono" style="font-size:0.86rem;color:var(--text-primary)">+${xp.breakdown.pagesXp.toLocaleString('es-ES')} XP</div>
            <div class="subtle" style="font-size:0.74rem">${xp.breakdown.totalPagesRead.toLocaleString('es-ES')} pág. leídas</div>
          </div>
          <div>
            <div class="mono" style="font-size:0.86rem;color:var(--text-primary)">+${xp.breakdown.booksXp.toLocaleString('es-ES')} XP</div>
            <div class="subtle" style="font-size:0.74rem">${xp.breakdown.finishedBooks} libros terminados</div>
          </div>
          <div>
            <div class="mono" style="font-size:0.86rem;color:var(--text-primary)">+${xp.breakdown.notesXp.toLocaleString('es-ES')} XP</div>
            <div class="subtle" style="font-size:0.74rem">${xp.breakdown.totalEntries} citas y notas</div>
          </div>
          <div>
            <div class="mono" style="font-size:0.86rem;color:var(--text-primary)">+${xp.breakdown.depthXp.toLocaleString('es-ES')} XP</div>
            <div class="subtle" style="font-size:0.74rem">Cierres, sesiones y hábitos</div>
          </div>
        </div>
      </section>

      <!-- Clean KPIs -->
      <section class="stats-kpi-grid">
        <div class="kpi-card">
          <div class="kpi-value">${stats.booksFinished}</div>
          <div class="kpi-label">Libros leídos</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${stats.totalPages.toLocaleString('es-ES')}</div>
          <div class="kpi-label">Páginas leídas</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${stats.totalMinutes ? formatMinutes(stats.totalMinutes) : '—'}</div>
          <div class="kpi-label">Tiempo registrado</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${stats.avgRating !== null ? stats.avgRating.toFixed(1) : '—'}<span style="font-size:0.9rem" class="subtle">${stats.avgRating !== null ? '/10' : ''}</span></div>
          <div class="kpi-label">Nota media</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-value">${stats.entriesCount}</div>
          <div class="kpi-label">Citas y reflexiones</div>
        </div>
      </section>

      <!-- Monthly Chart & Genres -->
      <section class="stats-two-col">
        <div class="card">
          <div class="section-label" style="margin-bottom:6px">Libros terminados por mes</div>
          <div class="bar-chart">
            ${stats.monthly.map((count, idx) => {
              const h = count === 0 ? 4 : Math.max(12, Math.round((count / maxMonth) * 94));
              return `
                <div class="bar-col" title="${MONTHS_SHORT[idx]}: ${count}">
                  <span class="bar-count">${count || ''}</span>
                  <div class="bar-stick ${count === 0 ? 'is-zero' : ''}" style="height:${h}px"></div>
                  <span class="bar-month">${MONTHS_SHORT[idx]}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <div class="card">
          <div class="section-label" style="margin-bottom:12px">Distribución por géneros</div>
          ${stats.genres.length ? `
            <div class="dist-list">
              ${stats.genres.map((g) => `
                <div class="dist-row">
                  <div class="dist-row-head">
                    <span>${escapeHTML(g.name)}</span>
                    <span class="mono subtle">${g.count}</span>
                  </div>
                  <div class="progress-track" style="height:4px">
                    <div class="progress-fill" style="width:${Math.round((g.count / maxGenre) * 100)}%"></div>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="subtle" style="font-size:0.84rem">Sin géneros registrados en este periodo.</p>`}
        </div>
      </section>

      <!-- Authors & Balance -->
      <section class="stats-two-col">
        <div class="card">
          <div class="section-label" style="margin-bottom:12px">Autores más leídos</div>
          ${stats.topAuthors.length ? `
            <div class="dist-list">
              ${stats.topAuthors.map((a) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:0.86rem;padding:4px 0;border-bottom:1px solid var(--border-subtle)">
                  <span>${escapeHTML(a.author)}</span>
                  <span class="mono subtle" style="font-size:0.78rem">
                    ${a.count} ${a.count === 1 ? 'libro' : 'libros'}${a.avgRating !== null ? ` · <strong style="color:var(--accent)">${a.avgRating.toFixed(1)}</strong>/10` : ''}
                  </span>
                </div>
              `).join('')}
            </div>
          ` : `<p class="subtle" style="font-size:0.84rem">Aún sin suficientes lecturas en este periodo.</p>`}
        </div>

        <div class="card form-grid" style="align-content:start">
          <div>
            <div class="section-label" style="margin-bottom:8px">Ficción vs. No-ficción</div>
            ${ficTotal ? `
              <div style="display:flex;justify-content:space-between;font-size:0.82rem;margin-bottom:6px">
                <span>Ficción (${stats.typeCounts.ficcion})</span>
                <span>No-ficción (${stats.typeCounts.no_ficcion})</span>
              </div>
              <div class="progress-track" style="height:6px;background:rgba(140,168,200,0.35)">
                <div class="progress-fill" style="width:${ficPct}%"></div>
              </div>
            ` : `<p class="subtle" style="font-size:0.84rem">Sin datos en este periodo.</p>`}
          </div>

          <div>
            <div class="section-label" style="margin-bottom:8px">Formatos</div>
            <div class="chip-row">
              ${Object.entries(BOOK_FORMATS).map(([id, f]) => `
                <span class="pill">${f.label}: <strong class="mono">${stats.formatCounts[id] || 0}</strong></span>
              `).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- Echoes Genre Preference & Tag Manager & Trash -->
      <div class="section-heading">
        <span class="section-label">Preferencias, etiquetas y papelera</span>
      </div>

      <div class="card" style="margin-bottom:14px;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">
        <div>
          <div style="font-size:0.92rem;font-weight:500">Género para «Ecos» en Inicio</div>
          <div class="subtle" style="font-size:0.78rem">Elige si quieres recibir citas y preguntas de toda tu biblioteca o solo de un género concreto.</div>
        </div>
        <select id="echoesGenreSelect" class="select" style="width:auto;min-width:190px;padding:7px 32px 7px 11px;font-size:0.84rem" aria-label="Filtrar género de Ecos">
          <option value="all" ${currentEchoGenre === 'all' ? 'selected' : ''}>Todos los géneros</option>
          ${echoGenres.map((g) => `<option value="${escapeHTML(g.name)}" ${currentEchoGenre.toLowerCase() === g.name.toLowerCase() ? 'selected' : ''}>${escapeHTML(g.name)} (${g.count})</option>`).join('')}
          ${currentEchoGenre !== 'all' && !echoGenres.some((g) => g.name.toLowerCase() === currentEchoGenre.toLowerCase())
            ? `<option value="${escapeHTML(currentEchoGenre)}" selected>${escapeHTML(currentEchoGenre)} (0)</option>`
            : ''}
        </select>
      </div>

      <details class="collapsible" id="tagManagerDetails" style="margin-bottom:14px" ${tagManagerOpen ? 'open' : ''}>
        <summary>
          <span>Gestionar etiquetas (renombrar o eliminar en toda la app)</span>
          <span class="mono subtle" style="font-size:0.78rem">${totalTagsCount} ${totalTagsCount === 1 ? 'etiqueta' : 'etiquetas'}</span>
        </summary>
        <div class="collapsible-body">
          <p class="subtle" style="font-size:0.8rem;margin-bottom:14px">
            Corrige erratas, unifica etiquetas duplicadas o elimina etiquetas antiguas en todos tus libros y apuntes de una sola vez.
          </p>
          <div class="tag-manager-grid">
            <div>
              <div class="section-label" style="margin-bottom:8px">Etiquetas de libros (${bookTags.length})</div>
              ${renderTagManagerList('book', bookTags, 'libro', 'libros')}
            </div>
            <div>
              <div class="section-label" style="margin-bottom:8px">Etiquetas de apuntes y citas (${entryTags.length})</div>
              ${renderTagManagerList('entry', entryTags, 'apunte', 'apuntes')}
            </div>
          </div>
        </div>
      </details>

      <details class="collapsible" id="trashDetails" style="margin-bottom:18px" ${trashDetailsOpen ? 'open' : ''}>
        <summary>
          <span>Eliminado recientemente (48 h)</span>
          <span class="mono subtle" style="font-size:0.78rem">${trashItems.length} ${trashItems.length === 1 ? 'elemento' : 'elementos'}</span>
        </summary>
        <div class="collapsible-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap">
            <p class="subtle" style="font-size:0.8rem">
              Los libros, notas y sesiones borrados se conservan 48 horas antes de purgarse solos al arrancar.
            </p>
            ${trashItems.length ? `<button type="button" class="btn btn-ghost btn-xs" id="emptyTrashBtn" style="color:var(--danger)">Vaciar papelera</button>` : ''}
          </div>
          ${trashItems.length ? `
            <div class="tag-manager-list">
              ${trashItems.map((item) => `
                <div class="tag-manager-row">
                  <div style="min-width:0;flex:1">
                    <div style="font-size:0.86rem;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHTML(item.label)}</div>
                    <div class="subtle" style="font-size:0.74rem">${escapeHTML(item.detail)} · ${formatHoursLeft(item.deletedAt)}</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:4px;flex-shrink:0">
                    <button type="button" class="btn btn-secondary btn-xs" data-trash-restore="${item.trashId}">Restaurar</button>
                    <button type="button" class="icon-btn" style="width:26px;height:26px;color:var(--danger)" data-trash-purge="${item.trashId}" title="Borrar definitivamente" aria-label="Borrar definitivamente">
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
                    </button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : `<p class="subtle" style="font-size:0.82rem">La papelera está vacía.</p>`}
        </div>
      </details>

      ${sampleBooks.length ? `
        <div class="sample-notice-bar" style="margin-top:0;margin-bottom:18px">
          <span class="subtle" style="font-size:0.8rem">
            ${sampleBooks.length === 1 ? 'Hay 1 libro de ejemplo cargado.' : `Hay ${sampleBooks.length} libros de ejemplo cargados.`}
          </span>
          <button type="button" class="btn btn-ghost btn-xs" id="archiveClearSampleBtn">Limpiar libros de ejemplo</button>
        </div>
      ` : ''}

      <!-- Backups (Human-friendly) -->
      <div class="section-heading">
        <span class="section-label">Copias de seguridad</span>
      </div>

      <section class="card form-grid backup-card">
        <div>
          <h2 class="serif" style="font-size:1.2rem;font-weight:500">Tus datos, siempre tuyos</h2>
          <p class="subtle" style="font-size:0.82rem;margin-top:3px">
            Tus libros, citas y reflexiones se guardan en privado en este dispositivo. Haz una copia de vez en cuando para mantenerlos a salvo o llevarlos a otro dispositivo.
          </p>
        </div>

        <div class="backup-status-note ${backupIsStale ? 'is-stale' : ''}">
          ${lastBackupAt
            ? `Última copia de seguridad: <strong>${formatRelativeDate(lastBackupAt)}</strong> (${formatDate(lastBackupAt)}).`
            : state.books.length > 0
              ? 'Aún no has guardado ninguna copia de seguridad en este dispositivo.'
              : 'Tus libros se guardan en local en este navegador. Guarda una copia de seguridad de vez en cuando.'}
        </div>

        <div class="backup-actions-grid">
          <div class="backup-action-box">
            <div style="font-size:0.86rem;font-weight:500">Crear respaldo</div>
            <p class="subtle" style="font-size:0.78rem">Descarga un archivo con toda tu biblioteca y tus apuntes.</p>
            <button type="button" class="btn btn-primary" id="expJsonBtn">
              Guardar copia de seguridad
            </button>
          </div>

          <div class="backup-action-box">
            <div style="font-size:0.86rem;font-weight:500">Recuperar respaldo</div>
            <div class="field">
              <label class="field-label" for="importModeSelect">Cómo aplicar la copia</label>
              <select id="importModeSelect" class="select" style="font-size:0.84rem">
                <option value="merge">Combinar con mis libros actuales (recomendado)</option>
                <option value="replace">Sustituir toda mi biblioteca actual</option>
              </select>
            </div>
            <input id="importJsonFile" type="file" accept=".json,application/json" style="display:none" />
            <button type="button" class="btn btn-secondary" id="triggerImportBtn">Restaurar copia</button>
          </div>
        </div>
      </section>

      <!-- Advanced Settings (Collapsed by default) -->
      <details class="collapsible" id="advancedSettingsDetails" style="margin-top:18px" ${advancedSettingsOpen ? 'open' : ''}>
        <summary>
          <span>Ajustes avanzados</span>
          <span class="subtle" style="font-size:0.78rem">
            ${syncCfg.token ? 'Sincronización activa · Exportaciones' : 'Sincronización y exportaciones'}<span class="collapsible-chevron" aria-hidden="true">▾</span>
          </span>
        </summary>
        <div class="collapsible-body">
          <section class="settings-grid">
            <!-- GitHub Gist Private Sync -->
            <div class="card form-grid" style="background:var(--bg-surface-2)">
              <div>
                <h2 class="serif" style="font-size:1.15rem;font-weight:500">Sincronización vía GitHub Gist privado</h2>
                <p class="subtle" style="font-size:0.8rem;margin-top:3px">
                  Mantén tu móvil, tablet y ordenador sincronizados sin servidores propios. Tu token se guarda solo en este dispositivo.
                </p>
              </div>

              <form id="syncForm" class="form-grid">
                <div class="field">
                  <label class="field-label" for="syncToken">
                    <span>GitHub Personal Access Token (permiso: <code>gist</code>)</span>
                  </label>
                  <input id="syncToken" type="password" class="input mono" autocomplete="off" placeholder="ghp_..." value="${escapeHTML(syncCfg.token || '')}" />
                </div>

                <div class="field">
                  <label class="field-label" for="syncGistId">
                    <span>ID del Gist privado</span>
                    <span class="subtle" style="font-weight:400">Vacío = se crea uno nuevo</span>
                  </label>
                  <input id="syncGistId" type="text" class="input mono" placeholder="Pega aquí el mismo ID en tus otros dispositivos" value="${escapeHTML(syncCfg.gistId || '')}" />
                </div>

                <label class="toggle-row">
                  <div>
                    <div style="font-size:0.84rem;font-weight:500">Sincronización automática</div>
                    <div class="subtle" style="font-size:0.74rem">Guarda en la nube unos segundos después de cada cambio</div>
                  </div>
                  <span class="toggle-switch">
                    <input type="checkbox" id="syncAuto" ${syncCfg.autoSync !== false ? 'checked' : ''} />
                    <span class="toggle-slider"></span>
                  </span>
                </label>

                <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                  <button type="submit" class="btn btn-primary btn-sm" id="syncNowBtn">Guardar y sincronizar</button>
                  ${syncCfg.token ? `<button type="button" class="btn btn-ghost btn-sm" id="syncDisconnectBtn" style="color:var(--danger)">Desconectar</button>` : ''}
                </div>

                <div class="subtle" style="font-size:0.76rem">
                  Estado: <strong style="color:var(--text-secondary)">${escapeHTML(state.syncStatus.message)}</strong>
                  ${syncCfg.lastSyncedAt ? ` · Última vez: ${formatDate(syncCfg.lastSyncedAt)}` : ''}
                </div>
              </form>
            </div>

            <!-- Technical Exports -->
            <div class="card form-grid" style="align-content:start;background:var(--bg-surface-2)">
              <div>
                <h2 class="serif" style="font-size:1.15rem;font-weight:500">Exportaciones técnicas</h2>
                <p class="subtle" style="font-size:0.8rem;margin-top:3px">
                  Descarga tus datos en formato tabla (CSV) para hojas de cálculo. También puedes exportar cada libro individual a Markdown (.md) desde «Ver detalles» dentro de su ficha.
                </p>
              </div>

              <div class="form-grid" style="gap:9px">
                <button type="button" class="btn btn-secondary" id="expBooksCsvBtn" style="justify-content:flex-start">
                  Exportar biblioteca (CSV)
                </button>
                <button type="button" class="btn btn-secondary" id="expEntriesCsvBtn" style="justify-content:flex-start">
                  Exportar todas las citas y notas (CSV)
                </button>
              </div>
            </div>
          </section>
        </div>
      </details>
    </div>
  `;

  // Wire events
  container.querySelector('#statsYearSelect')?.addEventListener('change', (e) => {
    selectedYear = e.target.value;
    renderArchive(container);
  });

  // Echoes genre preference
  container.querySelector('#echoesGenreSelect')?.addEventListener('change', async (e) => {
    const chosen = e.target.value;
    await setEchoesGenre(chosen);
    window.folioToast?.(
      chosen === 'all' ? 'Ecos configurados para todos los géneros' : `Ecos filtrados al género «${chosen}»`,
      'info'
    );
  });

  // Tag manager events
  const tagDetails = container.querySelector('#tagManagerDetails');
  tagDetails?.addEventListener('toggle', () => {
    tagManagerOpen = tagDetails.open;
  });

  // Trash events
  const trashDetails = container.querySelector('#trashDetails');
  trashDetails?.addEventListener('toggle', () => {
    trashDetailsOpen = trashDetails.open;
  });

  container.querySelector('#emptyTrashBtn')?.addEventListener('click', async () => {
    if (!confirm('¿Vaciar definitivamente la papelera? Estos elementos ya no se podrán restaurar.')) return;
    trashDetailsOpen = true;
    await emptyTrash();
    window.folioToast?.('Papelera vaciada', 'info');
  });

  container.querySelectorAll('[data-trash-restore]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      trashDetailsOpen = true;
      const res = await restoreFromTrash(btn.dataset.trashRestore);
      if (res.ok) {
        window.folioToast?.(`Restaurado: ${res.item.label}`, 'success');
      } else {
        window.folioToast?.(res.error || 'No se pudo restaurar', 'error');
      }
    });
  });

  container.querySelectorAll('[data-trash-purge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      trashDetailsOpen = true;
      await removeTrashItem(btn.dataset.trashPurge);
      window.folioToast?.('Eliminado definitivamente', 'info');
    });
  });

  container.querySelectorAll('[data-tag-start-rename]').forEach((btn) => {
    btn.addEventListener('click', () => {
      tagManagerOpen = true;
      editingTagState = { scope: btn.dataset.tagStartRename, name: btn.dataset.tagName };
      renderArchive(container);
      const inp = container.querySelector('.tag-manager-edit-form input');
      if (inp) {
        inp.focus();
        inp.select();
      }
    });
  });

  container.querySelectorAll('[data-tag-cancel-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      editingTagState = null;
      renderArchive(container);
    });
  });

  container.querySelectorAll('[data-tag-rename-form]').forEach((form) => {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const scope = form.dataset.tagRenameForm;
      const oldTag = form.dataset.oldTag;
      const newTag = form.querySelector('input')?.value.replace(/^#+/, '').trim();
      if (!newTag) return;
      editingTagState = null;
      tagManagerOpen = true;
      if (newTag === oldTag) {
        renderArchive(container);
        return;
      }
      const { updatedCount } = await renameTagGlobal(scope, oldTag, newTag);
      const unit = scope === 'book'
        ? (updatedCount === 1 ? 'libro' : 'libros')
        : (updatedCount === 1 ? 'apunte' : 'apuntes');
      window.folioToast?.(`«#${oldTag}» renombrada a «#${newTag}» en ${updatedCount} ${unit}`, 'success');
    });
  });

  container.querySelectorAll('[data-tag-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const scope = btn.dataset.tagDelete;
      const name = btn.dataset.tagName;
      const count = Number(btn.dataset.tagCount) || 0;
      const unit = scope === 'book'
        ? (count === 1 ? 'libro' : 'libros')
        : (count === 1 ? 'apunte' : 'apuntes');
      if (!confirm(`¿Eliminar la etiqueta «#${name}» de ${count} ${unit}? Los libros y apuntes no se borrarán.`)) return;
      tagManagerOpen = true;
      editingTagState = null;
      const { updatedCount } = await deleteTagGlobal(scope, name);
      window.folioToast?.(`Etiqueta «#${name}» eliminada de ${updatedCount} ${unit}`, 'info');
    });
  });

  // Advanced settings details state
  const advancedDetails = container.querySelector('#advancedSettingsDetails');
  advancedDetails?.addEventListener('toggle', () => {
    advancedSettingsOpen = advancedDetails.open;
  });

  container.querySelector('#archiveClearSampleBtn')?.addEventListener('click', async () => {
    const count = sampleBooks.length;
    const label = count === 1 ? 'el libro de ejemplo y sus apuntes' : `los ${count} libros de ejemplo y sus apuntes`;
    if (!confirm(`¿Quitar ${label}? Tus propios libros no se tocarán.`)) return;
    const res = await clearSampleBooks();
    window.folioToast?.(
      res.removedBooks === 1 ? 'Libro de ejemplo eliminado' : `${res.removedBooks} libros de ejemplo eliminados`,
      'info'
    );
  });

  container.querySelector('#syncForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    advancedSettingsOpen = true;
    const token = container.querySelector('#syncToken').value.trim();
    const gistId = container.querySelector('#syncGistId').value.trim();
    const autoSync = container.querySelector('#syncAuto').checked;
    if (!token) {
      window.folioToast?.('Introduce tu Personal Access Token de GitHub', 'error');
      return;
    }
    saveSyncConfig({ token, gistId, autoSync });
    const btn = container.querySelector('#syncNowBtn');
    btn.disabled = true;
    btn.textContent = 'Sincronizando…';
    const res = await syncWithGist();
    btn.disabled = false;
    btn.textContent = 'Guardar y sincronizar';
    if (res.ok) {
      window.folioToast?.(
        res.created
          ? `Gist privado creado (${res.gistId.slice(0, 8)}…). Cópialo en tus otros dispositivos.`
          : 'Sincronización completada con éxito',
        'success'
      );
      renderArchive(container);
    } else {
      window.folioToast?.(res.error || 'No se pudo sincronizar', 'error');
      renderArchive(container);
    }
  });

  container.querySelector('#syncDisconnectBtn')?.addEventListener('click', () => {
    if (confirm('¿Desconectar la sincronización en este dispositivo? Tus datos locales no se borrarán.')) {
      advancedSettingsOpen = true;
      clearSyncConfig();
      window.folioToast?.('Sincronización desconectada', 'info');
      renderArchive(container);
    }
  });

  container.querySelector('#expJsonBtn')?.addEventListener('click', () => {
    exportFullJSON();
    window.folioToast?.('Copia de seguridad guardada', 'success');
    renderArchive(container);
  });

  container.querySelector('#expBooksCsvBtn')?.addEventListener('click', () => {
    exportLibraryCSV();
    window.folioToast?.('Biblioteca exportada a CSV', 'success');
  });

  container.querySelector('#expEntriesCsvBtn')?.addEventListener('click', () => {
    exportEntriesCSV();
    window.folioToast?.('Notas y citas exportadas a CSV', 'success');
  });

  const fileInput = container.querySelector('#importJsonFile');
  container.querySelector('#triggerImportBtn')?.addEventListener('click', () => fileInput?.click());

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || (!Array.isArray(parsed.books) && !Array.isArray(parsed.entries))) {
        throw new Error('El archivo no es una copia válida de Folio.');
      }
      const mode = container.querySelector('#importModeSelect')?.value || 'merge';
      if (mode === 'replace' && !confirm('Esto sustituirá toda tu biblioteca actual por la copia seleccionada. ¿Continuar?')) {
        fileInput.value = '';
        return;
      }
      const res = await applyImportedSnapshot(parsed, mode);
      window.folioToast?.(`Copia restaurada: ${res.books} libros y ${res.entries} apuntes`, 'success');
    } catch (err) {
      window.folioToast?.(err.message || 'No se pudo leer el archivo de copia', 'error');
    } finally {
      fileInput.value = '';
    }
  });
}
