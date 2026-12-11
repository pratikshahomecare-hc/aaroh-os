// Aaroh browser check: opens the page in a real (headless) Chrome, signs in to
// a PRETEND cloud, opens every page in the sidebar and fails if anything
// breaks. Every request to the real cloud is intercepted, so this never reads
// or changes Pratiksha's data, even when it runs against the live site.
//
//   node browser-smoke.mjs ../index.html               (a change, before it goes live)
//   node browser-smoke.mjs https://...live... --live    (the live site, after it goes live)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith('--')) || '../index.html';
const expectLive = args.includes('--live');
const problems = [];
const fail = (m) => problems.push(m);

// Serve a local file over http so it behaves like a website.
let server, url;
if (/^https?:\/\//.test(target)) {
  url = target;
} else {
  const file = path.resolve(target);
  server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = 'http://127.0.0.1:' + server.address().port + '/index.html';
}
const pageHost = new URL(url).host;
const html = await (await fetch(url, { cache: 'no-store' })).text();
const pageIds = [...new Set([...html.matchAll(/showPage\('([a-zA-Z0-9_-]+)'/g)].map((m) => m[1]))];

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,HEAD,OPTIONS',
};
const FAKE_SESSION = {
  access_token: 'robot-token', refresh_token: 'robot-refresh',
  user: { id: '00000000-0000-0000-0000-00000000robot', email: 'robot@example.invalid' },
};

const browser = await chromium.launch();
const cloudWrites = [];
const realRequests = [];

async function newPage({ signedIn }) {
  const context = await browser.newContext();
  // The one rule that keeps this safe: only the page itself loads for real.
  // Anything to the cloud gets a pretend answer; anything else is blocked.
  await context.route('**/*', async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.host === pageHost) return route.continue();
    if (u.hostname.endsWith('supabase.co')) {
      const m = req.method();
      if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (u.pathname.startsWith('/auth/v1/token')) {
        return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(FAKE_SESSION) });
      }
      if (u.pathname.startsWith('/rest/v1/aaroh_store') && m === 'GET') {
        return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '[]' });
      }
      if (m === 'POST' || m === 'PATCH' || m === 'PUT' || m === 'DELETE') {
        if (u.pathname.startsWith('/rest/v1/')) cloudWrites.push(m + ' ' + u.pathname);
        return route.fulfill({ status: 201, headers: CORS, body: '' });
      }
      return route.fulfill({ status: 200, headers: CORS, body: '' });
    }
    realRequests.push(u.host);
    return route.abort();
  });
  if (signedIn) {
    await context.addInitScript((s) => {
      // A preview copy keeps its sign-in in the tab (sessionStorage); the live
      // site keeps it in the browser (localStorage). Seed both.
      try { if (!localStorage.getItem('aaroh_session')) localStorage.setItem('aaroh_session', s); } catch (e) {}
      try { if (!sessionStorage.getItem('aaroh_session')) sessionStorage.setItem('aaroh_session', s); } catch (e) {}
    }, JSON.stringify(FAKE_SESSION));
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /^initApp:/.test(msg.text())) errors.push(msg.text());
  });
  return { context, page, errors };
}

try {
  // 1. Signed out: the sign-in screen appears and nothing breaks.
  {
    const { context, page, errors } = await newPage({ signedIn: false });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    const gate = await page.evaluate(() => !!document.querySelector('#authScreen.show'));
    if (!gate) fail('Signed out: the sign-in screen did not appear.');
    errors.forEach((e) => fail('Signed out: JavaScript error: ' + e));
    console.log('  ' + (gate && !errors.length ? '✓' : '✗') + ' Sign-in screen opens');
    await context.close();
  }

  // 2. Signed in (to the pretend cloud): open every page in the sidebar.
  {
    const { context, page, errors } = await newPage({ signedIn: true });
    await page.goto(url, { waitUntil: 'load' });
    try {
      await page.waitForFunction(() => window._appStarted === true, null, { timeout: 20000 });
    } catch (e) { fail('Signed in: the app did not start within 20 seconds.'); }
    await page.waitForTimeout(3000);
    const startErrors = errors.length;
    errors.splice(0).forEach((e) => fail('Start-up: JavaScript error: ' + e));
    console.log('  ' + (startErrors ? '✗' : '✓') + ' App starts after sign-in');

    for (const id of pageIds) {
      const thrown = await page.evaluate((pid) => {
        try { showPage(pid, null); return ''; } catch (e) { return String(e && e.message || e); }
      }, id);
      await page.waitForTimeout(250);
      const errs = (thrown ? [thrown] : []).concat(errors.splice(0));
      errs.forEach((e) => fail('Page "' + id + '": JavaScript error: ' + e));
      console.log('  ' + (errs.length ? '✗' : '✓') + ' Page opens: ' + id);
    }

    const t = await page.title();
    const bar = await page.evaluate(() => !!document.getElementById('aarohPreviewBar'));
    const tabOnly = await page.evaluate(() => window.localStorage === window.sessionStorage);
    if (expectLive) {
      if (bar || /^PREVIEW/.test(t)) fail('The live site is showing the preview banner, so it would not save to the cloud.');
      if (tabOnly) fail('The live site is keeping data in the tab only, so it would forget it on close.');
      console.log('  ' + (bar ? '✗' : '✓') + ' Live site saves normally (no preview banner)');
    } else {
      if (!bar) fail('This copy is not the live site but shows no preview banner.');
      if (!tabOnly) fail('This preview copy is using long-term browser storage instead of the tab only.');
      if (cloudWrites.length) fail('This preview copy tried to write to the cloud ' + cloudWrites.length + ' time(s): ' + cloudWrites.slice(0, 3).join(', '));
      console.log('  ' + (bar && tabOnly && !cloudWrites.length ? '✓' : '✗') + ' Preview copy shows its banner, keeps to its tab and writes nothing to the cloud');
    }
    console.log('  Tab title: ' + t);
    await context.close();
  }
} finally {
  await browser.close();
  if (server) server.close();
}

if (realRequests.length) console.log('  (Blocked outside requests to: ' + [...new Set(realRequests)].join(', ') + ')');
if (problems.length) {
  console.log('\nFAILED: ' + problems.length + ' problem(s)');
  problems.forEach((p) => console.log('  ✗ ' + p));
  process.exit(1);
}
console.log('\nPASSED: the page loads, signs in and opens all ' + pageIds.length + ' pages without errors.');
