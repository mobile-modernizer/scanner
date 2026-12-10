import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asCode, asText, oneLine } from '../src/report/md-text.ts';

test('asCode keeps a text with backticks in one code span', () => {
  assert.equal(asCode('a`b``c'), '```a`b``c```');
  assert.equal(asCode('plain'), '`plain`');
  // A text that begins or ends with a backtick or a space gets one space of padding.
  assert.equal(asCode('`x'), '`` `x ``');
  assert.equal(asCode('x '), '` x  `');
});

test('asCode turns line breaks into spaces and writes | as \\| in a cell', () => {
  assert.equal(asCode('a\nb\r\nc\td|e'), '`a b c d|e`');
  assert.equal(asCode('a\nb|c', 'cell'), '`a b\\|c`');
  // An empty text is one space.
  assert.equal(asCode(''), '`   `');
});

test('asText escapes < > & [ ] * _ | ~ # and the backslash', () => {
  assert.equal(asText('x < > & [ ] * _ | ~ # \\ `'), 'x &lt; &gt; &amp; \\[ \\] \\* \\_ \\| \\~ \\# \\\\ \\`');
  assert.equal(asText('[x](y) **b** <img src=y>'), '\\[x\\](y) \\*\\*b\\*\\* &lt;img src=y&gt;');
});

test('asText puts a word with ://, a word that begins with www. and a word like lib@1.5.0 into a code span', () => {
  assert.equal(
    asText('see [x](http://x.example) and www.x.example and lib@1.5.0'),
    'see `[x](http://x.example`) and `www.x.example` and `lib@1.5.0`',
  );
  assert.equal(asText('a|http://x.example|b', 'cell'), '`a\\|http://x.example\\|b`');
});

test('asText gives one line for a text with line breaks', () => {
  const out = asText('first\nsecond\r\nthird\tfourth\rfifth');
  assert.equal(out, 'first second third fourth fifth');
  assert.equal(out.includes('\n'), false);
  assert.equal(asText('a   b'), 'a b');
});

test('asText puts into a code span a first word that would start a list, and words GitHub may turn into a mention, an issue link or an emoji', () => {
  assert.equal(asText('- sets'), '`-` sets');
  assert.equal(asText('+ sets'), '`+` sets');
  assert.equal(asText('12. sets'), '`12`. sets');
  assert.equal(asText('3) sets'), '`3`) sets');
  assert.equal(asText('a - b'), 'a - b');
  assert.equal(asText('by @someone'), 'by `@someone`');
  assert.equal(asText('see #12'), 'see `#12`');
  assert.equal(asText('look :octocat: here'), 'look `:octocat`: here');
  assert.equal(asText('see (www.x.example)'), 'see `(www.x.example`)');
});

// Dollar signs, invisible characters and autolinked words

test('asText escapes $: "$m$" and "$(INHERITED_X)" give "\\$m\\$" and "\\$(INHERITED\\_X)"', () => {
  assert.equal(asText('$m$'), '\\$m\\$');
  assert.equal(asText('$(INHERITED_X)'), '\\$(INHERITED\\_X)');
  assert.equal(asText('costs $5 and $$x$$'), 'costs \\$5 and \\$\\$x\\$\\$');
});

test('oneLine writes U+202E, U+2066 to U+2069, U+200B, U+00AD, U+2028, U+2029 and U+0085 as \\u escapes, in asText and in asCode', () => {
  const hidden = 'a‮b⁦c⁧d⁨e⁩f​g­h i j\u0085k';
  const escaped = 'a\\u202Eb\\u2066c\\u2067d\\u2068e\\u2069f\\u200Bg\\u00ADh\\u2028i\\u2029j\\u0085k';
  assert.equal(oneLine(hidden), escaped);
  assert.equal(oneLine('x\ny\r\nz\tw'), 'x y z w');
  // In plain text the backslash is escaped, so that a reader sees ‮.
  assert.equal(
    asText(hidden),
    'a\\\\u202Eb\\\\u2066c\\\\u2067d\\\\u2068e\\\\u2069f\\\\u200Bg\\\\u00ADh\\\\u2028i\\\\u2029j\\\\u0085k',
  );
  assert.equal(asCode(hidden), '`a\\u202Eb\\u2066c\\u2067d\\u2068e\\u2069f\\u200Bg\\u00ADh\\u2028i\\u2029j\\u0085k`');
  // Other characters of category Cf, also outside the first plane, and the byte order mark.
  assert.equal(oneLine('﻿x‎y\u{E0041}'), '\\uFEFFx\\u200Ey\\uDB40\\uDC41');
});

test('asText puts GH-12 and deadbeef1234567 into code spans and leaves "deadbeef" and "1234567" as text', () => {
  assert.equal(
    asText('see GH-12 and deadbeef1234567, not deadbeef or 1234567'),
    'see `GH-12` and `deadbeef1234567`, not deadbeef or 1234567',
  );
  assert.equal(asText('fixes:GH-7 abc1234 abcdef0123456789abcdef0123456789abcdef01'), '`fixes:GH-7` `abc1234` `abcdef0123456789abcdef0123456789abcdef01`');
  // Longer than 40 characters, shorter than 7, or not only 0-9a-f: text.
  assert.equal(
    asText('abcdef0123456789abcdef0123456789abcdef012 abc123 DEADBEEF1234567 deadbeeg1234567 GH-x'),
    'abcdef0123456789abcdef0123456789abcdef012 abc123 DEADBEEF1234567 deadbeeg1234567 GH-x',
  );
});

test('"see www.z.example." keeps the full stop outside the code span', () => {
  assert.equal(asText('see www.z.example.'), 'see `www.z.example`.');
  assert.equal(asText('(GH-12), deadbeef1234567; x@y.example!? http://a.example/b)'), '`(GH-12`), `deadbeef1234567`; `x@y.example`!? `http://a.example/b`)');
  assert.equal(asText('1. step'), '`1`. step');
});
