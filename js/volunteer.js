/*
 * Volunteers: Cameron can mark a pin or a resupply stop as "volunteers wanted";
 * visitors can then offer to help from that marker's popup.
 *
 * The site has no server, so an offer is not stored anywhere on the site. The
 * visitor fills in a short form and their own email app opens with the message
 * written out, addressed to Cameron. Nothing is sent until they press send
 * there. When Cameron accepts an offer he ticks "Covered" on the marker (and
 * can add the volunteer's name) and publishes the map.
 *
 * Stored on the marker as
 *   help: { wanted: true, need: 'what is needed', covered: false, by: 'name shown to visitors' }
 *     pins:            pin.help                               (AZT.store.data.pins)
 *     resupply stops:  AZT.store.data.resupply[stopId].help
 * The address offers go to is AZT.store.data.settings.volunteerEmail, set on the
 * Pins box on the map. It is published with the map, so anyone can read it in data/map-data.js.
 */
window.AZT = window.AZT || {};
AZT.volunteer = (() => {
  'use strict';
  const esc = (s) => AZT.escapeHtml(s);
  const owner = () => AZT.auth?.owner || 'the hiker';
  const email = () => String(AZT.store.data.settings.volunteerEmail || '').trim();
  const validEmail = (s) => /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(s);

  /** 'off' | 'wanted' | 'covered' */
  const state = (h) => (!h || !h.wanted ? 'off' : h.covered ? 'covered' : 'wanted');
  const badge = (h) => ({ off: '', wanted: '🙋', covered: '✅' }[state(h)]);
  /** Small badge for a map marker ('' when volunteers aren't asked for). */
  const badgeHtml = (h) => (badge(h) ? `<b class="vol-badge ${state(h)}">${badge(h)}</b>` : '');
  /** One line for sidebar lists. */
  function listText(h) {
    const st = state(h);
    if (st === 'wanted') return `🙋 Volunteer wanted${h.need ? `: ${h.need}` : ''}`;
    if (st === 'covered') return `✅ Covered${h.by ? ` by ${h.by}` : ''}`;
    return '';
  }

  /**
   * Cameron's controls, for a marker's editing popup.
   *   get()        the marker's help object (or undefined)
   *   set(help)    store it (undefined = remove) and save
   *   changed()    redraw whatever shows the badge
   */
  function admin(get, set, changed) {
    const h = get() || {};
    const el = document.createElement('div');
    el.className = 'vol-admin';
    el.innerHTML = `
      <label class="check-row"><input type="checkbox" data-v="wanted"> Ask visitors to volunteer here</label>
      <div class="vol-more">
        <input type="text" data-v="need" maxlength="160" placeholder="What you need (e.g. a place to camp on Mar 12)">
        <label class="check-row"><input type="checkbox" data-v="covered"> Covered: someone is helping with this</label>
        <input type="text" data-v="by" maxlength="60" placeholder="Covered by (name shown to visitors, optional)">
        <div class="warn-note" data-v="noemail">Add your email in the Pins box on the map, or visitors can only copy their offer.</div>
      </div>`;
    const f = (k) => el.querySelector(`[data-v="${k}"]`);
    f('wanted').checked = !!h.wanted;
    f('need').value = h.need || '';
    f('covered').checked = !!h.covered;
    f('by').value = h.by || '';
    const sync = () => {
      el.querySelector('.vol-more').hidden = !f('wanted').checked;
      f('by').hidden = !f('covered').checked;
      f('noemail').hidden = validEmail(email()) || !!AZT.inbox?.live;   // with a backend, offers arrive in the inbox
    };
    const update = () => {
      const next = { wanted: f('wanted').checked, need: f('need').value.trim(), covered: f('covered').checked, by: f('by').value.trim() };
      if (!next.covered) next.by = '';
      // nothing asked and nothing typed: leave no trace in the data
      set(next.wanted || next.need || next.by ? next : undefined);
      sync();
      changed();
    };
    el.addEventListener('input', update);
    el.addEventListener('change', update);
    sync();
    return el;
  }

  /**
   * What a visitor sees on a marker: the request and an "I can help" form, or a thank-you once covered.
   *   ctx: { name, where, resized }  what and where the marker is, for the message;
   *        resized() is called when the form opens or grows, so the popup can make room
   * Returns null when volunteers aren't asked for.
   */
  function view(h, ctx) {
    const st = state(h);
    if (st === 'off') return null;
    const el = document.createElement('div');
    el.className = `vol-view ${st}`;
    if (st === 'covered') {
      el.innerHTML = `<div><b>✅ Covered${h.by ? ` by ${esc(h.by)}` : ''}.</b> Thank you!</div>`;
      return el;
    }
    el.innerHTML = `
      <div><b>🙋 Volunteer wanted</b>${h.need ? `<div class="vol-need">${esc(h.need)}</div>` : ''}</div>
      <button class="btn primary" data-a="open">I can help</button>
      <form class="vol-form" hidden>
        ${AZT.botTrap?.html || ''}
        <label class="field">Your name<input type="text" name="name" maxlength="80" autocomplete="name" required></label>
        <label class="field">How to reach you (phone or email)<input type="text" name="contact" maxlength="120" required></label>
        <label class="field">Message<textarea name="msg" rows="3" maxlength="1000" placeholder="What you can offer, and when"></textarea></label>
        <p class="vol-err" role="alert"></p>
        <div class="popup-actions">
          <button class="btn primary" type="submit" data-a="send">${AZT.inbox?.live ? `Send to ${esc(owner())}` : `Write email to ${esc(owner())}`}</button>
          <button class="btn" type="button" data-a="copy" ${AZT.inbox?.live ? 'hidden' : ''}>Copy message</button>
        </div>
        ${AZT.auth?.testMode && AZT.inbox ? '<button class="btn test-send" type="button" data-a="test">🧪 Send to inbox (test mode)</button>' : ''}
        <p class="vol-status muted" role="status"></p>
      </form>`;
    const form = el.querySelector('form'), err = el.querySelector('.vol-err'), status = el.querySelector('.vol-status');
    const to = email();
    if (!validEmail(to) && !AZT.inbox?.live) form.querySelector('[data-a="send"]').hidden = true;

    el.querySelector('[data-a="open"]').addEventListener('click', (e) => {
      e.currentTarget.hidden = true;
      form.hidden = false;
      ctx.resized?.();
      form.elements.name.focus({ preventScroll: true });
    });

    function message() {
      const name = form.elements.name.value.trim(), contact = form.elements.contact.value.trim(), msg = form.elements.msg.value.trim();
      if (!name || !contact) { err.textContent = 'Please add your name and a way to reach you.'; return null; }
      err.textContent = '';
      // the offer as Cameron's inbox files it (js/inbox-store.js); it rides in the email as a line of code
      const offer = { v: 1, id: AZT.inbox?.newId(), t: Date.now(), kind: 'offer', from: name, contact, text: msg, about: ctx.name, need: h.need || '', where: ctx.where || '' };
      return {
        offer,
        subject: `Volunteer offer: ${ctx.name}`,
        body: [
          `Hi ${owner()},`, '',
          `I'd like to help with: ${ctx.name}`,
          h.need ? `You asked for: ${h.need}` : null,
          ctx.where ? `Where: ${ctx.where}` : null, '',
          `Name: ${name}`, `Contact: ${contact}`,
          msg ? `\n${msg}` : null, '',
          '(Sent from the Arizona Trail Planner map)',
          AZT.inbox ? `\n${AZT.inbox.codeNote(owner())}\n${AZT.inbox.encode(offer)}` : null
        ].filter((l) => l != null).join('\n')
      };
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const m = message();
      if (m && AZT.inbox?.live && AZT.botTrap?.caught(form)) {   // the bot trap: looks sent, isn't
        status.textContent = `Sent. Thank you! ${owner()} will get in touch.`;
        form.querySelector('[data-a="send"]').hidden = true;
        return;
      }
      if (m && AZT.inbox?.live) {
        // backend: the offer goes straight to Cameron's inbox
        const btn = form.querySelector('[data-a="send"]');
        btn.disabled = true; status.textContent = 'Sending…';
        try {
          await AZT.inbox.send(m.offer);
          status.textContent = `Sent. Thank you! ${owner()} will get in touch.`;
          btn.hidden = true;
        } catch (ex) { status.textContent = `Not sent: ${ex.message}`; }
        btn.disabled = false;
        ctx.resized?.();
        return;
      }
      if (!m || !validEmail(to)) return;
      location.href = `mailto:${encodeURIComponent(to).replace(/%40/g, '@')}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
      status.textContent = `Your email app should open with the message ready. It isn’t sent until you press send there. No email app? Use “Copy message” and send it to ${to}.`;
      ctx.resized?.();
    });
    form.querySelector('[data-a="test"]')?.addEventListener('click', () => {
      const m = message();
      if (!m) return;
      AZT.inbox.add([m.offer]);
      status.innerHTML = '🧪 Filed in this browser’s inbox. Switch to <b>Admin</b> and open <b>Messages</b> to read it.';
      ctx.resized?.();
    });
    form.querySelector('[data-a="copy"]').addEventListener('click', async () => {
      const m = message();
      if (!m) return;
      const text = `${validEmail(to) ? `To: ${to}\n` : ''}Subject: ${m.subject}\n\n${m.body}`;
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = validEmail(to) ? `Copied. Paste it into an email or text to ${to}.` : `Copied. Send it to ${owner()} however you usually reach them.`;
      } catch {
        // clipboard blocked (e.g. the page isn't on https): show the text to copy by hand
        status.innerHTML = '<textarea class="vol-copy" rows="6" readonly></textarea>';
        const ta = status.querySelector('textarea');
        ta.value = text; ta.focus(); ta.select();
      }
      ctx.resized?.();
    });
    return el;
  }

  /** Wire the "offers go to" email field (Pins box on the map). */
  function initEmailField(input, note) {
    if (!input) return;
    const S = AZT.store.data.settings;
    input.value = S.volunteerEmail || '';
    const show = () => {
      const v = input.value.trim();
      note.textContent = AZT.inbox?.live ? 'Optional. Messages and offers now arrive in your inbox on this site; this address is no longer needed for them.'
        : !v ? 'Needed for “Write email”. Without it, visitors can only copy their offer.'
        : validEmail(v) ? 'Visitors’ offers open as an email to this address. It is published with the map, so anyone can read it.'
        : 'That doesn’t look like an email address.';
      note.classList.toggle('warn', !!v && !validEmail(v));
    };
    input.addEventListener('input', () => {
      const v = input.value.trim();
      if (v) S.volunteerEmail = v; else delete S.volunteerEmail;   // absent, not '', so an unused field isn't an unpublished change
      AZT.store.save();
      show();
    });
    show();
  }

  return { state, badge, badgeHtml, listText, admin, view, initEmailField, hasEmail: () => validEmail(email()) };
})();
