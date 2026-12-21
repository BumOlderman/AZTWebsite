/*
 * Saved layouts (map page, Cameron's zone): keep a named copy of the whole map and open it again later.
 *
 * A saved layout holds everything the map draft holds (day plan, camps, zero days, pins,
 * resupply edits, check-ins, settings) plus two things the draft does not:
 *   - where every resupply marker sits right now, so a later change to data/resupply-data.js
 *     cannot move them;
 *   - the map's centre and zoom.
 * Layouts live in this browser under their own key ('azt-map-saves-v1'), apart from the map
 * draft, so publishing, discarding a draft or opening another layout never touches them.
 * Each one can also be downloaded as a file, which is the copy that survives clearing the
 * browser's data or moving to another computer; "Open from a file" brings it back.
 *
 * Opening a layout replaces the map draft. The draft as it was is first kept as an automatic
 * layout ("Before opening ..."), so opening one is never a way to lose work.
 */
(() => {
  'use strict';
  if (!window.AZT?.store) return;
  const KEY = 'azt-map-saves-v1', VIEW_KEY = 'azt-map-restore-view', AUTO_KEEP = 3;
  const $ = (id) => document.getElementById(id);
  const esc = AZT.escapeHtml;
  const copy = (x) => JSON.parse(JSON.stringify(x));

  // after opening a layout the page reloads: put the map back where that layout had it
  try {
    const v = JSON.parse(sessionStorage.getItem(VIEW_KEY));
    sessionStorage.removeItem(VIEW_KEY);
    if (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) && Number.isFinite(v.zoom)) AZT.map.setView([v.lat, v.lng], v.zoom, { animate: false });
  } catch { /* no view to restore */ }

  if (!AZT.EDIT) {   // visitors have no Saved tab
    if (localStorage.getItem('azt-map-tab') === 'saves') AZT.showTab('plan');
    return;
  }

  const load = () => { try { const l = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(l) ? l : []; } catch { return []; } };
  const store = (list) => {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch { say('This browser’s storage is full. Download some layouts as files and delete them here.', true); return false; }
  };
  const say = (text, bad) => { const el = $('savesMsg'); el.textContent = text; el.classList.toggle('warn-note', !!bad); };
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  /** Everything needed to rebuild the map exactly as it is now. */
  function snapshot(name, auto) {
    AZT.store.flush();
    const d = AZT.store.data;
    const data = copy({ settings: d.settings, days: d.days, pins: d.pins, progress: d.progress, edited: !!d.edited, resupply: d.resupply, paths: d.paths || [] });
    // pin every resupply marker where it is, and keep its wording, whatever the data file says later
    (AZT.resupply?.stops || []).forEach((s) => {
      data.resupply[s.id] = Object.assign({ lat: s.lat, lng: s.lng, name: s.name, type: s.type, notes: s.notes || '' }, data.resupply[s.id]);
    });
    const c = AZT.map.getCenter();
    return {
      kind: 'azt-map-layout', version: 1, id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name, time: Date.now(), auto: !!auto, data,
      view: { lat: Math.round(c.lat * 1e5) / 1e5, lng: Math.round(c.lng * 1e5) / 1e5, zoom: AZT.map.getZoom() }
    };
  }
  const summary = (s) => {
    const d = s.data || {}, days = (d.days || []).length, zeros = (d.days || []).filter((x) => x.rest).length;
    return [days ? `${days} days${zeros ? ` (${zeros} zero)` : ''}` : 'no day plan', `${(d.pins || []).length} pin${(d.pins || []).length === 1 ? '' : 's'}`,
      (d.paths || []).length ? `${d.paths.length} path${d.paths.length === 1 ? '' : 's'}` : '',
      d.settings?.route === '33' ? 'urban route' : '', d.settings?.direction === 'sobo' ? 'southbound' : ''].filter(Boolean).join(' · ');
  };

  function save(name) {
    const list = load();
    list.unshift(snapshot(name || `Layout ${when(Date.now())}`));
    if (store(list)) { say(`Saved “${list[0].name}”.`); render(); }
  }

  function open(id) {
    const list = load(), s = list.find((x) => x.id === id);
    if (!s) return;
    if (!confirm(`Open “${s.name}”?\n\nThe map changes to this layout. The map as it is now is kept in this list as “Before opening…”, so nothing is lost.\n\nVisitors still see the published map until you publish.`)) return;
    // keep what is on the map now (only the newest few automatic copies are kept)
    list.unshift(snapshot(`Before opening “${s.name}”`, true));
    const autos = list.filter((x) => x.auto);
    const kept = list.filter((x) => !x.auto || autos.indexOf(x) < AUTO_KEEP);
    if (!store(kept)) return;
    // swap the layout into the live draft object, so the save that runs as the page closes writes it too
    const d = AZT.store.data;
    Object.keys(d).forEach((k) => delete d[k]);
    Object.assign(d, copy(s.data));
    AZT.store.flush();
    if (s.view) sessionStorage.setItem(VIEW_KEY, JSON.stringify(s.view));
    location.reload();
  }

  function download(id) {
    const s = load().find((x) => x.id === id);
    if (!s) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(s, null, 1)], { type: 'application/json' }));
    a.download = `azt-map-layout-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'saved'}-${new Date(s.time).toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say(`Downloaded “${s.name}”. Keep the file somewhere safe; “Open from a file” brings it back.`);
  }

  function importFile(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let s = null;
      try { s = JSON.parse(fr.result); } catch { /* handled below */ }
      if (!s || s.kind !== 'azt-map-layout' || !s.data || typeof s.data !== 'object' || !Array.isArray(s.data.days) || !Array.isArray(s.data.pins)) {
        return say('That file is not a saved map layout.', true);
      }
      const list = load();
      const item = { kind: 'azt-map-layout', version: 1, id: `${Date.now().toString(36)}f`, name: String(s.name || file.name).slice(0, 80), time: Number(s.time) || Date.now(), auto: false, data: s.data, view: s.view || null };
      list.unshift(item);
      if (store(list)) { say(`Added “${item.name}” from the file. Press Open to put it on the map.`); render(); }
    };
    fr.readAsText(file);
  }

  function render() {
    const list = load(), ul = $('savesList');
    ul.innerHTML = list.length ? list.map((s) => `
      <li data-id="${esc(s.id)}"${s.auto ? ' class="auto"' : ''}>
        <div class="dmain"><b>${esc(s.name)}</b><small>${esc(when(s.time))} · ${esc(summary(s))}</small></div>
        <div class="saves-tools">
          <button class="btn" data-a="open" title="Put this layout on the map">Open</button>
          <button class="btn" data-a="file" title="Download this layout as a file">File</button>
          <button class="btn" data-a="name" title="Rename">✎</button>
          <button class="btn danger" data-a="del" title="Delete this saved layout">✕</button>
        </div>
      </li>`).join('') : '<li class="empty muted">No saved layouts yet.</li>';
  }

  $('savesForm').addEventListener('submit', (e) => {
    e.preventDefault();
    save($('savesName').value.trim());
    $('savesName').value = '';
  });
  $('savesList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]'), li = e.target.closest('li[data-id]');
    if (!b || !li) return;
    e.stopPropagation();
    const id = li.dataset.id, list = load(), s = list.find((x) => x.id === id);
    if (!s) return;
    if (b.dataset.a === 'open') open(id);
    else if (b.dataset.a === 'file') download(id);
    else if (b.dataset.a === 'name') {
      const n = prompt('Name for this layout:', s.name);
      if (n && n.trim()) { s.name = n.trim().slice(0, 80); s.auto = false; if (store(list)) render(); }
    } else if (b.dataset.a === 'del') {
      if (!confirm(`Delete the saved layout “${s.name}”?\n\nThe map itself does not change. A file you downloaded is not affected.`)) return;
      if (store(list.filter((x) => x.id !== id))) { say(`Deleted “${s.name}”.`); render(); }
    }
  });
  $('savesOpenFile').addEventListener('click', () => $('savesFile').click());
  $('savesFile').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
  render();
})();
