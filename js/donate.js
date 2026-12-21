/*
 * Donate page (donate.html): the Venmo QR code, with a heading and text Cameron can edit.
 *
 * The QR code is a picture, images/venmo-qr.png (cut from Venmo's "QR kit" PDF). To change
 * it, replace that file.
 *
 * The words are saved as a draft in this browser (localStorage 'azt-donate-v1') and published
 * in data/donate-data.js:  window.AZT_DONATE = { title, text, venmo }
 *   title  the heading
 *   text   plain text under it; line breaks are kept. Empty = nothing shown.
 *   venmo  Venmo username for the "Open Venmo" button ('' = no button). The button is there
 *          for people reading on the phone that has Venmo on it, who can't scan their own screen.
 */
(() => {
  'use strict';
  const AZT = window.AZT;
  const KEY = 'azt-donate-v1';
  const EDIT = !!AZT.auth?.isAdmin;
  const $ = (id) => document.getElementById(id);
  const clean = (d) => ({
    title: String(d?.title ?? 'Support the hike').slice(0, 80),
    text: String(d?.text ?? '').slice(0, 3000),
    venmo: String(d?.venmo ?? '').replace(/^@/, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
  });

  const published = window.AZT_DONATE ? clean(window.AZT_DONATE) : null;
  let data = null;
  if (AZT.auth?.useDraft) { try { data = JSON.parse(localStorage.getItem(KEY)); } catch { data = null; } }   // admin, or visitor preview in test mode
  data = clean(data || published);
  AZT.page = { label: 'Donate', file: 'donate-data.js', varName: 'AZT_DONATE', draftKeys: [KEY], published, current: () => data };

  function show() {
    $('donateTitle').textContent = data.title;
    $('donateTitle').hidden = !data.title.trim();
    $('donateText').textContent = data.text;
    $('donateText').hidden = !data.text.trim();
    $('donateLinkRow').hidden = !data.venmo;
    $('donateLink').href = `https://venmo.com/u/${encodeURIComponent(data.venmo)}`;
    $('donateLink').textContent = `Open Venmo: @${data.venmo}`;
  }
  show();

  if (EDIT) {
    const fields = { title: $('edTitle'), text: $('edText'), venmo: $('edVenmo') };
    Object.entries(fields).forEach(([k, el]) => {
      el.value = data[k];
      el.addEventListener('input', () => {
        data = clean({ ...data, [k]: el.value });
        localStorage.setItem(KEY, JSON.stringify(data));
        show();
      });
    });
  }
})();
