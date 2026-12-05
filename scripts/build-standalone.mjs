import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function stripModuleSyntax(src) {
  return src
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
    .replace(/\bexport\s+(?=(const|let|var|function|class)\b)/g, '');
}

const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const geometryJs = stripModuleSyntax(fs.readFileSync(path.join(root, 'src', 'geometry.js'), 'utf8'));
const shadersJs = stripModuleSyntax(fs.readFileSync(path.join(root, 'src', 'shaders.js'), 'utf8'));
const audioJs = stripModuleSyntax(fs.readFileSync(path.join(root, 'src', 'audio.js'), 'utf8'));
const rendererJs = stripModuleSyntax(fs.readFileSync(path.join(root, 'src', 'renderer.js'), 'utf8'));
const mainJs = stripModuleSyntax(fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8'));

const bundledScript = `<script>
(function () {
'use strict';
${geometryJs}
${shadersJs}
${audioJs}
${rendererJs}
${mainJs}
})();
</script>`;

const standaloneHtml = indexHtml.replace(
  /<script\s+type="module"\s+src="\.\/src\/main\.js"><\/script>/,
  bundledScript
);

if (standaloneHtml === indexHtml) {
  throw new Error('Failed to inject standalone bundle into index.html template');
}

fs.writeFileSync(path.join(root, 'lily.html'), standaloneHtml, 'utf8');
console.log('Generated standalone lily.html successfully.');
