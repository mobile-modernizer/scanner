import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from './helpers.ts';

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...filesUnder(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const MODULES = 'http|https|http2|net|tls|dns|dgram|child_process|worker_threads|cluster|vm';
/** An import, `require` or `import()` of a network or process module, `fetch(`, `eval(` or `new Function`. */
const BANNED = new RegExp(
  `(?:\\bfrom\\s*|\\brequire\\(\\s*|\\bimport\\(\\s*|\\bimport\\s+)['"](?:node:)?(?:${MODULES})['"]|\\bfetch\\(|\\beval\\(|\\bnew\\s+Function\\b`,
);

test('the pattern catches every form it is meant to catch', () => {
  for (const mod of MODULES.split('|')) {
    for (const name of [mod, `node:${mod}`]) {
      for (const line of [
        `import x from '${name}';`,
        `import { y } from "${name}";`,
        `import '${name}';`,
        `const x = require('${name}');`,
        `const x = await import('${name}');`,
      ]) {
        assert.match(line, BANNED, line);
      }
    }
  }
  for (const line of ['fetch(url)', 'eval(code)', 'new Function("return 1")', 'new Function ("a", "b")']) {
    assert.match(line, BANNED, line);
  }
  for (const line of ["import { join } from 'node:path';", "import x from './net-config.ts';", 'const evaluate = 1;']) {
    assert.doesNotMatch(line, BANNED, line);
  }
});

test('src has no network or process modules', () => {
  const files = filesUnder(join(repoRoot, 'src'));
  assert.ok(files.length > 0);
  for (const f of files) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), BANNED, f);
  }
});
