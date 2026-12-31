// Prerenders the landing page: takes the Vite client build (site/dist) and the
// SSR bundle (site/ssr/entry-server.js), injects the rendered HTML into the
// template, then copies the result into docs/ for GitHub Pages.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const siteDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(siteDir, '..');
const distDir = path.join(siteDir, 'dist');
const docsDir = path.join(root, 'docs');

const { render } = await import(pathToFileURL(path.join(siteDir, 'ssr', 'entry-server.js')).href);
const appHtml = await render();

const template = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
if (!template.includes('<!--app-html-->') && !template.includes('<div id="app"></div>')) {
  throw new Error('index.html template placeholder missing');
}
let html = template.replace('<!--app-html-->', appHtml).replace('<div id="app"></div>', `<div id="app">${appHtml}</div>`);
// SSR resolves BASE_URL to "/", but docs/ is served under /golden-fleece/ — force relative.
html = html.replaceAll('src="/screenshot.png"', 'src="./screenshot.png"');

fs.rmSync(docsDir, { recursive: true, force: true });
fs.mkdirSync(docsDir, { recursive: true });
fs.writeFileSync(path.join(docsDir, 'index.html'), html);
fs.writeFileSync(path.join(docsDir, '.nojekyll'), '');

// copy client assets + public files
const assetsDir = path.join(distDir, 'assets');
if (fs.existsSync(assetsDir)) fs.cpSync(assetsDir, path.join(docsDir, 'assets'), { recursive: true });
for (const f of fs.readdirSync(distDir)) {
  if (f === 'index.html' || f === 'assets') continue;
  fs.cpSync(path.join(distDir, f), path.join(docsDir, f), { recursive: true });
}

const hasH1 = /<h1[\s>]/.test(html);
console.log(`prerendered docs/index.html (${html.length} bytes, h1=${hasH1})`);
