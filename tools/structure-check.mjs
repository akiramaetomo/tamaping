// Structure check for `src` (audit finding G9, 2026-12-07): the import
// graph between layers, runtime import cycles, and the longest functions.
// No dependency; reads the TypeScript sources as text.
//
//   npm run structure            report, exit 1 if a layer rule is broken
//   npm run structure -- --top 20   longer function list
//
// Layer rule (`AGENTS.md`, Repository Rules; `docs/development-workflow.md`,
// `Code Audits`): nothing in `sim`, `render` or `audio` imports from `app`,
// `spinLab` or `samples`, and `sim` imports neither `render` nor `audio`.
// A cycle counts only when every import in it is a runtime import:
// `import type` disappears from the built code.
// Function length and branch points are pointers for an audit, not limits.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'src');
const topArg = process.argv.indexOf('--top');
const top = topArg > 0 ? Number(process.argv[topArg + 1]) || 12 : 12;

const FORBIDDEN = {
  sim: ['app', 'spinLab', 'samples', 'render', 'audio'],
  render: ['app', 'spinLab', 'samples'],
  audio: ['app', 'spinLab', 'samples'],
};
// Files that hold only preset data: left out of the function list.
const DATA_FILES = /(factoryPresetData|starterPresetData)\.ts$/;

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path);
    } else if (path.endsWith('.ts')) {
      files.push(path);
    }
  }
})(root);

const rel = (path) => relative(root, path).replaceAll('\\', '/');
const layerOf = (path) => (rel(path).includes('/') ? rel(path).split('/')[0] : rel(path));

// Imports per file: target and whether it is a runtime import.
const imports = new Map();
for (const file of files) {
  const source = readFileSync(file, 'utf8');
  const found = [];
  const statement = /^\s*(import|export)\s+(type\s+)?([^;]*?)\s*from\s+['"](\.[^'"]+)['"]|^\s*import\s+['"](\.[^'"]+)['"]/gm;
  for (const match of source.matchAll(statement)) {
    const spec = match[4] ?? match[5];
    let target = resolve(dirname(file), spec);
    if (!target.endsWith('.ts')) {
      target += '.ts';
    }
    if (!files.includes(target)) {
      continue;
    }
    // `import { type A, type B }` is type-only too.
    const names = match[3] ?? '';
    const allTypes = /^\{[^}]*\}$/s.test(names.trim())
      && names.replace(/[{}\s]/g, '').split(',').filter(Boolean).every((name) => name.startsWith('type'));
    found.push({ target, runtime: !match[2] && !allTypes });
  }
  imports.set(file, found);
}

// Layer edges and broken rules.
const edges = {};
const broken = [];
for (const [file, list] of imports) {
  for (const { target } of list) {
    const from = layerOf(file);
    const to = layerOf(target);
    if (from === to) {
      continue;
    }
    edges[`${from} -> ${to}`] = (edges[`${from} -> ${to}`] ?? 0) + 1;
    if (FORBIDDEN[from]?.includes(to)) {
      broken.push(`${rel(file)} imports ${rel(target)}`);
    }
  }
}

// Runtime cycles: strongly connected components over runtime imports
// (Tarjan's algorithm).
const graph = new Map(files.map((file) => [file, imports.get(file).filter((i) => i.runtime).map((i) => i.target)]));
let counter = 0;
const index = new Map();
const low = new Map();
const stack = [];
const onStack = new Set();
const cycles = [];
function visit(node) {
  index.set(node, counter);
  low.set(node, counter);
  counter += 1;
  stack.push(node);
  onStack.add(node);
  for (const next of graph.get(node)) {
    if (!index.has(next)) {
      visit(next);
      low.set(node, Math.min(low.get(node), low.get(next)));
    } else if (onStack.has(next)) {
      low.set(node, Math.min(low.get(node), index.get(next)));
    }
  }
  if (low.get(node) === index.get(node)) {
    const component = [];
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1) {
      cycles.push(component.map(rel).sort());
    }
  }
}
for (const file of files) {
  if (!index.has(file)) {
    visit(file);
  }
}

// Functions and methods: from a declaration line to its closing brace, with
// a rough count of branch points (`if`, loops, `case`, `&&`, `||`, `??`, `?`).
const declaration = /^\s*(?:export\s+)?(?:async\s+)?(?:function\s+\w+|(?:private\s+|protected\s+|public\s+|static\s+|get\s+|set\s+|async\s+)*[A-Za-z_]\w*)\s*(?:<[^>]*>)?\s*\([^;]*\)\s*(?::[^={]+)?\{\s*$/;
const keyword = /^\s*(if|for|while|switch|catch|return|else)\b/;
const functions = [];
for (const file of files) {
  if (DATA_FILES.test(file)) {
    continue;
  }
  const lines = readFileSync(file, 'utf8').split('\n');
  for (let start = 0; start < lines.length; start += 1) {
    if (!declaration.test(lines[start]) || keyword.test(lines[start])) {
      continue;
    }
    let depth = 0;
    let branches = 0;
    for (let line = start; line < lines.length; line += 1) {
      const code = lines[line].replace(/\/\/.*$/, '').replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '');
      if (line > start) {
        branches += (code.match(/\bif\b|\bfor\b|\bwhile\b|\bcase\b|&&|\|\||\?\?|\?(?![.:])/g) ?? []).length;
      }
      for (const char of code) {
        if (char === '{') {
          depth += 1;
        } else if (char === '}') {
          depth -= 1;
        }
      }
      if (depth === 0) {
        const name = lines[start].trim().replace(/\(.*/, '').replace(/^((export|async|function|private|protected|public|static|get|set)\s+)+/, '');
        functions.push({ lines: line - start + 1, branches, where: `${rel(file)}:${start + 1}`, name });
        break;
      }
    }
  }
}

const importCount = [...imports.values()].reduce((sum, list) => sum + list.length, 0);
console.log(`structure-check: ${files.length} files, ${importCount} relative imports`);
console.log('\nEdges between layers:');
for (const [edge, count] of Object.entries(edges).sort()) {
  console.log(`  ${edge.padEnd(22)} ${count}`);
}
console.log(`\nLayer rule: ${broken.length === 0 ? 'kept' : `BROKEN (${broken.length})`}`);
for (const line of broken) {
  console.log(`  ${line}`);
}
console.log(`\nRuntime import cycles: ${cycles.length}`);
for (const cycle of cycles) {
  console.log(`  ${cycle.join(' <-> ')}`);
}
const row = (f) => `  ${String(f.lines).padStart(4)} ${String(f.branches).padStart(4)}  ${f.where}  ${f.name}`;
console.log(`\nLongest functions (lines, branch points):`);
for (const f of [...functions].sort((a, b) => b.lines - a.lines).slice(0, top)) {
  console.log(row(f));
}
console.log(`\nMost branch points (lines, branch points):`);
for (const f of [...functions].sort((a, b) => b.branches - a.branches).slice(0, top)) {
  console.log(row(f));
}

process.exitCode = broken.length > 0 ? 1 : 0;
