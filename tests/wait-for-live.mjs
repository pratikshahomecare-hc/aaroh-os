// After a change is merged, wait until the live site serves it.
//   node wait-for-live.mjs ../index.html https://pratikshahomecare-hc.github.io/aaroh-os/
import { readPage, title } from './lib.mjs';

const [file = '../index.html', live = 'https://pratikshahomecare-hc.github.io/aaroh-os/'] = process.argv.slice(2);
const want = title(readPage(file));
const deadline = Date.now() + 15 * 60 * 1000;
let seen = '';
while (Date.now() < deadline) {
  try {
    const r = await fetch(live + '?check=' + Date.now(), { cache: 'no-store' });
    seen = title(await r.text());
    if (r.ok && seen === want) {
      console.log('Live site is serving the new version: ' + want);
      process.exit(0);
    }
  } catch (e) { seen = 'error: ' + e.message; }
  console.log('Waiting for the live site... it shows "' + seen + '"');
  await new Promise((r) => setTimeout(r, 20000));
}
console.log('FAILED: after 15 minutes the live site still shows "' + seen + '", not "' + want + '".');
console.log('The GitHub Pages deploy may have failed: check the "pages build and deployment" run in the Actions tab.');
process.exit(1);
