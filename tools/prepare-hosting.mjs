import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'hosting');

const publicEntries = [
  'index.html',
  'manifest.json',
  'service-worker.js',
  'favicon.ico',
  'favicon.svg',
  'css',
  'js',
  'dist',
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const entry of publicEntries) {
  const src = path.join(rootDir, entry);
  const dest = path.join(outDir, entry);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required hosting asset: ${entry}`);
  }
  fs.cpSync(src, dest, { recursive: true });
}

const brandSrc = path.join(rootDir, 'assets', 'brand');
const brandDest = path.join(outDir, 'assets', 'brand');
if (fs.existsSync(brandSrc)) {
  fs.mkdirSync(path.dirname(brandDest), { recursive: true });
  fs.cpSync(brandSrc, brandDest, { recursive: true });
}

console.log(`Firebase Hosting bundle prepared in ${outDir}`);
