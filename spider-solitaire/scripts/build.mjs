// Bundles the game into one self-contained HTML file (dist/spider.html): styles and all modules inlined.
// The output is a complete document that can be opened directly or published as a single page.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

// Each module becomes an IIFE that returns its exports; imports turn into reads from those objects.
function wrap(name, code) {
  const names = [...code.matchAll(/^export (?:const|function|async function) (\w+)/gm)].map(m => m[1]);
  const body = code
    .replace(/^import \* as (\w+) from '\.\/(\w+)\.js';$/gm, 'const $1 = __$2;')
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm, 'const {$1} = __$2;')
    .replace(/^export /gm, '');
  if (/^(import|export) /m.test(body)) throw new Error(`unhandled import/export in ${name}`);
  return `const __${name} = (() => {\n${body}\nreturn { ${names.join(', ')} };\n})();\n`;
}

const html = read('index.html');
const markup = html.slice(html.indexOf('<!-- body:start -->') + 19, html.indexOf('<!-- body:end -->')).trim();
const js = ['engine', 'solver', 'meta', 'app'].map(n => wrap(n, read(`src/${n}.js`))).join('\n');
const out = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<title>Пасьянс Паук</title>
<meta name="claude:search" content="Пасьянс «Паук» (Spider Solitaire), карточная игра для телефона и компьютера на одну, две или четыре масти. Есть путь из уровней со звёздами, расклад дня, цели, награды и коллекция столов и рубашек. Тёмный стол, белые карты, паутина.">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="claude:viewport-fit-sides" content="cover">
<meta name="theme-color" content="#0b0e1d">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700&family=Outfit:wght@600&family=Unbounded:wght@600&display=swap">
<style>
body{margin:0}[hidden]{display:none!important}
${read('src/style.css')}</style>
</head>
<body>
${markup}

<script>
(() => {
'use strict';
${js}})();
</script>
</body>
</html>
`;
mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/spider.html'), out);
console.log(`dist/spider.html  ${(out.length / 1024).toFixed(1)} KB`);

// List the files of the installable copy in sw.js and stamp them with a hash, so installed games update themselves.
const files = ['index.html', 'manifest.webmanifest', ...['src', 'fonts', 'icons'].flatMap(d => readdirSync(resolve(root, d)).sort().map(f => `${d}/${f}`))];
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(resolve(root, f)));
const sw = read('sw.js')
  .replace(/^const VERSION = .*$/m, `const VERSION = 'spider-${hash.digest('hex').slice(0, 10)}';`)
  .replace(/^const FILES = .*$/m, `const FILES = ${JSON.stringify(['./', ...files])};`);
writeFileSync(resolve(root, 'sw.js'), sw);
