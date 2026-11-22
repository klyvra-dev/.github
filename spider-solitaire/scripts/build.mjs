// Bundles the game into one self-contained HTML file (dist/spider.html): styles and all modules inlined.
// The output has no <html>/<head>/<body> wrapper so it can be embedded or published as a single page.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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
const out = `<title>Пасьянс Паук</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;700&family=Outfit:wght@600&family=Unbounded:wght@600&display=swap">
<style>
${read('src/style.css')}</style>

${markup}

<script>
(() => {
'use strict';
${js}})();
</script>
`;
mkdirSync(resolve(root, 'dist'), { recursive: true });
writeFileSync(resolve(root, 'dist/spider.html'), out);
console.log(`dist/spider.html  ${(out.length / 1024).toFixed(1)} KB`);
