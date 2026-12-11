// Aaroh static checks: run on every change, no browser needed.
//
//   node static-checks.mjs ../index.html [path-to-live-main-index.html]
//
// With the second file (the copy that is live on main), it also compares the
// two, which catches an older copy of the page being uploaded by mistake.
import vm from 'node:vm';
import fs from 'node:fs';
import { readPage, inlineScripts, title, versionNumber } from './lib.mjs';

const [file = '../index.html', baseFile] = process.argv.slice(2);
const html = readPage(file);
const problems = [];
const notes = [];
const fail = (msg) => problems.push(msg);

// 1. Every script block must be valid JavaScript.
inlineScripts(html).forEach((code, i) => {
  try { new vm.Script(code, { filename: 'script-' + (i + 1) + '.js' }); }
  catch (e) { fail('Script block ' + (i + 1) + ' has a JavaScript error: ' + e.message); }
});

// 2. The tab title must carry a release number, so anyone can tell which
//    version a browser tab is running.
const v = versionNumber(html);
if (v === null) fail('The <title> must contain "safe-sync vN" (the release number). Found: "' + title(html) + '"');
else notes.push('Release number: v' + v + '  (' + title(html) + ')');

// 3. Safety rules that past fixes put in the code. Each one stopped real data
//    loss; if any goes missing, an old or broken copy is about to go live.
const GUARDS = [
  ['Cloud address is the Aaroh project', /xsfljuakylxctytiozup\.supabase\.co/],
  ['Nothing is written to the cloud before the cloud has been read once (Sept 2026 overwrite)', /hydrated\s*:\s*false[\s\S]{0,200}pending\s*:\s*\{\}/],
  ['Queued writes wait for the first cloud read', /if\(!this\.hydrated\)\{\s*this\.pending\[k\]=val;/],
  ['Cloud reads go page by page past 1,000 rows (Sept 2026 missing data)', /order=data_key\.asc&limit='\+PAGE\+'&offset='/],
  ['A partial cloud read counts as a failed read', /Supabase getAll failed/],
  ['An older device copy cannot beat a bigger cloud copy', /lp\.length\s*>\s*cp\.length\s*&&\s*lv\.length\s*>=\s*cv\.length/],
  ['Stale demo data is dropped once the cloud wins', /delete _sb\.pending\[k\]/],
  ['Deliberate cloud edits replace the device copy (Dec 2026, 42 vs 52 colleges)', /function applyCloudEdits\(map\)/],
  ['Cloud edits are applied when the page starts', /try\{\s*applyCloudEdits\(cloudData\);\s*\}catch/],
  ['Cloud edits are applied on each background pull', /var changed=\[\];\s*applyCloudEdits\(map\);/],
  ['Preview copies are read-only', /var AAROH_PREVIEW\s*=/],
  ['Preview copies keep their data in the browser tab only', /if\(AAROH_PREVIEW\)\{[\s\S]{0,120}Object\.defineProperty\(window,'localStorage'/],
  ['The cloud writer refuses to write from a preview copy', /set:function\(k,v\)\{[\s\S]{0,120}if\(AAROH_PREVIEW\)return Promise\.resolve\(null\);/],
  ['Signing out clears this device\'s copy', /signOut:function\(\)\{[\s\S]{0,400}localStorage\.removeItem/],
];
const present = (src) => GUARDS.filter(([, re]) => re.test(src)).map(([name]) => name);
const have = new Set(present(html));
GUARDS.forEach(([name]) => { if (!have.has(name)) fail('Safety rule missing from the page: ' + name); });

// 4. Compare with the copy that is live now.
if (baseFile) {
  const base = readPage(baseFile);
  const bv = versionNumber(base);
  if (bv !== null && v !== null && v <= bv) {
    fail('The release number must go up: live is v' + bv + ', this change is v' + v + '. Bump "safe-sync vN" in the <title>.');
  }
  const shrink = 1 - html.length / base.length;
  if (shrink > 0.05) {
    fail('The page is ' + Math.round(shrink * 100) + '% smaller than the live copy (' + base.length + ' -> ' + html.length +
      ' characters). That usually means an older copy was uploaded. If the removal is intended, say so in the pull request and update this limit.');
  }
  // Data keys the live page uses must still be used.
  const keys = (s) => new Set((s.match(/['"](aaroh_[a-z0-9_]+)['"]/g) || []).map((k) => k.slice(1, -1)));
  const lost = [...keys(base)].filter((k) => !keys(html).has(k));
  if (lost.length) fail('These data keys are used by the live page but not by this change: ' + lost.join(', ') +
    '. Their data would stop showing. If that is intended, say so in the pull request.');
  notes.push('Compared with live: v' + bv + ' -> v' + v + ', size ' + base.length + ' -> ' + html.length);
}

// 5. GitHub Pages runs Markdown files through Jekyll; "{{" or "{%" in a .md
//    file can break the build, and then the live site stops updating.
const mdFiles = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const p = dir + '/' + e.name;
    if (e.isDirectory()) walk(p); else if (p.endsWith('.md')) mdFiles.push(p);
  }
})(new URL('..', import.meta.url).pathname.replace(/\/$/, ''));
for (const p of mdFiles) {
  if (/\{\{|\{%/.test(fs.readFileSync(p, 'utf8'))) fail(p + ' contains "{{" or "{%", which can break the GitHub Pages build.');
}

notes.forEach((n) => console.log('  ' + n));
if (problems.length) {
  console.log('\nFAILED: ' + problems.length + ' problem(s)');
  problems.forEach((p) => console.log('  ✗ ' + p));
  process.exit(1);
}
console.log('\nPASSED: page scripts are valid and all ' + GUARDS.length + ' safety rules are in place.');
