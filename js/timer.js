const TIMER_STORAGE_KEY = 'folio_reading_timer_v1';

function readTimer() {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.bookId) return null;
    return {
      bookId: parsed.bookId,
      running: Boolean(parsed.running),
      startedAt: Number(parsed.startedAt) || 0,
      accumulatedMs: Math.max(0, Number(parsed.accumulatedMs) || 0)
    };
  } catch {
    return null;
  }
}

function writeTimer(timer) {
  if (!timer) {
    localStorage.removeItem(TIMER_STORAGE_KEY);
  } else {
    localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timer));
  }
}

export function getActiveTimer() {
  return readTimer();
}

export function getTimerForBook(bookId) {
  const t = readTimer();
  return t && t.bookId === bookId ? t : null;
}

export function getElapsedMs(timer) {
  if (!timer) return 0;
  const extra = timer.running && timer.startedAt ? Math.max(0, Date.now() - timer.startedAt) : 0;
  return timer.accumulatedMs + extra;
}

export function getElapsedMinutes(timer) {
  const ms = getElapsedMs(timer);
  if (ms <= 0) return 0;
  return Math.max(1, Math.round(ms / 60000));
}

export function formatElapsedClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function startTimer(bookId) {
  const cur = readTimer();
  if (cur && cur.bookId === bookId) {
    if (cur.running) return cur;
    const next = { ...cur, running: true, startedAt: Date.now() };
    writeTimer(next);
    return next;
  }
  const next = {
    bookId,
    running: true,
    startedAt: Date.now(),
    accumulatedMs: 0
  };
  writeTimer(next);
  return next;
}

export function pauseTimer() {
  const cur = readTimer();
  if (!cur || !cur.running) return cur;
  const next = {
    ...cur,
    running: false,
    accumulatedMs: getElapsedMs(cur),
    startedAt: 0
  };
  writeTimer(next);
  return next;
}

export function toggleTimer(bookId) {
  const cur = readTimer();
  if (cur && cur.bookId === bookId && cur.running) {
    return pauseTimer();
  }
  return startTimer(bookId);
}

export function clearTimer() {
  writeTimer(null);
}
