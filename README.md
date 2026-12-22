# Arizona Trail Planner

A static website (no build step) for planning an Arizona Trail hike.

Open `index.html` in a browser. It works straight from disk, and any static host works too.

## Backend (Supabase)
The site can run on a hosted backend: a free [Supabase](https://supabase.com) project that holds the published pages, the login, visitors' messages and feed posts, and feed photos. It is off until `data/site-config.js` has the project's URL and key; until then everything below under "View-only site + Cameron's zone" applies unchanged.

**What changes once it is on**
- **Login** is Cameron's email and password, checked by the server. The editing tools are still only hidden in the page, but every save is checked by the server, so they do nothing without the password.
- **Publish now** (orange bar) saves the page to the server in one press, and visitors see it straight away. No downloading or uploading files. Edits are still a draft in the browser first, so they can be made with no signal and published later.
- **Messages and volunteer offers** go straight to the inbox; the email step and "Add a message from an email" are gone. The server keeps them until deleted, so they survive a cleared browser and show on every device Cameron logs in on. Read marks are per browser.
- **Feed:** visitors' posts, all comments and all reactions are shared with everyone at once. Cameron can delete any post or comment with its ✕. Cameron's own posts stay a draft until the feed is published. Photos upload when posted, or with the next publish if there was no signal.
- **Two devices:** if the phone published since the computer's draft was made, an untouched draft is replaced by the newer version; a changed one gets a bar asking which to keep. This is checked per page, when that page is opened.
- **Offline or server down:** visitors get the copy cached in their browser, or failing that the `data/*-data.js` files. In Cameron's zone, **Download a backup copy** saves the current page as that file; replace the one in `data/` now and then to keep the fallback recent.
- Test mode and the password hash in `site-config.js` are not used.

**What to upload to the host**
- Upload: the five `.html` files and the `css`, `data`, `fonts`, `images` and `js` folders (and `.nojekyll`, which stops GitHub Pages from processing the files).
- Leave out: `backend/` (the setup file has the login email in it once edited), `tools/`, `Passages/`, `README.md` and `Arizona-National-Scenic-Trail.kmz` (8 MB, only needed to rebuild the trail data).

**Setting it up (once)**
1. Create a project at supabase.com (free plan). Pick any name and database password; the database password is not used by the site.
2. **Authentication → Users → Add user → Create new user:** Cameron's email and a password, with **Auto Confirm User** ticked. This is the site's login.
3. **Authentication → Sign In / Providers:** turn **Allow new users to sign up** off. (Other accounts could not edit anything anyway; this keeps the user list clean.)
4. Open `backend/supabase-setup.sql`, put Cameron's email in the line marked `<<< CHANGE THIS`, then paste the whole file into **SQL Editor → New query** and press **Run**. It should end with "Success".
5. **Project Settings → API Keys** (and **Data API** for the URL): copy the **Project URL** (`https://xxxx.supabase.co`) and the **publishable** key into `"backend"` in `data/site-config.js`. Never use the secret key.
6. Upload the site. Log in with the 🔒 button, open each of Itinerary, Map, Feed and Donate, and press **Publish now** once on each, so the server has every page. (A page with nothing to publish shows the button greyed out: make any small edit, or leave it; it is then served from its `data/` file.)

**Spam protection** (all checked by the server, in `backend/supabase-setup.sql`; Cameron is never limited)
- **Rate limits per visitor**, told apart by internet address (stored only as a scrambled code and forgotten after a day):
  - feed posts and comments together: 6 per 10 minutes, 40 a day
  - reactions: 40 per 10 minutes, 300 a day
  - messages and volunteer offers: 3 per 10 minutes, 15 a day
  - Each also has a ceiling for everyone together (120 posts and comments, 1,500 reactions, 60 messages an hour), in case someone fakes many addresses.
  - A visitor over a limit is told to wait a few minutes.
- **No links** in visitors' feed posts, comments or names (http://, www., or a bare name.com). Messages to Cameron may contain links.
- **Comments and reactions must belong to a real post**, and reactions must be one of the eight on the page.
- **Bot trap:** the post, comment, message and volunteer forms have a hidden field that people never see. Robots that fill it in are told their post was sent; nothing is sent. (It only catches robots that use the forms, not ones that call the server directly; the rate limits cover those.)
- **Feed → Visitors' posts** (Cameron's zone, backend on):
  - **Pause / Turn back on:** while paused, visitors can't post or comment and see a note instead; reactions and private messages still work. It takes effect for everyone at once and stays until turned back on.
  - **Delete…:** removes every visitor post and comment from the last hour, 24 hours, 7 days, or all of them, for everyone, after a confirmation with the count. Cameron's own posts and comments are kept.

**Visitor counter** (backend on only; set up by `backend/visitor-counter.sql`)
- **On the Itinerary page:** one line under the trip's totals, "1,234 visitors so far". It appears once the first visitor has been counted.
- **In Cameron's zone → Visitor statistics** (any page, only with Cameron's login; the server refuses anyone else):
  - visitors in all, and how many came back on another day
  - today, the last 7 days and the last 30 days: visitors, how many of them were new, and page visits
  - a bar for each of the last 30 days (point at one for its figures)
  - each page's visitors and page visits, for 30 days and in all
  - phone or computer, and the sites visitors came from
- **What is counted:** a "visitor" is one browser, told apart by a random code the browser makes up and keeps. No name and no internet address is stored. The same person on a phone and a computer counts as two; someone who clears their browser's data counts again. A "page visit" is a page opened in a browser tab; reloading does not add one.
- **Not counted:** Cameron while logged in, automated browsers, and browsers that block the site's storage.
- **Where they came from** is only the other site's name (e.g. `facebook.com`), noted on the first visit. Typed addresses, bookmarks, and links tapped in text messages or most apps leave nothing.
- **Days** are in Arizona time. Page visits are kept for 400 days; the visitor total is kept for good.
- **It can be inflated** by someone who sets out to: the server only caps new visitors at 1,000 an hour. Treat the number as a friendly estimate.
- **Setting it up:** paste `backend/visitor-counter.sql` into Supabase's **SQL Editor** and press **Run** (safe to run again). Until then the site works as before, with no counter, and the statistics box says the file needs running. Then paste the file's contents at the end of the newest `backend/supabase-setup.sql`, so one file still sets up everything.
- Code: `js/visits.js`, the counter's line in `renderTrail` (`js/planner.js`), the button in `js/auth.js`.

**Limits**
- Anyone can post to the feed and send messages without an account. The protections above slow spam down; they don't stop a patient person, and there is no approval step.
- Reactions are plain counters: a visitor can take back other people's reactions as well as add their own, within the rate limit.
- People sharing one internet address (a household, a café's Wi-Fi, some phone networks) share one set of limits.
- A free Supabase project may be paused after a period with no activity; visits to the site count as activity. If it is paused, visitors see the cached or `data/` copy until it is restored from the dashboard.
- The first load waits for the server, up to 6 seconds on a bad connection, before falling back.
- Code: `js/backend.js` (all server calls, and the bot trap `AZT.botTrap`), `js/auth.js` (login, publish, two-device check), `backend/supabase-setup.sql` (tables and rules, spam protection in its last section), the Visitors' posts box in `js/feed.js`.

The sections further down were written for the site without a backend. Where they say there is no server, that a visitor's post stays on their device, or that messages travel by email, that describes the site with the backend off.

## View-only site + Cameron's zone
Everyone sees a **read-only** site. Editing is behind the **🔒 Cameron's zone** button in the header.

| File | What it holds |
|---|---|
| `data/site-config.js` | Owner name and password hash (salted PBKDF2-SHA256, never the password itself) |
| `data/itinerary-data.js` | The published itinerary: what visitors see on the Itinerary page |
| `data/map-data.js` | The published day plan, pins, progress, volunteer requests and contact email: what visitors see on the Map page |
| `data/feed-data.js` | The published feed posts: what visitors see on the Feed page |
| `data/donate-data.js` | The published heading and text of the Donate page |
| `images/venmo-qr.png` | The Venmo QR code shown on the Donate page |
| `data/resupply-data.js` | The starting list of resupply stops. Moves, edits, removals and added stops made in Cameron's zone are saved in `map-data.js` |

> **Test mode is off.** To try the site without a password on your own computer (backend off only), add `"testMode": true` to `data/site-config.js`: the header then has a **Visitor / Admin** switch that anyone can use, and Visitor view previews this browser's drafts. Remove the line again before uploading.

**First time:** click Cameron's zone and create a password. A new `site-config.js` downloads: put it in `data/`, replacing the old one.

**Editing:** log in, then make changes. They save in your browser as a draft, so visitors don't see them yet. The orange bar shows whether there are unpublished changes.

**Publishing:** Cameron's zone → **Publish** downloads that page's data file (`itinerary-data.js`, `map-data.js`, `feed-data.js` or `donate-data.js`). Move it into `data/`, replacing the old one, then upload the site. Each page is published separately.

**Other options in the zone:** Discard unpublished changes, Change password (downloads a new `site-config.js`), Log out.

**Limits:**
- This is a lock, not real security. The site has no server, so someone determined could bypass it in their own browser. They still can't change what other visitors see, because that comes from the files you upload.
- In Firefox, when the site is opened from files on your computer, each page keeps its own login, so you log in once on each page. On a hosted site, one login covers both pages.
- Visitors only see your progress when you publish `map-data.js`. Live updates while you hike would need a server (the "real login" option).

## Pages

| Page | File | What it does |
|---|---|---|
| Itinerary | `index.html`, `js/planner.js` | Day-by-day table plus a month calendar view |
| Map | `map.html`, `js/map.js` | Leaflet map of all 43 passages with pan/zoom, basemaps and a passage list |
| ↳ Day plan | `js/trip-plan.js`, `js/route.js` | Calculator that charts day-by-day camps on the trail. Camps can be dragged. |
| ↳ Resupply | `js/resupply.js` | Resupply stops on the map, with the day the plan reaches each one |
| ↳ Pins | `js/pins.js` | Your own markers with icons and descriptions, plus GPX export |
| ↳ Volunteers | `js/volunteer.js` | "Volunteers wanted" on a pin or resupply stop, and the visitor's offer form |
| Feed | `feed.html`, `js/feed.js` | Posts, photos, automatic check-in posts and visitors' messages, including sealed ones |

The Itinerary and Feed pages also read the map's data (`js/map-store.js` in read-only mode): the itinerary for volunteer requests, the feed for check-ins and the contact email. They never save it.

### Map: day plan
- Enter **avg miles/day + zero days** (it works out total days), or **total days + zero days** (it works out daily miles). Pick NOBO/SOBO and a start date, then press **Chart days on map**. The start date defaults to the Itinerary page's start date.
- Days are spread evenly over the route: the **798.7-mile main line**, or 783.2 miles with the Flagstaff urban route.
- **Through Flagstaff** picks the route. *Elden Mtn (main)* follows Passage 32 around the east side of town. *Urban route* follows Passage 33 through town instead: it leaves the main line partway through Passage 31 and rejoins it 3 miles into Passage 34, replacing 31 miles of main line with 15.4. The route not chosen is drawn dashed and grey.
  - Switching reloads the map. A plan you never adjusted by hand is charted again over the new length. A hand-adjusted plan keeps its camps where they are on the ground; camps on the replaced stretch move onto the new route.
  - Trail miles north of Flagstaff are about 15.5 lower on the urban route, because they count along the route in use.
  - **Send to itinerary →** then writes Passage 33 and the shorter mileage into the itinerary.
- **Adjusting:** drag a numbered camp along the trail. It snaps to the trail and stays between its neighbouring camps. Click a camp to add or remove zero days, split the day, remove the camp, or write notes.
- Positions use **official passage mileage**. Each passage's line is stretched to its published length, so "mile 100" falls where the guidebook puts it. Elevation gain and loss are approximate.
- Saved in localStorage (`azt-map-v1`), separately from the itinerary.

- **Send to itinerary →** fills the Itinerary table with one row per day: Passage, Start, End / Camp and Miles. A camp near a named pin uses the pin's name, e.g. "Mile 44.4 · Parker Canyon Lake". It also sets the itinerary's start date, and adds any missing columns plus a running-total column.
  - **What it keeps:** your other columns, your notes and all formatting. Empty rows past the end of the plan are removed. Rows there with your own content are kept, with the four filled-in columns cleared.
  - **Undo:** press Ctrl+Z on the Itinerary page.
  - **How it works:** the button opens `index.html#map-import=…` with the days in the link, and the Itinerary page merges them into its own data. The pages don't share browser storage for this. Firefox gives each file opened from disk its own separate storage, so `map.html` can't write into `index.html`'s storage there.
- **Zero days (Cameron's zone):**
  - **Remove all zero days** (under the plan summary) takes every zero day out of the list after a confirmation. The **✕** on a zero day's row removes just that one. Neither touches the start date or the calculator's numbers (so the Zero days field keeps its value, and **Chart days on map** would put that many back). The hiking days and camps stay where they are; with fewer days in the list, the days after a removed zero day are numbered and dated earlier.
  - **Drag a zero day** in the day list to another place in the plan: drop it on the upper or lower half of any row. The camps don't move; the dates after it shift. A zero day can't go after the finish. Dragging needs a mouse; on a phone use **+ Zero day** / **− Zero day** in a camp's popup.

### Map: progress
The **Progress** tab shows a pulsing "you are here" marker. The trail behind you is drawn green.
- **Setting your position:** check in with GPS, enter a trail mile, or pick your spot on the map. Map picks and typed miles snap to the trail. GPS fixes keep your real position and are measured against the nearest trail point; if you're off the trail it shows how far, plus the GPS accuracy.
- **Live tracking** follows your GPS while the page is open. It saves a breadcrumb check-in after every mile you move along the trail, or every hour.
- **Compared with the day plan:** it shows today's day number, whether you're ahead of plan, behind, or on track for tonight's camp, and a finish date projected from your pace so far.
- **GPS on a phone needs HTTPS.** Browsers only share location with secure pages, so put the site on an HTTPS host such as GitHub Pages or Netlify. GPS itself works without cell signal, but the map's background tiles need a data connection.

### Map: saved layouts
In Cameron's zone the map has a **Saved** tab for keeping a named copy of the whole map and opening it again later.
- **Save:** type a name and press **Save**. The copy holds the day plan, camps, zero days, pins, resupply edits, check-ins, the settings, the map's centre and zoom, and where every resupply marker sits at that moment, so a later change to `data/resupply-data.js` cannot move them.
- **Open:** puts that layout on the map, replacing the draft. The map as it was is first kept in the list as "Before opening…" (the newest three of those are kept), so opening a layout never loses work. Visitors still see the published map until you publish.
- **File:** downloads the layout as a `.json` file. Layouts are otherwise kept in one browser only; the file is the copy that survives clearing the browser's data or changing computers. **Open from a file…** adds it back to the list.
- **✎ / ✕:** rename or delete a saved layout. Neither changes the map.
- **What nothing touches them:** saved layouts have their own storage, apart from the map draft, so publishing, discarding a draft, opening another layout or updating the site's files leaves them as saved.
- **What a layout does not hold:** the trail line itself (`data/azt-trail.js`) and the other pages (itinerary, feed, donate, inbox).
- Code: `js/map-saves.js`.

### Map: resupply
The **Resupply** tab and the square markers on the map show the stops in `data/resupply-data.js`. They came from the "AZT Northbound Resupply Stops" spreadsheet (Erin Exploring's Arizona Trail Resupply Guide).
- **Where the markers sit:** each marker is on the actual place the stop refers to (the store, lodge, marina or post office), looked up in OpenStreetMap in December 2026 and named in the stop's popup ("Marker is on: …"). Three could not be pinned to a building and are marked approximate: Colossal Cave (the cave building), Kearny (Alden Road, where the grocery and post office are) and Tusayan (town centre). The coordinates and the `at` text are in `data/resupply-data.js`.
- **Each stop shows:** buy or mail, how far off the trail it is, mailing addresses and notes, the distance to the next resupply, and the day and date the day plan reaches it. The tab also gives the longest carry. Direction (NOBO/SOBO) is taken from the day plan.
- **Miles:** the guide's mile markers come from a 794.6-mile trail; this site's trail is 798.7 miles of official passage mileage, and the two drift up to about 6 miles apart. Each stop therefore has two numbers: `guideMile` (the spreadsheet's) and `mile` (where it sits on this site's trail, set at the trailhead, passage boundary or nearest trail point). Change `mile` to move a marker.
- **Seasonal stops:** a stop with an `open` season (the North Rim store) is marked closed when the plan gets there out of season.
- **Day plan:** days that reach a stop show it in the day list and in the camp popup.
- **Itinerary:** **Send to itinerary →** fills the **Resupply** column for those days. Cells the map filled in start with a stop icon (🛒 📦 ⚠️) and are refreshed on the next send; a cell with your own text is left alone.
- **Two places per stop:** the square marker is the town or store; the small dot on the trail, joined to it by a dashed line, is where you leave the trail. The day plan and itinerary use the dot.
- **Moving stops (Cameron's zone):** drag the marker anywhere; drag the dot along the trail. **Reset position** in the stop's popup puts both back. Moves are saved with the map draft and published in `map-data.js`. The starting marker positions are approximate, so check them.
- **Routes:** a stop can differ by route in the data file (`routes`). On the urban route, the main-route Flagstaff exit is greyed out as not on your route.
- **Editing the list (Cameron's zone, Resupply tab):**
  - **Edit:** the ✎ on a row (or **Edit details** in a marker's popup) opens a form for the name, kind, "getting there" text and notes. **Restore original details** undoes edits to a stop from the starting list.
  - **Add:** **+ Add stop**, then click the map where the store or town is. The trail dot goes to the nearest point on the trail; drag either to adjust.
  - **Remove:** the ✕ on a row, or **Remove** in the popup. Removed starting stops can be brought back with **Restore** at the top of the tab; a stop you added is gone for good.
  - **Drag and drop:** drag a row up or down to reorder the list, or drop it on the map to move that stop's marker there. A reordered list shows **Back to trail order**. The order is for the list only: the day plan, "next resupply" distances and the itinerary always go by where each stop is on the trail. Dragging rows needs a mouse; on a phone, drag the markers on the map.
  - These changes are saved with the map draft and go out with the map's **Publish**. `data/resupply-data.js` stays as the starting list and is never rewritten.

### Map: tabs
The panel beside the map has a row of folder tabs: **Day plan, Progress, Resupply, Passages** and, in Cameron's zone, **Saved**. Each is its own block with an icon; the open one is white with an orange top edge. Styles: "Sidebar tabs" in `css/style.css`.

### Map: pins
Pins are not a tab. They have their own box on the map, in the top-right corner under the layers button. Its dark header, e.g. **📍 3 pins · 1 path**, is always there; click it to open or close the box. Open, it holds **+ Add pin**, **+ Draw path**, **Export GPX**, the lists of pins and paths, and the contact email. A long list scrolls inside the box. Whether it is open is remembered per browser; on a phone it starts closed, and closes by itself when you add a pin or pick one from the list, so the map is free. Code: "The Pins box" in `js/pins.js`, markup `#pinsBox` in `map.html`.

**+ Add pin**, then click the map. Pick an icon and add a title and description; each pin shows how far it is from the trail. Drag pins to move them. **Export GPX** saves your pins, day-plan camps and resupply stops as waypoints for GPS apps.

### Map: paths
A path is a line you draw by hand, for example a side trail from the AZT to a spring or into town. Paths live in the Pins box with the pins.
- **Drawing (Cameron's zone):** **+ Draw path** in the Pins box, then click the map point by point. A strip along the bottom of the map shows the number of points and the length so far, with **Finish**, **Undo point** and **Cancel**. Double-click or Enter also finishes, Backspace undoes a point, Esc cancels.
- **Connecting:** click a pin while drawing and that point is connected to the pin; click on the trail (within about 12 px of the line) and it is connected to the trail. Connected points are drawn filled. A point connected to a pin moves with the pin when the pin is dragged. Deleting the pin leaves the path where it is, unconnected.
- **After drawing:** click a path for its name, colour, length and what it connects, plus **Edit shape** and **Delete path**. In **Edit shape**, drag a point to move it (drop it on a pin or the trail to connect it), drag one of the small halfway points to add a point, and click a point to remove it.
- **Visitors** see published paths as dashed lines with a name and length. Paths are saved with the map draft, published in `map-data.js` (`paths`), kept in saved layouts, and exported by **Export GPX** as tracks.
- Lengths are measured along the line as drawn, so a path with few points reads shorter than the real trail on the ground.
- Code: `js/paths.js`.

### Map: measuring
The **📏** button on the map (left side, under the zoom buttons) measures along the trail and along drawn paths. Visitors can use it too; nothing is saved.
- Click a first point (**A**), then a second (**B**). A click has to be on a line: within about 22 px of the trail or of a path. The strip along the bottom of the map gives the result, and the measured stretch is drawn yellow. Click again to start a new measurement; **Clear** removes it, **Done** or Esc turns the tool off.
- **Both points on the trail:** official trail miles between them, with the climb and descent going from A to B.
- **Points on different lines:** the shortest way along the lines through the places where they are connected (a path point on the trail, or a pin shared by two paths, or a pin that sits on the trail), broken down per line, e.g. "3.59 mi · 2.00 mi on the trail + 1.59 mi on “Spring trail”".
- **Lines that are not connected:** it says so and gives the straight-line distance instead.
- Only the route in use is measured on the trail; the Flagstaff route not chosen (dashed grey) is not.
- Code: `js/measure.js`. Adding a pin, adding a resupply stop, picking a position, drawing a path and measuring all take over clicks on the map, so starting one stops the other (`AZT.mapMode` in `js/map.js`).

### Itinerary: Trail view
The Itinerary opens in the **Trail** view, a dark, sunset-themed page that reads from the start of the hike at the top to the finish at the bottom. Visitors only get this view. In Cameron's zone the toolbar also has **Table** and **Calendar**, and the choice is remembered per browser.
- **The opening:** the plan's title, its dates, and the totals (distance, days, daily average, total climb, high point), then the elevation profile of the whole route. Pointing at the profile shows the day, mile and elevation there; clicking goes to that day. Diamonds on the profile are resupply days. Open volunteer requests are listed here too.
- **The bar at the top:** stays in place while the page scrolls. It shows the current day, date and place, the miles walked and the elevation, and a small copy of the profile filled in as far as that day. Clicking the small profile also jumps to a day. **Today** appears when today is within the plan.
- **Each day's tile:** the day and date, a title, the passage, that day's own elevation profile, its distance, the elevation it ends at, the climb and descent, the running mile, then resupply, water, notes and any volunteer request with its **I can help** button. A day whose End / Camp is only a mile marker ("Mile 90.8") is titled with the passage it ends in.
- **Snaking and spacing:** tiles step left, middle, right, middle, joined by a dotted trail that turns solid gold once passed. The gap above a tile is as long as that day's walk (8 px per mile on a computer, 6 on a phone, between 40 and 280 px), with the miles written on the trail. Zero days sit close under the day before. The scale is `--px-mi` on `.trail` in `css/style.css`.
- **Scrolling with a mouse wheel:** turned slowly, each notch moves one tile. Spun quickly (about three notches in a third of a second), the page runs freely, coasts, and eases onto the tile nearest to where it would have stopped. The numbers that set this feel are at the top of the "wheel scrolling" block in `js/planner.js`. Touch, the scrollbar and the keyboard scroll normally.
- **The close:** the finish place and date, the totals in a sentence, and links back to the start and to the map.
- **Elevation** comes from the trail data. A day's place on the trail is worked out from the plan's running miles, using the direction and Flagstaff route set on the map. A plan with no Miles column shows no profiles or elevations, and a plain progress line in the bar.
- **The sky** behind the page slides from night blue at the start to sunset at the finish. The contour lines over it are decoration, drawn by `js/topo.js` from a made-up height field, not a map of the trail.
- **Type:** headings and figures are set in Instrument Serif, bundled in `fonts/` (SIL Open Font License, text in `fonts/InstrumentSerif-OFL.txt`). Upload the `fonts/` folder with the site. The view uses no emoji; emoji typed into the itinerary's Resupply and Water cells are left out here and still show in the Table.
- **It is read-only.** In Cameron's zone each tile has **Edit this day in the table**, which opens the Table view on that row. Adding days or columns switches to the Table too.
- **Which column shows where** is worked out from the column names (Passage, Start, End / Camp, Miles, Water, Resupply, Notes). Any other column shows at the bottom of the tile with its name.
- Code: `renderTrail`, `trailDraw`, `trailElev` and `trailSync` in `js/planner.js`; styles under "Itinerary: Trail view" in `css/style.css`.

**Look:** the whole site is dark blue and sunset. The Itinerary's Trail view, Feed, Donate and Messages share one design: a night-blue-to-sunset sky with contour lines (`--sky` at the top of `css/style.css`; `js/topo.js` draws the lines for any page area marked `data-sky`), dark square-cornered panels, Instrument Serif headings, small spaced capitals for labels, and orange buttons. The panel styles for Feed, Donate and Messages are the last block of `css/style.css`; it works by giving the colour variables dark values inside `.feed-area`. The Venmo code keeps its white card, since a QR code needs one. The map page has a deep-blue tab bar; the map, its side panel and the admin Table and Calendar views are still light.

### Itinerary basics
- **Dates come from position.** Each row's date is *start date + row index*. Changing the start date, using −1d/+1d, inserting, deleting or dragging days shifts dates. Cell text and formatting stay with the row.
- **Rows:** `+ Day`, the `⋯` menu on each row (insert above/below, duplicate, move, delete), or drag the `⋮⋮` handle.
- **Columns:** `+ Column`, or use the `▾` menu in a header (rename, insert, move, delete, type). Drag a header's right edge to resize it.
- **Column types:** Text, Number (summed in the footer), and Running total of a number column (calculated).
- **Formatting:** select cells (click, shift-click or drag), then use Bold, Italic, Fill, Text color or Clear. `Ctrl+B` and `Ctrl+I` also work.
- **Keys:** `Enter` moves down, `Tab` moves right, `Shift+Enter` adds a new line, `Ctrl+Z`/`Ctrl+Y` undo and redo, `Delete` clears a multi-cell selection.
- **Saving:** saves itself to the browser's localStorage. Use **Export/Import** (JSON) to back up or move a plan, and **CSV** for Excel or Sheets.

### Map: volunteers
Cameron can ask for help at any pin or resupply stop, and visitors can offer it.
- **Asking (Cameron's zone):** open the pin or stop on the map and tick **Ask visitors to volunteer here**, then say what you need, e.g. "a place to camp on Mar 12". The marker gets a 🙋 badge. Publish the map so visitors see it.
- **Where offers go:** set **Volunteer offers are emailed to** in the Pins box on the map. That address is published in `data/map-data.js`, so anyone can read it; use one you are happy to share.
- **Offering (visitors):** the marker's popup shows the request and an **I can help** button. The visitor enters a name, a way to be reached and a message, then **Write email** opens their own email app with the message written out. Nothing is sent until they press send there. **Copy message** is for devices with no email app.
- **The site stores nothing.** There is no server, so an offer exists only as that email. The site can't show who has offered, and it can't tell whether a visitor actually sent the email.
- **Accepting:** when someone is helping, tick **Covered** on the marker, optionally add their name, and publish. Visitors then see "✅ Covered by Dana. Thank you!" and the button goes away. Untick it to ask again.

### Itinerary: volunteer requests
Requests made on the map also show on the Itinerary page.
- **Bar above the itinerary:** one orange button per open request ("🙋 Day 5 · Mar 5 · Overnight stay needed"), and a green one for each that is covered. It shows in both the table and calendar views.
- **On the day:** in the Trail view, a highlighted box in that day's card with the request and an **I can help** button. In the Table view, a **🙋 Help wanted** button under the date, on the day the day plan reaches that place (**✅ Covered** once it is).
- **Pressing a button** opens the request with the same **I can help** form as on the map, plus a link to the spot on the map.
- **Matching a request to a day:** its trail mile gives the day in the map's day plan; that day's date gives the itinerary row. If the itinerary's dates don't cover that date, the request shows only in the bar.
- Cameron sees his draft requests here straight away; visitors see them once the **map** is published.

## Feed page
The **Feed** page is a simple social feed. It has its own draft and its own published file, `data/feed-data.js`, so it is published from the Feed page.
- **Cameron's posts (Cameron's zone):** write an update, optionally **Add photo**, and press **Post**.
- **GPS check-ins show by themselves.** The feed reads the check-in history from the map, so pressing **Check in with GPS** on the Map page's Progress tab is all it takes; each has a **Show on map** link. Typed miles, map picks and live-tracking breadcrumbs don't show as posts. Visitors see them once the **map** is published. To remove one, delete the check-in on the Progress tab.
- **Visitors' posts:** visitors get one box, "Write a public post", an optional name and a **Post** button. There is no email step on this page; private notes and sealed messages are sent from the Messages page.
  - **There is no server, so a real visitor's post has nowhere to go.** It is kept on their own device and shown back to them marked "only on this device"; nobody else sees it, Cameron included. A note under the box says so. Sharing visitors' posts needs a hosted backend.
  - In test mode, anyone's post goes straight into the feed draft in that browser, so the exchange can be tried in one place and published.
- **Likes, emoji reactions and comments:** every post has a row under it.
  - **🤙** is the like (a hang ten). **☺+** opens a picker with more emoji (❤️ 😂 🔥 👏 🥾 🌵 😮); any that have been used show as chips with a count. Tapping one you have already given takes it back.
  - **💬** opens the comments and a box to add one. Cameron's own comments are marked 🥾; in Cameron's zone each comment has a ✕ to delete it.
  - **Who can add to the counts** (there is no server): the same as for posts. Cameron's reactions and comments go into the feed draft and reach everyone when the feed is published; in test mode so do anyone's; a real visitor's stay on their own device.
  - Counts and comments are saved in `feed-data.js` beside the posts. Deleting a post deletes its reactions and comments.
- **Sealed messages are written on the Messages page**, not here (see "Messages page and Cameron's inbox"). Once one has opened, **Post to the feed** in the inbox copies it into the feed's draft; publish the feed and visitors see it, marked "Opened at Passage N".
- **Photos (framework):** a photo is shrunk in the browser (1280 px, JPEG) and kept in that browser as a draft. The post stores only the file name. **Download new photos** saves the files; put them in `images/feed/` and upload them with the site. Until then, visitors see "Photo not uploaded yet".
- **Deleting:** the ✕ on a post, in Cameron's zone.
- **Limits:**
  - Nothing appears for visitors until the feed (and, for check-ins, the map) is published and uploaded, which needs a computer with the site's files. Live posting from the trail would need a server.
  - In Firefox, with the site opened from files on your computer, each page has its own storage, so the Feed page can't see the map's unpublished check-ins. On a hosted site it can.

## Donate page
The **Donate** page shows Cameron's Venmo QR code with a heading and text above it.
- **The words (Cameron's zone):** an **Edit this page** box under the code has a heading, a text box and the Venmo username. The page updates as you type; line breaks in the text are kept. It is saved as a draft in that browser, and **Publish…** downloads `donate-data.js` for the `data/` folder. With the text left empty, visitors see just the heading and the code.
- **The code** is a picture, `images/venmo-qr.png`, cut from Venmo's "QR kit" PDF. To change it, replace that file (and the username, if it changed).
- **Open Venmo button:** links to `venmo.com/u/<username>`, for people reading on the phone that has Venmo on it, who can't scan their own screen. Clear the username to hide the button.

## Messages page and Cameron's inbox
The **Messages** page is for private messages to Cameron. In Cameron's zone the same link reads **Inbox** and shows the number of unread messages on every page.
- **Visitors** fill in a name, an optional way to reach them, and a message (600 characters). **Write email** opens their own email app with the message and a line of code (`AZT-INBOX:…:END`); **Copy message** covers devices with no email app.
- **Getting it into the inbox:** the site has no server, so nothing arrives by itself. Cameron pastes the email into **Add a message from an email** on the Inbox. The same message pasted twice is kept once.
- **Volunteer offers** go to the same inbox: the offer email from an **I can help** form carries a code too. They are tagged **🙋 Offer** and show what was asked for and where.
- **Sealed messages:** the form has a **Seal it until Cameron reaches…** box with a list of passages. The email then shows only who it is from and where it opens. In the inbox it sits tagged **🔒 Sealed**, showing the sender and the passage but not the words, and is not counted as unread.
  - It opens when a check-in (GPS, typed mile or map pick) reaches that passage: it becomes an unread message tagged **🔓 Opened**, and a GPS check-in says how many opened. Once open it stays open.
  - **Post to the feed** on an opened message shares it on the Feed page. Until then it is private.
  - The cover is in the page only: the words are stored in Cameron's browser.
- **In the inbox:** unread messages are bold with a dot. Open one to read it (which marks it read), then **Reply by email** (when the sender gave an email address), **Mark unread** or **Delete**. The **All / Unread / Offers / Sealed** buttons filter the list.
- **The inbox is private and local.** It is kept only in Cameron's browser (`localStorage` `azt-inbox-v1`), is never published, and has no file in `data/`. It does not follow Cameron to another browser or device, and clearing the browser's site data empties it. The emails are the lasting copy.
- **The address** messages are emailed to is the one set in the Map page's Pins box. It is published with the map.
- **Test mode:** the message form and the volunteer form get a **🧪 Send to inbox (test mode)** button that files the message straight into this browser's inbox, so the exchange can be tried without email.
- Code: `messages.html`, `js/messages.js`, `js/inbox-store.js`.

## Phones
Below 760 px wide, the header shrinks to fit, and the Map page puts the map on top with the tabs in a panel underneath. The **▾** button at the end of the tab row folds the panel away; picking something from a list folds it too, so the map has room. Buttons and list rows are taller, and map markers have a larger touch area.

Still awkward on a phone: the itinerary table is about 1,500 px wide and scrolls sideways, its editing toolbar takes several rows, and its row and column menu buttons are small. Editing the itinerary is easier on a computer.

## Trail data
`data/azt-trail.js` is generated from `Arizona-National-Scenic-Trail.kmz` (2015 passage data):

```
# 1. Unzip the .kmz (it is a zip file) to get doc.kml
# 2. Regenerate (optional 2nd arg = simplification tolerance in meters, default 8)
node tools/kml-to-trail-data.js path/to/doc.kml
```

The output includes each passage's number, name, miles, aztrail.org link, and per-point elevation in feet. The script also turns every passage to run south → north and joins multi-part passages into one line, so the main line runs continuously from Mexico to Utah. It also marks Passage 33 as an alternate (`ALTERNATES` in the script).

Map tiles (USGS Topo, OpenTopoMap, Esri imagery, OSM) and Leaflet load from the internet.
