import { openDB } from 'idb';

const DATABASE_NAME = 'liquid-pdf-library';
const DATABASE_VERSION = 1;

let databasePromise;

function database() {
  if (!databasePromise) {
    databasePromise = openDB(DATABASE_NAME, DATABASE_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) {
          db.createObjectStore('documents', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('pageContent')) {
          db.createObjectStore('pageContent', { keyPath: 'key' });
        }
      },
    }).catch((error) => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

export async function listDocuments() {
  const db = await database();
  const documents = await db.getAll('documents');
  return documents
    .map(({ file, ...metadata }) => metadata)
    .sort((a, b) => (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt));
}

export async function getDocument(id) {
  const db = await database();
  return db.get('documents', id);
}

export async function saveDocument(document) {
  const db = await database();
  await db.put('documents', document);
  return document;
}

export async function removeDocument(id) {
  const db = await database();
  const transaction = db.transaction(['documents', 'pageContent'], 'readwrite');
  await transaction.objectStore('documents').delete(id);
  const pages = await transaction.objectStore('pageContent').getAllKeys();
  const prefix = `${id}:`;
  for (const key of pages) {
    if (String(key).startsWith(prefix)) transaction.objectStore('pageContent').delete(key);
  }
  await transaction.done;
}

export function contentKey(documentId, pageNumber, language = 'native') {
  return `${documentId}:${pageNumber}:${language}`;
}

export async function getPageContent(documentId, pageNumber, language = 'native') {
  const db = await database();
  return db.get('pageContent', contentKey(documentId, pageNumber, language));
}

export async function savePageContent(documentId, pageNumber, language, content) {
  const db = await database();
  const record = {
    ...content,
    key: contentKey(documentId, pageNumber, language),
    documentId,
    pageNumber,
    language,
    savedAt: Date.now(),
  };
  await db.put('pageContent', record);
  return record;
}

export async function clearPageContent(documentId, pageNumber, language) {
  const db = await database();
  await db.delete('pageContent', contentKey(documentId, pageNumber, language));
}
