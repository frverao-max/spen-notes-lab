#!/usr/bin/env node
/**
 * Bundles S-Pen Notes Lab (HTML + CSS + all 6 modular ES modules) into a single
 * self-contained HTML file (`dist/spen-notes-lab.html`) with zero external dependencies.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = "/home/antigravity/spen-notes-lab";
const OUT_DIR = path.join(ROOT, "dist");
fs.mkdirSync(OUT_DIR, { recursive: true });

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const css = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");

// Ordered dependency graph (leaf modules first -> app orchestrator last)
const moduleFiles = [
  "mecanicas/01-spen-fisica/spen-physics-engine.mjs",
  "mecanicas/03-motor-lapices/pen-engine.mjs",
  "mecanicas/07-gestos-tinta-nebo/ink-gestures.mjs",
  "mecanicas/08-cinta-estudio-y-laser/study-tools.mjs",
  "mecanicas/09-regla-y-precision-concepts/precision-ruler.mjs",
  "mecanicas/02-hoja-infinita/infinite-canvas.mjs",
  "mecanicas/04-popup-rapido-spen/hand-safe-popup.mjs",
  "mecanicas/05-recorte-ia-export/ai-ink-bridge.mjs",
  "mecanicas/06-simulador-spen/spen-writing-simulator.mjs",
  "mecanicas/10-auditoria-integral/mechanics-audit.mjs",
  "mecanicas/11-captura-anotacion-ia/capture-studio.mjs",
  "app.js",
];

// Strip ES import/export syntax safely and deduplicate shared `const clamp = ...`
let firstClamp = true;
const jsParts = moduleFiles.map((rel) => {
  let code = fs.readFileSync(path.join(ROOT, rel), "utf8");
  // Remove import statements (single-line and multi-line)
  code = code.replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");
  // Strip `export ` prefix on declarations
  code = code.replace(/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, "");
  // Deduplicate top-level `const clamp = ...`
  code = code.replace(/^const clamp = \(v, min, max\) => Math\.max\(min, Math\.min\(max, v\)\);$/gm, (m) => {
    if (firstClamp) {
      firstClamp = false;
      return m;
    }
    return "";
  });
  return `// === ${rel} ===\n${code}`;
});

const combinedJs = `(() => {\n"use strict";\n${jsParts.join("\n\n")}\n})();`;

// Verify syntax via Node's Function constructor before emitting
new Function(combinedJs);

const bundledHtml = html
  .replace(/<link rel="stylesheet" href="\.\/styles\.css(?:\?[^"]*)?" \/>/, `<style>\n${css}\n</style>`)
  .replace(/<script type="module" src="\.\/app\.js(?:\?[^"]*)?"><\/script>/, `<script>\n${combinedJs}\n</script>`);

const outPath = path.join(OUT_DIR, "spen-notes-lab.html");
fs.writeFileSync(outPath, bundledHtml, "utf8");
console.log(`Built ${outPath} (${bundledHtml.length} bytes, syntax OK)`);
