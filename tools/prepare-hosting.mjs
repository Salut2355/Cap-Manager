import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const clientDistDir = path.join(rootDir, 'dist', 'client');
const outDir = path.join(rootDir, 'hosting');

if (!fs.existsSync(path.join(clientDistDir, 'index.html'))) {
  throw new Error('Missing Vite production build in dist/client. Run npm run build:client first.');
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// 1. Copy compiled Vite SPA bundle (index.html + assets/*.js|css)
fs.cpSync(clientDistDir, outDir, { recursive: true });

// 2. Copy required root PWA / icon files
for (const entry of ['manifest.json', 'service-worker.js', 'favicon.ico', 'favicon.svg']) {
  const src = path.join(rootDir, entry);
  const dest = path.join(outDir, entry);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required hosting asset: ${entry}`);
  }
  fs.cpSync(src, dest);
}

// 3. Merge brand, fonts, and PWA icons into hosting/assets without overwriting Vite bundles
for (const assetDir of ['brand', 'fonts', 'icons']) {
  const srcDir = path.join(rootDir, 'assets', assetDir);
  const destDir = path.join(outDir, 'assets', assetDir);
  if (fs.existsSync(srcDir)) {
    fs.mkdirSync(destDir, { recursive: true });
    fs.cpSync(srcDir, destDir, { recursive: true });
  }
}

// 4. Emit Cloudflare Pages SPA routing (_redirects) & cache/security headers (_headers)
const headersContent = [
  '/*',
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '',
  '/index.html',
  '  Cache-Control: no-store',
  '',
  '/service-worker.js',
  '  Cache-Control: no-store',
  '',
  '/manifest.json',
  '  Cache-Control: no-store',
  '',
  '/assets/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '',
].join('\n');

const redirectsContent = '/* /index.html 200\n';

fs.writeFileSync(path.join(outDir, '_headers'), headersContent, 'utf8');
fs.writeFileSync(path.join(outDir, '_redirects'), redirectsContent, 'utf8');

console.log(`Static hosting bundle (Cloudflare Pages & Firebase) prepared in ${outDir}`);
