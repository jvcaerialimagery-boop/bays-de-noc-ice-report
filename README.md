# Bays De Noc Ice Report

A free, anonymous, community-run ice report web app for Little Bay De Noc and Big Bay De Noc.
It runs in any phone browser from a link, and people can add it to their home screen.

## What's in this folder

| File | What it is |
|---|---|
| index.html | The app page (disclaimer gate, two bay tabs, map, report form, guide) |
| app.js | App logic |
| config.js | **The only file you edit**: database keys and access point locations |
| setup.sql | One-time database setup, pasted into Supabase |
| manifest.webmanifest, icon*.png, icon.svg | Home-screen icon and app name |

## Step 1: Free database (about 5 minutes)

Reports have to be stored somewhere everyone can see them. Supabase's free plan is plenty.

1. Go to https://supabase.com and sign up (free, no card).
2. Click **New project**. Name it `bays-de-noc-ice`, pick any database password, and choose the region **East US**.
3. When it's ready, open **SQL Editor > New query**, paste everything from `setup.sql`, and press **Run**. It should say "Success".
4. Open **Project Settings > API** (or **Data API**). Copy the **Project URL** and the **anon public** key.
5. Paste them into `config.js`:
   ```js
   SUPABASE_URL: "https://xxxxx.supabase.co",
   SUPABASE_ANON_KEY: "eyJhbGciOi...",
   ```
   The anon key is designed to be public. The rules in setup.sql only let people read reports, add reports and photos, and confirm or flag. Nobody can edit or delete anyone's report.

Note: a free Supabase project pauses after 7 days with no visits. During ice season it will be visited daily; if it pauses, click "Restore" in the dashboard.

## Step 2: Put it online (free)

The live site is hosted on GitHub Pages: https://jvcaerialimagery-boop.github.io/bays-de-noc-ice-report/ (updates are pushed to the `main` branch).


Any static host works. Two easy options:

- **Netlify Drop:** go to https://app.netlify.com/drop and drag this whole folder onto the page. You get a link right away. Sign in to keep it and rename it (for example `baysdenoc-ice.netlify.app`).
- **GitHub Pages:** put these files in a public GitHub repository, then Settings > Pages > Deploy from branch `main`, folder `/ (root)`. Link looks like `https://<your-username>.github.io/<repo>/`.

Share the link. Each tab has its own link too: add `#little` or `#big` to the end.

## Installing on a phone

**Android (link opened from Messenger, Facebook or a text):**
1. Tap the ⋯ (three dots) at the top right of the screen.
2. Tap **Open in browser**.
3. In the browser, tap the blue **Install** button at the top of the app, then **Install**.

**Android (already in Chrome):** tap **Install** at the top of the app, or ⋮ > **Add to home screen** > **Install**.
**Samsung Internet:** ≡ (bottom right) > **Add page to** > **Home screen**.
**iPhone (Safari):** Share button > **Add to Home Screen** > **Add**.

## New season reset (July 1)

Run `season-reset.sql` once in the Supabase SQL Editor. Every July 1 it deletes all reports so each ice season starts clean.
The app also hides anything from before the most recent July 1, so old reports never show even if the database was paused that day.
Photos stay in Storage after the reset; to free that space, open Storage > photos and delete the old folders (they're named by date).

## Moderation

- Reports flagged as wrong by 3 people disappear automatically.
- To delete a report yourself: Supabase > Table Editor > reports > select the row > Delete.
- To adjust access point pins, edit the `lat` / `lng` numbers in `config.js` (they're approximate to start).

## How it works

- Disclaimer: the box must be checked every time the app is opened.
- Date and time are stamped by the database at the moment a report is submitted (people can't change it). Times show in Eastern time.
- Freshness: pins fade after 12 and 24 hours; reports drop off after 48 hours (a button shows up to 7 days).
- Danger: "Open water" or "Someone went through" reports pulse red on the map and sit in a red banner at the top.
- My spots: saved on each person's phone. If danger is reported within a mile of a saved spot in the last 48 hours, the spot turns red when the app is opened. (A web app can't send push alerts while closed.)
- Weather: current temperature, wind, gusts, high/low, sunrise and sunset from Open-Meteo (free, no key).
- Preview mode: with config.js blank, the app runs with sample pins and saves reports only on that one device.

## Version history

- **v3.4** (Dec 22, 2026): Added Red Gate and Yellow Gate ice access on Little Bay (placed from a lake map; may need a small nudge).
- **v3.3** (Dec 21, 2026): Thickness guide now matches Minnesota DNR guidelines for new, clear ice, credited correctly.
- **v3.2** (Dec 21, 2026): New purple pin color for 12" or more.
- **v3.1** (Dec 21, 2026): New link-preview picture made from the photo.
- **v3.0** (Dec 21, 2026): Opening screen uses the clean original photo.
- **v2.9** (Dec 21, 2026): New photo scene on the opening screen.
- **v2.8** (Dec 20, 2026): Disclaimer combined into a single checkbox, same wording.
- **v2.7** (Dec 20, 2026): "Posted on the ice" vs "Posted remotely" from GPS; danger and 2" or less reports need a photo, and the camera opens automatically; Disputed tag when a report clashes with nearby ones; reports with 2 flags fade until confirmed; 5 reports per hour per phone. Needs `update-v2.7.sql` run once in Supabase.
- **v2.6** (Dec 20, 2026): Share button on every report with a link straight to it; anonymous reporter track record (New / Regular / Trusted / Often flagged); one vote per phone, no voting on your own report; Disputed tag. (Database part now included in `update-v2.7.sql`.)
- **v2.5** (Dec 20, 2026): Stats row now shows reports today, last 48 hours and last 7 days.
- **v2.4** (Dec 20, 2026): Saunders Point pin moved to the tip of the point.
- **v2.3** (Dec 19, 2026): Added Saunders Point and Lake Shore Dr at Marble Ave (Gladstone) access points, placed from local pins.
- **v2.2** (Dec 19, 2026): Fixed "find my location" (it was held back by the bay-locked map); switches to the right bay tab automatically, and explains when location is blocked or you are away from the bay.
- **v2.1** (Dec 19, 2026): "?" button with a how-to guide; guide opens automatically on a first visit.
- **v2.0** (Dec 19, 2026): Share button in the header (phone share sheet, or copies the link).
- **v1.9** (Dec 19, 2026): Moved hosting to GitHub Pages; share preview points to the new address.
- **v1.8** (Dec 19, 2026): Launch pins moved to Michigan DNR / Outdoor Michigan boat launch coordinates; Little Bay now Rapid River Mouth, Kipling, Hunters Point, Gladstone Marina, Escanaba River Mouth, Ludington Park, Stonington; Big Bay now Little Fishdam River, Big River, Nahma, Garden Bay, Fayette State Park.
- **v1.7** (Dec 19, 2026): Install steps updated to the tested Messenger > Open in browser > Install route; install guide added to README.
- **v1.6** (Dec 19, 2026): Install button detects Messenger / Facebook viewers and explains "Open in browser" first.
- **v1.5** (Dec 19, 2026): Install button with steps for Chrome, Samsung Internet, Firefox and iPhone; version number shown in the app.
- **v1.4**: Automatic July 1 season reset; app hides reports from before the latest July 1.
- **v1.3**: Link preview image for texts and Facebook; layout moved clear of the Netlify badge.
- **v1.2**: Redesigned opening screen and clearer disclaimer wording.
- **v1.1**: Maps locked to each bay, labeled access points, quick-stats row, new header and tabs, keyless map tiles.
- **v1.0**: First release.
