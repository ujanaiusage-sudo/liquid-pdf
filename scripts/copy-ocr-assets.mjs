import { mkdir, readdir, copyFile, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const output = resolve(root, 'public/ocr');
const langs = ['eng', 'ben', 'hin'];

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'core'), { recursive: true });
await mkdir(join(output, 'lang'), { recursive: true });

const workerPath = resolve(root, 'node_modules/tesseract.js/dist/worker.min.js');
await copyFile(workerPath, join(output, 'worker.min.js'));

const coreDirectory = resolve(root, 'node_modules/tesseract.js-core');
const supportedCoreFiles = [
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js',
];
const availableCoreFiles = await readdir(coreDirectory);
const coreFiles = supportedCoreFiles.filter((file) => availableCoreFiles.includes(file));
if (!coreFiles.length) {
  throw new Error(`No Tesseract WASM core files found in ${coreDirectory}`);
}
for (const file of coreFiles) {
  await copyFile(join(coreDirectory, file), join(output, 'core', file));
}

for (const lang of langs) {
  const source = resolve(root, `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`);
  await copyFile(source, join(output, 'lang', `${lang}.traineddata.gz`));
}

console.log(`Prepared offline OCR assets: ${coreFiles.length} core files; ${langs.join(', ')} language models.`);
