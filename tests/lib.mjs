// Small helpers shared by the Aaroh checks. No outside packages needed.
import fs from 'node:fs';

export function readPage(file) {
  return fs.readFileSync(file, 'utf8');
}

// Every inline <script> block in the page, in order.
export function inlineScripts(html) {
  const out = [];
  const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const attrs = m[1] || '';
    if (/\ssrc\s*=/.test(attrs)) continue;
    if (/type\s*=\s*["']?(?!text\/javascript|module)[a-z]/i.test(attrs)) continue;
    out.push(m[2]);
  }
  return out;
}

export function title(html) {
  const m = html.match(/<title>([^<]*)<\/title>/i);
  return m ? m[1].trim() : '';
}

// The release number in the tab title, e.g. "safe-sync v12 · ..." -> 12.
export function versionNumber(html) {
  const m = title(html).match(/safe-sync v(\d+)/);
  return m ? Number(m[1]) : null;
}

// Return the source of the block that starts at `startText` and runs to the
// matching closing brace (strings and comments are skipped while counting).
// Used to lift one function or object out of the page so it can be tested.
export function extractBlock(src, startText, { trailing = '' } = {}) {
  const at = src.indexOf(startText);
  if (at < 0) throw new Error('Could not find "' + startText + '" in the page');
  const open = src.indexOf('{', at);
  let depth = 0, i = open, q = null;
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (q) {
      if (c === '\\') { i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2) + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) break; }
  }
  if (depth !== 0) throw new Error('Unbalanced braces after "' + startText + '"');
  let end = i + 1;
  if (trailing && src.startsWith(trailing, end)) end += trailing.length;
  return src.slice(at, end);
}
