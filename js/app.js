import {
  state,
  initStore,
  subscribe,
  setOnMutationHook,
  computeXP
} from './store.js';
import {
  isSyncConfigured,
  refreshSyncIndicator,
  scheduleAutoSync,
  syncWithGist
} from './sync.js';
import { escapeHTML } from './utils.js';
import { renderHome, cleanupHomeTimer } from './views/home.js';
import { renderLibrary, setLibraryParams } from './views/library.js';
import { renderBookDetail, setBookDetailParams, flushBookDetailAutoSave } from './views/bookDetail.js';
import { renderExplore, setExploreParams } from './views/explore.js';
import { renderArchive } from './views/archive.js';
import { closeModal, openBookFormModal, openQuickCaptureModal } from './views/modals.js';

const route = {
  view: 'home', // home | library | explore | archive | book
  previousView: 'home',
  bookId: null,
  focusSearch: false
};

let suppressHashEvent = false;
let internalHistoryDepth = 0;

function routeToHash(view, bookId = null) {
  if (view === 'book' && bookId) return `#book/${encodeURIComponent(bookId)}`;
  if (view === 'library' || view === 'explore' || view === 'archive') return `#${view}`;
  return '#home';
}

function parseLocationHash() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '').trim();
  if (!raw || raw === 'home') return { view: 'home', bookId: null };
  if (raw === 'library' || raw === 'explore' || raw === 'archive') {
    return { view: raw, bookId: null };
  }
  if (raw.startsWith('book/')) {
    const id = decodeURIComponent(raw.slice(5));
    if (id) return { view: 'book', bookId: id };
  }
  return { view: 'home', bookId: null };
}

function syncHash(view, bookId = null, { replace = false } = {}) {
  const target = routeToHash(view, bookId);
  if (window.location.hash === target) return;
  suppressHashEvent = true;
  if (replace) {
    history.replaceState(null, '', target);
  } else {
    window.location.hash = target;
    internalHistoryDepth += 1;
  }
  setTimeout(() => { suppressHashEvent = false; }, 0);
}

const nav = {
  go(view, params = {}) {
    flushBookDetailAutoSave();
    if (view !== 'home') cleanupHomeTimer();
    if (view !== 'book') route.previousView = view;
    route.view = view;
    route.bookId = null;
    route.focusSearch = Boolean(params.focusSearch);

    if (view === 'library') setLibraryParams(params);
    if (view === 'explore') setExploreParams(params);
    syncHash(view, null, { replace: Boolean(params.replace) });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
  openBook(bookId, params = {}) {
    flushBookDetailAutoSave();
    cleanupHomeTimer();
    if (route.view !== 'book') route.previousView = route.view;
    route.view = 'book';
    route.bookId = bookId;
    setBookDetailParams(bookId, params);
    syncHash('book', bookId, { replace: Boolean(params.replace) });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
  back() {
    if (internalHistoryDepth > 0) {
      internalHistoryDepth = Math.max(0, internalHistoryDepth - 1);
      history.back();
      return;
    }
    nav.go(route.previousView || 'home');
  }
};

function handleHashChange() {
  if (suppressHashEvent) return;
  const modalOpen = document.getElementById('modalRoot')?.classList.contains('open');
  if (modalOpen) closeModal();

  flushBookDetailAutoSave();
  const parsed = parseLocationHash();
  if (parsed.view !== 'home') cleanupHomeTimer();
  if (parsed.view !== 'book') route.previousView = parsed.view;

  route.view = parsed.view;
  route.bookId = parsed.bookId;
  if (parsed.view === 'book' && parsed.bookId) {
    setBookDetailParams(parsed.bookId);
  }
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function showToast(message, type = 'info', options = {}) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const { duration = 3000, actionLabel = null, onAction = null } = options || {};

  const el = document.createElement('div');
  el.className = `toast toast-${type}`;

  const msgSpan = document.createElement('span');
  msgSpan.textContent = message;
  el.appendChild(msgSpan);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => el.remove(), 220);
  };

  const timer = setTimeout(dismiss, duration);

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = actionLabel;
    btn.addEventListener('click', async () => {
      clearTimeout(timer);
      btn.disabled = true;
      dismiss();
      try {
        await onAction();
      } catch (err) {
        console.error('[Folio] Error en acción de toast:', err);
      }
    });
    el.appendChild(btn);
  }

  root.appendChild(el);
}

window.folioToast = showToast;

function updateNavActiveState() {
  const activeKey = route.view === 'book' ? route.previousView : route.view;
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.classList.toggle('active', el.dataset.nav === activeKey);
  });
}

function updateShellWidgets() {
  // Desktop sidebar mini XP
  const xpBox = document.getElementById('sidebarXpMini');
  if (xpBox) {
    const xp = computeXP();
    xpBox.innerHTML = `
      <div class="xp-mini-top">
        <span class="xp-mini-level">Nv. ${xp.level} · ${escapeHTML(xp.title)}</span>
        <span class="xp-mini-num">${xp.totalXp} XP</span>
      </div>
      <div class="progress-track" style="height:4px">
        <div class="progress-fill" style="width:${xp.progressPct}%"></div>
      </div>
    `;
  }

  // Sync status pills
  const s = state.syncStatus;
  const dotClass = s.state === 'synced' ? 'synced' : s.state === 'syncing' ? 'syncing' : s.state === 'error' ? 'error' : '';

  const deskSync = document.getElementById('syncIndicatorDesktop');
  if (deskSync) {
    deskSync.innerHTML = `
      <span class="sync-dot ${dotClass}"></span>
      <span>${escapeHTML(s.message)}</span>
    `;
  }

  const mobSync = document.getElementById('syncIndicatorMobile');
  if (mobSync) {
    const syncConfigured = isSyncConfigured();
    mobSync.style.display = syncConfigured ? '' : 'none';
    mobSync.setAttribute('aria-hidden', syncConfigured ? 'false' : 'true');
    mobSync.title = s.message;
    mobSync.innerHTML = syncConfigured ? `<span class="sync-dot ${dotClass}"></span>` : '';
  }
}

function renderCurrentView() {
  const main = document.getElementById('mainContent');
  if (!main || !state.loaded) return;

  updateNavActiveState();
  updateShellWidgets();

  if (route.view === 'home') {
    renderHome(main, nav);
  } else if (route.view === 'library') {
    renderLibrary(main, nav);
  } else if (route.view === 'explore') {
    renderExplore(main, nav, { focusInput: route.focusSearch });
    route.focusSearch = false;
  } else if (route.view === 'archive') {
    renderArchive(main, nav);
  } else if (route.view === 'book') {
    renderBookDetail(main, nav);
  }
}

function wireGlobalShell() {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => nav.go(btn.dataset.nav));
  });

  document.getElementById('sidebarXpMini')?.addEventListener('click', () => nav.go('archive'));

  const handleSyncClick = async () => {
    if (!isSyncConfigured()) {
      nav.go('archive');
      return;
    }
    const res = await syncWithGist();
    if (res.ok) showToast('Sincronizado con GitHub Gist', 'success');
    else showToast(res.error || 'Error al sincronizar', 'error');
  };

  document.getElementById('syncIndicatorDesktop')?.addEventListener('click', handleSyncClick);
  document.getElementById('syncIndicatorMobile')?.addEventListener('click', handleSyncClick);

  const openCaptureForContext = () => {
    if (!state.books.length) {
      openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) });
      return;
    }
    openQuickCaptureModal({
      bookId: route.view === 'book' ? route.bookId : null,
      type: 'cita'
    });
  };

  document.getElementById('fabQuickCapture')?.addEventListener('click', openCaptureForContext);
  document.getElementById('sidebarQuickCapture')?.addEventListener('click', openCaptureForContext);

  document.getElementById('mobileSearchBtn')?.addEventListener('click', () => {
    nav.go('explore', { focusSearch: true });
  });

  document.getElementById('mobileAddBookBtn')?.addEventListener('click', () => {
    openBookFormModal(null, { onSaved: (b) => nav.openBook(b.id) });
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const modalOpen = document.getElementById('modalRoot')?.classList.contains('open');

    if (e.key === 'Escape' && modalOpen) {
      closeModal();
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (modalOpen) closeModal();
      nav.go('explore', { focusSearch: true });
      return;
    }

    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const isTyping = ['input', 'textarea', 'select'].includes(tag) || document.activeElement?.isContentEditable;

    if (!isTyping && !modalOpen && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      openCaptureForContext();
    }
  });
}

function isLocalHost() {
  return (
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1' ||
    location.hostname === '[::1]'
  );
}

function showUpdateBanner() {
  if (document.getElementById('pwaUpdateBanner')) return;
  const banner = document.createElement('div');
  banner.id = 'pwaUpdateBanner';
  banner.className = 'pwa-update-banner';
  banner.setAttribute('role', 'status');
  banner.innerHTML = `
    <span>Nueva versión de Folio disponible</span>
    <button type="button" class="btn btn-primary btn-xs" id="pwaReloadBtn">Actualizar</button>
    <button type="button" class="icon-btn" id="pwaDismissBtn" style="width:24px;height:24px" aria-label="Cerrar">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
    </button>
  `;
  document.body.appendChild(banner);
  banner.querySelector('#pwaReloadBtn')?.addEventListener('click', () => location.reload());
  banner.querySelector('#pwaDismissBtn')?.addEventListener('click', () => banner.remove());
}

async function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return false;

  if (isLocalHost()) {
    try {
      const wasControlled = Boolean(navigator.serviceWorker.controller);
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));

      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('folio-'))
            .map((k) => caches.delete(k))
        );
      }

      if ((wasControlled || regs.length > 0) && !sessionStorage.getItem('folio_sw_cleaned_v4')) {
        sessionStorage.setItem('folio_sw_cleaned_v4', '1');
        location.reload();
        return true;
      }
    } catch (err) {
      console.warn('[Folio] Limpieza de Service Worker en localhost:', err);
    }
    return false;
  }

  if (location.protocol === 'https:') {
    try {
      const hadController = Boolean(navigator.serviceWorker.controller);
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.addEventListener('updatefound', () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener('statechange', () => {
          if (nextWorker.state === 'installed' && hadController) {
            showUpdateBanner();
          }
        });
      });
    } catch {
      // Ignore registration error in unsupported contexts
    }
  }
  return false;
}

async function boot() {
  const reloading = await setupServiceWorker();
  if (reloading) return;

  wireGlobalShell();
  window.addEventListener('hashchange', handleHashChange);
  setOnMutationHook(() => scheduleAutoSync());

  subscribe((_st, reason) => {
    if (reason === 'sync' || reason === 'silent') {
      updateShellWidgets();
      return;
    }
    // Re-render current view unless user is typing inside an inline search input that manages its own re-render
    const activeId = document.activeElement?.id;
    if (activeId === 'globalSearchInput') {
      updateShellWidgets();
      return;
    }
    renderCurrentView();
  });

  try {
    await initStore();
  } catch (err) {
    console.error('[Folio] Error al inicializar IndexedDB:', err);
    showToast(`Error de base de datos local: ${err?.message || err}`, 'error');
  }

  // Restore initial route from URL hash (supports reloading inside a book or library)
  const initial = parseLocationHash();
  route.view = initial.view;
  route.bookId = initial.bookId;
  if (initial.view !== 'book') route.previousView = initial.view;
  if (initial.view === 'book' && initial.bookId) {
    setBookDetailParams(initial.bookId);
  }
  if (!window.location.hash) {
    syncHash(route.view, route.bookId, { replace: true });
  }

  refreshSyncIndicator();
  renderCurrentView();

  // Gentle background sync on launch if configured and online
  if (isSyncConfigured() && navigator.onLine) {
    syncWithGist({ silent: true });
  }
}

boot();
