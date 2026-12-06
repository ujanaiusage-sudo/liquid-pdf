import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const svg = await readFile(resolve(root, 'public/icons/icon.svg'));
const publicIcons = resolve(root, 'public/icons');
await mkdir(publicIcons, { recursive: true });
await Promise.all([
  sharp(svg).resize(192, 192).png().toFile(resolve(publicIcons, 'icon-192.png')),
  sharp(svg).resize(512, 512).png().toFile(resolve(publicIcons, 'icon-512.png')),
]);

const androidResources = resolve(root, 'android/app/src/main/res');
try {
  await stat(androidResources);
  const densitySizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  const resources = await readdir(androidResources, { withFileTypes: true });
  await Promise.all(resources.filter((entry) => entry.isDirectory() && entry.name.startsWith('mipmap-')).map(async (entry) => {
    const density = entry.name.replace('mipmap-', '');
    const size = densitySizes[density];
    if (!size) return;
    const directory = join(androidResources, entry.name);
    await Promise.all(['ic_launcher.png', 'ic_launcher_round.png'].map((name) =>
      sharp(svg).resize(size, size).png().toFile(join(directory, name))));
  }));

  const adaptiveIcons = resolve(androidResources, 'mipmap-anydpi-v26');
  await rm(join(adaptiveIcons, 'ic_launcher.xml'), { force: true });
  await rm(join(adaptiveIcons, 'ic_launcher_round.xml'), { force: true });

  const splashFiles = [];
  for (const entry of resources.filter((item) => item.isDirectory() && (item.name.startsWith('drawable-port-') || item.name.startsWith('drawable-land-') || item.name === 'drawable'))) {
    const path = join(androidResources, entry.name, 'splash.png');
    try { await stat(path); splashFiles.push(path); } catch { /* Not a splash resource folder. */ }
  }
  const iconSizeFor = (width, height) => Math.round(Math.min(width, height) * 0.205);
  await Promise.all(splashFiles.map(async (path) => {
    const metadata = await sharp(path).metadata();
    const width = metadata.width || 480;
    const height = metadata.height || 320;
    const iconSize = iconSizeFor(width, height);
    const mark = await sharp(svg).resize(iconSize, iconSize).png().toBuffer();
    await sharp({ create: { width, height, channels: 4, background: '#0c100e' } })
      .composite([{ input: mark, left: Math.round((width - iconSize) / 2), top: Math.round((height - iconSize) / 2) }])
      .png().toFile(path);
  }));
  console.log(`Created web/Android icons and branded ${splashFiles.length} Android splash images.`);
} catch {
  console.log('Created web icons. Run this again after adding the Android platform to apply native icons.');
}
