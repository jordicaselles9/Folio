import { uid } from './utils.js';

const DB_NAME = 'folio_reading_db';
const DB_VERSION = 1;

let dbInstance = null;

export function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('entries')) {
        const entryStore = db.createObjectStore('entries', { keyPath: 'id' });
        entryStore.createIndex('bookId', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      dbInstance = req.result;
      dbInstance.onclose = () => { dbInstance = null; };
      dbInstance.onversionchange = () => {
        dbInstance?.close();
        dbInstance = null;
      };
      resolve(dbInstance);
    };

    req.onerror = () => reject(req.error);
  });
}

function txPromise(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Error en transacción de IndexedDB'));
    tx.onabort = () => reject(tx.error || new Error('Transacción de IndexedDB abortada'));
  });
}

export async function getAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export async function putRecord(storeName, value) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  const promise = txPromise(tx);
  tx.objectStore(storeName).put(value);
  return promise;
}

export async function deleteRecord(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  const promise = txPromise(tx);
  tx.objectStore(storeName).delete(key);
  return promise;
}

export async function getMeta(key, fallback = null) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const req = tx.objectStore('meta').get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key, value) {
  return putRecord('meta', { key, value });
}

export async function replaceAllData({ books = [], entries = [], tombstones = {} }) {
  const db = await openDB();
  const tx = db.transaction(['books', 'entries', 'meta'], 'readwrite');
  const bStore = tx.objectStore('books');
  const eStore = tx.objectStore('entries');
  const mStore = tx.objectStore('meta');
  bStore.clear();
  eStore.clear();
  for (const b of books) bStore.put(b);
  for (const e of entries) eStore.put(e);
  mStore.put({ key: 'tombstones', value: tombstones });
  return txPromise(tx);
}

export function createSampleLibrary() {
  const now = new Date();
  const daysAgo = (n) => {
    const d = new Date(now.getTime() - n * 86400000);
    return d.toISOString().slice(0, 10);
  };
  const isoAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString();

  const b1 = uid('bk');
  const b2 = uid('bk');
  const b3 = uid('bk');
  const b4 = uid('bk');

  const books = [
    {
      id: b1,
      isSample: true,
      title: 'Los pilares de la Tierra',
      author: 'Ken Follett',
      coverUrl: '',
      type: 'ficcion',
      status: 'finished',
      format: 'fisico',
      genre: 'Histórica',
      tags: ['medieval', 'imprescindible'],
      series: 'Kingsbridge',
      seriesOrder: 1,
      totalPages: 1040,
      currentPage: 1040,
      progressPercent: 100,
      rereads: 1,
      startDate: daysAgo(75),
      endDate: daysAgo(40),
      priority: 'media',
      queueReason: '',
      pauseReason: '',
      ratingOverall: 9.2,
      ratingDimensions: {
        historia: 9.5,
        personajes: 9,
        ritmo: 9,
        ambientacion: 10,
        profundidad: 8.5,
        estilo: 8.5,
        experiencia: 9.5
      },
      worldNotes: {
        characters: '**Tom Builder**: obsesión noble por construir algo que le sobreviva.\n**Prior Philip**: liderazgo sereno y ético frente al cinismo político.\n**Aliena**: resiliencia pura.',
        setting: 'Inglaterra del siglo XII (La Anarquía). El contraste entre la brutalidad feudal y la luz de la catedral gótica.',
        plot: 'La catedral funciona como columna vertebral del tiempo: generaciones cambian, pero la obra permanece.'
      },
      closure: {
        takeaway: 'Construir algo valioso casi nunca depende de un solo golpe de suerte, sino de sostener una visión durante décadas mientras el mundo cambia alrededor.',
        learned: 'La ingeniería y la paciencia detrás de las catedrales medievales y cómo el liderazgo ético puede sobrevivir sin volverse ingenuo.',
        changedMind: 'Pensaba que una novela tan extensa perdería ritmo, pero la alternancia de perspectivas mantiene la tensión viva.',
        memory: 'La sensación de ver cómo el sueño de Tom pasa de generación en generación hasta convertirse en piedra y luz.',
        favCharacter: 'Prior Philip',
        favScene: 'La reconstrucción de la bóveda tras el derrumbe',
        favQuote: 'La belleza es una forma de esperanza que no necesita permiso para existir.'
      },
      sessions: [
        { id: uid('ses'), date: daysAgo(55), startPage: 500, endPage: 620, pagesRead: 120, durationMinutes: 145 },
        { id: uid('ses'), date: daysAgo(45), startPage: 820, endPage: 940, pagesRead: 120, durationMinutes: 130 },
        { id: uid('ses'), date: daysAgo(40), startPage: 940, endPage: 1040, pagesRead: 100, durationMinutes: 115 }
      ],
      createdAt: isoAgo(75),
      updatedAt: isoAgo(40)
    },
    {
      id: b2,
      isSample: true,
      title: 'Un mundo sin fin',
      author: 'Ken Follett',
      coverUrl: '',
      type: 'ficcion',
      status: 'reading',
      format: 'fisico',
      genre: 'Histórica',
      tags: ['medieval', 'imprescindible'],
      series: 'Kingsbridge',
      seriesOrder: 2,
      totalPages: 1180,
      currentPage: 430,
      progressPercent: 36,
      rereads: 0,
      startDate: daysAgo(12),
      endDate: '',
      priority: 'alta',
      queueReason: '',
      pauseReason: '',
      ratingOverall: null,
      ratingDimensions: {},
      worldNotes: {
        characters: '**Caris**: mente científica y valiente adelantada a su época.\n**Merthin**: heredero del espíritu constructor de Jack.',
        setting: 'Kingsbridge dos siglos después, con la sombra de la peste negra acercándose.',
        plot: 'El secreto enterrado en el bosque une a los cuatro protagonistas desde niños.'
      },
      closure: {},
      sessions: [
        { id: uid('ses'), date: daysAgo(8), startPage: 140, endPage: 225, pagesRead: 85, durationMinutes: 90 },
        { id: uid('ses'), date: daysAgo(5), startPage: 225, endPage: 310, pagesRead: 85, durationMinutes: 95 },
        { id: uid('ses'), date: daysAgo(2), startPage: 310, endPage: 385, pagesRead: 75, durationMinutes: 80 },
        { id: uid('ses'), date: daysAgo(1), startPage: 385, endPage: 430, pagesRead: 45, durationMinutes: 50 }
      ],
      createdAt: isoAgo(12),
      updatedAt: isoAgo(1)
    },
    {
      id: b3,
      isSample: true,
      title: 'Meditaciones',
      author: 'Marco Aurelio',
      coverUrl: '',
      type: 'no_ficcion',
      status: 'finished',
      format: 'digital',
      genre: 'Filosofía',
      tags: ['estoicismo', 'relectura'],
      series: '',
      seriesOrder: '',
      totalPages: 240,
      currentPage: 240,
      progressPercent: 100,
      rereads: 2,
      startDate: daysAgo(110),
      endDate: daysAgo(92),
      priority: 'alta',
      queueReason: '',
      pauseReason: '',
      ratingOverall: 9.6,
      ratingDimensions: {
        ideas: 10,
        estructura: 7.5,
        ritmo: 8.5,
        rigor: 9,
        profundidad: 10,
        aplicabilidad: 10,
        experiencia: 9.5
      },
      worldNotes: {
        keyIdeas: '- La mente sufre más por sus juicios sobre los hechos que por los hechos mismos.\n- Recordar la brevedad del tiempo aclara qué merece atención.\n- Actuar con serenidad hacia el bien común incluso ante la fricción diaria.'
      },
      closure: {
        takeaway: 'No es un libro para leer una vez y cerrar, sino un cuaderno de calibración mental al que volver cuando el ruido externo sube.',
        learned: 'La importancia de escribirte a ti mismo sin audiencia para aclarar tus valores.',
        changedMind: 'Dejé de ver el estoicismo como frialdad emocional; en realidad es atención consciente y templanza.',
        memory: 'Leer dos páginas antes de dormir reduce inmediatamente la urgencia artificial del día.',
        favCharacter: 'Marco Aurelio',
        favScene: 'Libro IV — El refugio interior',
        favQuote: 'La felicidad de tu vida depende de la calidad de tus pensamientos.'
      },
      sessions: [
        { id: uid('ses'), date: daysAgo(100), startPage: 80, endPage: 160, pagesRead: 80, durationMinutes: 95 },
        { id: uid('ses'), date: daysAgo(92), startPage: 160, endPage: 240, pagesRead: 80, durationMinutes: 100 }
      ],
      createdAt: isoAgo(110),
      updatedAt: isoAgo(90)
    },
    {
      id: b4,
      isSample: true,
      title: 'El hombre en busca de sentido',
      author: 'Viktor E. Frankl',
      coverUrl: '',
      type: 'no_ficcion',
      status: 'queue',
      format: 'fisico',
      genre: 'Psicología',
      tags: ['sentido', 'clásico'],
      series: '',
      seriesOrder: '',
      totalPages: 168,
      currentPage: 0,
      progressPercent: 0,
      rereads: 0,
      startDate: '',
      endDate: '',
      priority: 'alta',
      queueReason: 'Conectar sus ideas sobre propósito y libertad interior con lo subrayado en Marco Aurelio.',
      pauseReason: '',
      ratingOverall: null,
      ratingDimensions: {},
      worldNotes: {},
      closure: {},
      sessions: [],
      createdAt: isoAgo(5),
      updatedAt: isoAgo(5)
    }
  ];

  const entries = [
    {
      id: uid('ent'),
      bookId: b3,
      type: 'cita',
      content: 'Tienes poder sobre tu mente, no sobre los acontecimientos externos. Date cuenta de esto y encontrarás fuerza.',
      page: 112,
      chapter: 'Libro VI',
      tags: ['serenidad', 'propósito', 'valores'],
      isSpoiler: false,
      actionStatus: 'pendiente',
      reflections: [
        { id: uid('ref'), date: daysAgo(20), text: 'Releída en una semana complicada en el trabajo: separar hechos de interpretaciones me ahorró horas de desgaste.' }
      ],
      createdAt: isoAgo(95),
      updatedAt: isoAgo(20)
    },
    {
      id: uid('ent'),
      bookId: b3,
      type: 'accion',
      content: 'Dedicar **5 minutos al cerrar el día** a revisar una reacción impulsiva y escribir cómo respondería con más calma mañana.',
      page: 148,
      chapter: 'Libro VIII',
      tags: ['hábitos', 'valores'],
      isSpoiler: false,
      actionStatus: 'en_practica',
      reflections: [],
      createdAt: isoAgo(93),
      updatedAt: isoAgo(93)
    },
    {
      id: uid('ent'),
      bookId: b3,
      type: 'pregunta',
      content: '¿Cuántas de las cosas que hoy considero urgentes seguirán importándome dentro de un año?',
      page: 84,
      chapter: 'Libro IV',
      tags: ['propósito', 'tiempo'],
      isSpoiler: false,
      actionStatus: 'pendiente',
      reflections: [],
      createdAt: isoAgo(96),
      updatedAt: isoAgo(96)
    },
    {
      id: uid('ent'),
      bookId: b2,
      type: 'reflexion',
      content: 'Caris representa muy bien el choque entre observar la realidad con rigor y aceptar la tradición sin cuestionarla. Me encanta cómo Follett conecta el oficio práctico con los valores morales.',
      page: 342,
      chapter: 'Segunda parte',
      tags: ['valores', 'coraje'],
      isSpoiler: false,
      actionStatus: 'pendiente',
      reflections: [],
      createdAt: isoAgo(3),
      updatedAt: isoAgo(3)
    },
    {
      id: uid('ent'),
      bookId: b2,
      type: 'teoria',
      content: 'Sospecho que la carta enterrada en el bosque por sir Thomas acabará en manos de Godwyn justo cuando el priorato entre en crisis económica.',
      page: 410,
      chapter: 'Tercera parte',
      tags: ['intriga'],
      isSpoiler: true,
      actionStatus: 'pendiente',
      reflections: [],
      createdAt: isoAgo(1),
      updatedAt: isoAgo(1)
    },
    {
      id: uid('ent'),
      bookId: b1,
      type: 'cita',
      content: 'El secreto de construir una catedral no es solo saber tallar piedra, sino creer que merece la pena empezar algo que quizá no verás terminado.',
      page: 618,
      chapter: 'Parte IV',
      tags: ['propósito', 'legado'],
      isSpoiler: false,
      actionStatus: 'pendiente',
      reflections: [],
      createdAt: isoAgo(50),
      updatedAt: isoAgo(50)
    }
  ];

  return { books, entries };
}
