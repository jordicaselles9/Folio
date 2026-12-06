const GENRE_KEYWORDS = [
  { match: /fantas/i, type: 'ficcion', genre: 'Fantasía' },
  { match: /sci-?fi|science fiction|ciencia ficci/i, type: 'ficcion', genre: 'Ciencia ficción' },
  { match: /thriller|mystery|misterio|suspense|detective|polic/i, type: 'ficcion', genre: 'Thriller / Misterio' },
  { match: /historical fiction|novela hist/i, type: 'ficcion', genre: 'Histórica' },
  { match: /romance|rom[aá]ntic/i, type: 'ficcion', genre: 'Romántica' },
  { match: /horror|terror/i, type: 'ficcion', genre: 'Terror' },
  { match: /poetry|poes[ií]a/i, type: 'ficcion', genre: 'Poesía' },
  { match: /comics|graphic novel|manga|c[oó]mic/i, type: 'ficcion', genre: 'Cómic / Novela gráfica' },
  { match: /short stories|relatos|cuentos/i, type: 'ficcion', genre: 'Relatos' },
  { match: /classic|cl[aá]sic/i, type: 'ficcion', genre: 'Clásicos' },
  { match: /philosoph|filosof|stoic|estoic/i, type: 'no_ficcion', genre: 'Filosofía' },
  { match: /psycholog|psicolog/i, type: 'no_ficcion', genre: 'Psicología' },
  { match: /biography|autobiography|memoir|biograf|memorias/i, type: 'no_ficcion', genre: 'Biografía / Memorias' },
  { match: /self-?help|habit|productiv|autoayuda/i, type: 'no_ficcion', genre: 'Productividad / Hábitos' },
  { match: /business|econom|finance|negocios|finanzas/i, type: 'no_ficcion', genre: 'Negocios / Economía' },
  { match: /science|physics|biology|neuroscience|ciencia|divulgaci/i, type: 'no_ficcion', genre: 'Ciencia / Divulgación' },
  { match: /history|historia/i, type: 'no_ficcion', genre: 'Historia' },
  { match: /travel|viajes/i, type: 'no_ficcion', genre: 'Viajes' },
  { match: /art|music|cinema|design|arte|cultura/i, type: 'no_ficcion', genre: 'Arte / Cultura' },
  { match: /essay|ensayo/i, type: 'no_ficcion', genre: 'Ensayo' },
  { match: /fiction|ficci[oó]n|novel/i, type: 'ficcion', genre: 'Novela' }
];

function inferTypeAndGenre(categories = []) {
  const joined = (categories || []).join(' · ');
  if (!joined) return { typeHint: '', genreHint: '' };
  for (const rule of GENRE_KEYWORDS) {
    if (rule.match.test(joined)) {
      return { typeHint: rule.type, genreHint: rule.genre };
    }
  }
  return { typeHint: '', genreHint: '' };
}

function cleanGoogleCover(imageLinks) {
  const raw = imageLinks?.thumbnail || imageLinks?.smallThumbnail || '';
  if (!raw) return '';
  return raw
    .replace(/^http:\/\//i, 'https://')
    .replace(/&edge=curl/gi, '');
}

async function fetchWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchGoogleBooks(query) {
  const url = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}&maxResults=6&printType=books`;
  const data = await fetchWithTimeout(url);
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .map((item) => {
      const info = item.volumeInfo || {};
      const title = (info.title || '').trim();
      if (!title) return null;
      const { typeHint, genreHint } = inferTypeAndGenre(info.categories);
      return {
        source: 'Google Books',
        title,
        author: Array.isArray(info.authors) ? info.authors.join(', ') : '',
        totalPages: Number(info.pageCount) > 0 ? Number(info.pageCount) : '',
        coverUrl: cleanGoogleCover(info.imageLinks),
        year: (info.publishedDate || '').slice(0, 4),
        typeHint,
        genreHint
      };
    })
    .filter(Boolean);
}

async function searchOpenLibrary(query) {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&limit=6&fields=title,author_name,number_of_pages_median,cover_i,first_publish_year,subject`;
  const data = await fetchWithTimeout(url);
  const docs = Array.isArray(data?.docs) ? data.docs : [];
  return docs
    .map((doc) => {
      const title = (doc.title || '').trim();
      if (!title) return null;
      const { typeHint, genreHint } = inferTypeAndGenre((doc.subject || []).slice(0, 8));
      const coverUrl = doc.cover_i
        ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg`
        : '';
      return {
        source: 'Open Library',
        title,
        author: Array.isArray(doc.author_name) ? doc.author_name.slice(0, 2).join(', ') : '',
        totalPages: Number(doc.number_of_pages_median) > 0 ? Number(doc.number_of_pages_median) : '',
        coverUrl,
        year: doc.first_publish_year ? String(doc.first_publish_year) : '',
        typeHint,
        genreHint
      };
    })
    .filter(Boolean);
}

/**
 * Searches public book catalogs (Google Books with Open Library fallback).
 * Returns { ok, results, source, error }.
 */
export async function searchBooksOnline(rawQuery) {
  const query = String(rawQuery || '').trim();
  if (query.length < 2) {
    return { ok: false, results: [], error: 'Escribe al menos 2 caracteres para buscar.' };
  }
  if (!navigator.onLine) {
    return { ok: false, results: [], error: 'Sin conexión a internet. Puedes rellenar la ficha manualmente.' };
  }

  try {
    const googleResults = await searchGoogleBooks(query);
    if (googleResults.length) {
      return { ok: true, results: googleResults, source: 'Google Books' };
    }
  } catch {
    // Fall back silently to Open Library
  }

  try {
    const olResults = await searchOpenLibrary(query);
    if (olResults.length) {
      return { ok: true, results: olResults, source: 'Open Library' };
    }
    return { ok: true, results: [], source: 'Open Library' };
  } catch {
    return {
      ok: false,
      results: [],
      error: 'No se pudo consultar el catálogo en este momento. Puedes rellenar los datos a mano.'
    };
  }
}
