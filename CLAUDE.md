# Aaroh OS: rules for every Claude session

Aaroh is Pratiksha Adhikari's personal working system. She uses it every day,
and its data is real (colleges, hospitals, follow-ups, priorities, stories).
She is not a developer: explain things in plain, warm English, one step at a
time, and wait for her answer before giving the next step.

## How Aaroh is built

- **One file:** everything is in `index.html` (HTML, CSS and JavaScript, about
  700 KB). There is no build step.
- **Live address:** https://pratikshahomecare-hc.github.io/aaroh-os/
  It is served by GitHub Pages from the `main` branch of
  `pratikshahomecare-hc/aaroh-os`. A change on `main` is live in 1 to 2 minutes.
- **Data:** Supabase project `xsfljuakylxctytiozup`, table `public.aaroh_store`
  with one row per data key (`user_id`, `data_key`, `data_value` as text,
  `updated_at`). Row-level security keeps each account's rows private.
  Important keys: `aaroh_edu` (Education Ecosystem, the college list),
  `aaroh_hc` (hospitals), `aaroh_tours`, `aaroh_meetings`, `aaroh_trainings`
  (facility tours, meetings and trainings, in the cloud since v13), `aaroh_followups`, `aaroh_priorities`,
  `aaroh_wis_story`, `aaroh_wis_book`, `aaroh_mail_brief`, `aaroh_news`.
- **Release number:** the tab title says `safe-sync vN · label`. Raise N by one
  in every change, so anyone can tell which version a tab is running.
- **Never print the value of `aaroh_session`** (it holds a sign-in token).

## How the data syncs, and what has gone wrong before

Each device keeps its own copy of the data in the browser and syncs with the
cloud. Old copies on a device have overwritten real data several times
(September, October and December 2026). The code now has these protections,
and the automatic checks fail if any of them disappears:

1. Nothing is written to the cloud until the cloud has been read once.
2. The cloud is read page by page (the table has more than 1,000 rows).
3. When the device and the cloud disagree, the device copy wins only if it has
   more entries AND is not shorter overall. This rule is why removed items can
   come back.
4. **Deliberate cloud edits:** after changing a list in the database, also write
   `aaroh_cloud_edit` = `{"stamp":"<new unique stamp>","keys":["<key>"]}`.
   Every device then takes the cloud copy of those keys once. Without this, a
   device with the older, longer list pushes it back (the 42 vs 52 college
   list, 2 December 2026).
5. **Preview copies are read-only.** Only the live address may write to the
   cloud (`AAROH_LIVE` near the top of the first script). Any other copy, such
   as a preview link, a file opened from the Desktop or a test robot, can sign
   in and show real data but never saves to the cloud, keeps its data in the
   browser tab only, and shows a yellow "Preview copy" bar. If the live address
   ever changes, update `AAROH_LIVE` in the same change.

## How to make a change (since 11 December 2026)

On 2 December 2026 Pratiksha chose direct pushes to `main`. On 11 December 2026
she asked for this safety net, so changes now go through a preview first.
If she asks for a direct push for a particular change, follow her latest word.

1. **Only change what she asked for.** Don't push or merge anything she didn't
   ask for.
2. **Work on a branch** from the latest `main`, never from a copy found on disk
   or in a download. Don't trust file names or dates: an older file once nearly
   broke the Inbox. Compare your `index.html` with `main` and be able to say
   exactly what changed.
3. **Raise the release number** in the `<title>`.
4. **Run the checks yourself** before pushing (Node 22, from the `tests` folder):
   - `node static-checks.mjs ../index.html <copy of main's index.html>`
   - `node logic-tests.mjs ../index.html`
   - `npm install && npx playwright install chromium && node browser-smoke.mjs ../index.html`
     (if the browser can't be installed where you are, GitHub runs it).
5. **Open a pull request.** GitHub runs the same checks ("Aaroh checks") and
   posts a **preview link** on the pull request. Send her that link and tell her
   what to look at. The preview opens through a free service (raw.githack.com)
   that may show a one-time "confirm" page first.
6. **Merge only after she says yes** to that change. Then the "Live site check"
   workflow waits until the live site shows the new release number and opens
   every page. Tell her the result; she does not need to send screenshots.
7. If something breaks after going live, undo it by reverting that one commit,
   through a pull request like any other change.

If a check fails, fix the cause. Never switch a check off or loosen it just to
get a green result. If a check needs to change because the page changed on
purpose, say so in the pull request.

## Before and after any change: count the records

Run `checks/record-counts.sql` (read-only) on the Supabase project:

- before the change,
- after the change is live,
- and again about 5 and 20 minutes later.

The item counts must stay the same unless the change was meant to change them.
If a list jumps back to an old number, an old copy on one of her devices is
overwriting the cloud. Stop and tell her; don't keep re-applying the fix.

## Pratiksha's standing rules for Aaroh

From her 2 December 2026 handover and the work since:

- Nothing is ever sent on her behalf. Each automation job writes one short
  report to one data key.
- **Before changing or restoring any data in Supabase**, take a backup first:
  `select public.aaroh_snapshot();`. Her Mac also keeps nightly backups in
  `~/.aaroh/backups`.
- Before a restore, she closes Aaroh on every device (Chrome on her Mac and on
  her phone), so an open tab can't push an old copy back.
- Never replace something larger with something smaller without her saying so.
- Check the live site and the data yourself instead of asking her for
  screenshots, wherever you can.
- Guide her one step at a time and wait for her reply before the next step.

## Files in this repository

- `index.html`: the whole app (this is what goes live).
- `CLAUDE.md`: this file.
- `checks/record-counts.sql`: the read-only record count query.
- `tests/`: the automatic checks (`static-checks.mjs`, `logic-tests.mjs`,
  `browser-smoke.mjs`, `wait-for-live.mjs`). They are not part of the app.
- `.github/workflows/checks.yml`: runs the checks on every pull request and
  posts the preview link.
- `.github/workflows/after-deploy.yml`: checks the live site after each change
  and every morning at 07:00 Kathmandu time.
