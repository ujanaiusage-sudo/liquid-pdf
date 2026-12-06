import { readdir, writeFile, stat } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const dist = resolve(root, 'dist');
const manifestPath = resolve(dist, 'manifest.webmanifest');

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const result = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(path));
    else if (entry.name !== 'sw.js' && !entry.name.endsWith('.map')) result.push(path);
  }
  return result;
}

const files = await walk(dist);
const assets = files
  .filter((path) => path !== manifestPath)
  .map((path) => `./${relative(dist, path).split(sep).join('/')}`);
const manifest = JSON.stringify(assets);
const sw = `const CACHE = 'liquid-pdf-shell-v1';\nconst ASSETS = ${manifest};\n\nself.addEventListener('install', (event) => {\n  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));\n});\n\nself.addEventListener('activate', (event) => {\n  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith('liquid-pdf-') && key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));\n});\n\nself.addEventListener('fetch', (event) => {\n  if (event.request.method !== 'GET') return;\n  const requestUrl = new URL(event.request.url);\n  if (requestUrl.origin !== self.location.origin) return;\n  event.respondWith(caches.match(event.request).then((cached) => {\n    if (cached) return cached;\n    return fetch(event.request).then((response) => {\n      if (response.ok && event.request.mode === 'navigate') {\n        const copy = response.clone();\n        caches.open(CACHE).then((cache) => cache.put('./index.html', copy));\n      }\n      return response;\n    });\n  }));\n});\n`;

await writeFile(resolve(dist, 'sw.js'), sw, 'utf8');
const totalBytes = (await Promise.all(files.map(async (path) => (await stat(path)).size))).reduce((sum, size) => sum + size, 0);
console.log(`Generated offline service worker for ${files.length} assets (${(totalBytes / 1024 / 1024).toFixed(1)} MiB).`);
