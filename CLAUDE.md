# Arizona Trail Planner: working notes for Claude

A static site (plain HTML, CSS and JavaScript, no build step) for one hiker, Cameron. Visitors
get a view-only site; Cameron logs in on the same site to edit and publish. `README.md`
explains every page and feature; read its "Backend (Supabase)" section first.

## How it is deployed
- This repository is the master copy of the code. GitHub Pages serves the `main` branch at
  https://bumolderman.github.io/AZTWebsite/, so **a push to `main` goes live in a minute or two.**
- Content (itinerary, map, feed, donate text, messages) lives in a Supabase project, not in the
  repository. Cameron publishes it from the site. `data/*-data.js` are only the fallback for
  when the server can't be reached.

## Rules
- **Ask before pushing.** Show what changed first; a push is a release.
- **Pull before starting work**, and push (once approved) before ending, so two computers
  don't drift apart.
- **Local testing hits the live database.** `data/site-config.js` holds the real project URL
  and publishable key, so anything published, posted or sent from a local copy is real. To
  experiment safely, blank `backend.url` and `backend.key` locally and add `"testMode": true`.
  Never commit that version.
- **Never commit** the `backend/` folder (the setup SQL has the owner's login email in it once
  edited), a Supabase secret / service_role key, or anyone's personal email. `.gitignore`
  covers `backend/`, `tools/`, `Passages/` and `*.kmz`; they exist only on the owner's
  computer.
- **Commit identity:** name `BumOlderman`, email `BumOlderman@users.noreply.github.com`
  (set per repository with `git config user.name` / `user.email`). The history is public.
- **Don't overwrite `data/*-data.js` casually.** Refresh them only from "Download a backup
  copy" in Cameron's zone.
- **Database changes:** edit `backend/supabase-setup.sql` (written to be re-run safely); the
  owner runs it in the Supabase SQL Editor before the code that needs it is pushed. If that
  file is not on this computer, ask the owner for it.

## Code map
- `js/backend.js`: every call to the server (login, publish, messages, feed, photo upload)
  and `AZT.boot`, which loads each page's scripts once the published data is in.
- `js/auth.js`: login box, the orange editing bar, Publish, and the two-device draft check.
- `data/site-config.js`: owner name and the backend URL and key. Empty URL and key = backend
  off, and the site falls back to its original no-server behaviour, which must keep working.
- Each page keeps a draft in the browser's localStorage and registers `AZT.page`
  (`label`, `file`, `draftKeys`, `published`, `current()`); Publish saves `current()`.
- Pages list their scripts in `AZT.boot([...])` at the end of `<body>`, in load order. Add new
  scripts there, not as `<script src>` tags. Scripts may start after the page's `load` event.

## Checking a change
- `node --check` each edited `.js` file.
- Open the pages in a headless browser and look for console errors, with the backend off and
  on. Logging in as Cameron can't be automated: list for the owner what to try by hand.
- File names are case-sensitive on GitHub Pages.

## Preferences of the owner
- Proceed on the recommended option and explain it afterwards, rather than stopping to ask,
  except for pushes and anything destructive.
- Explain in plain language; the owner is not a web developer.
