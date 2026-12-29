// LUX directory: the whole site runs in this file.
// Data, logins and pictures live in your Supabase project (see config.js).
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'city';

const cfg = window.LUX_CONFIG || {};
const ready = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && window.supabase);
const sb = ready ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true }
}) : null;

// Drawn skylines, used until you upload a real photo for a city.
const SKY = {
  'Los Angeles': 'M0 70V52h10V34h10v18h8V26h12v26h10V40h14v18h12V46h12v14h24v10z',
  'San Diego': 'M0 70V56h14V42h10v14h16V36h8v20h18V48h14v10h32v12z',
  'Las Vegas': 'M0 70V54h18V44h14v12h14l8-36 8 36h14V42h16v16h20v12z'
};
const GEN = 'M0 70V50h16V38h12v14h14V30h12v22h16V42h14v16h28v12z';
const BASE = [...Object.keys(SKY), 'East LA', 'Glendale', 'Monterey Park', 'Montebello'];
const STATE = { 'Los Angeles': 'CA', 'San Diego': 'CA', 'Las Vegas': 'NV', 'East LA': 'CA', 'Glendale': 'CA', 'Monterey Park': 'CA', 'Montebello': 'CA' };
const FAV_MAX = 15;
const isPrem = () => !!S.profile?.premium;
const locked = () => !!S.settings.premium_locks && !isPrem() && !S.admin;
const CATS = ['Massage', 'Spa', 'Wellness', 'Physical therapy', 'Other'];
const PAYS = ['Cash', 'Credit or debit card', 'Tap to pay (phone or card)', 'Visa', 'Mastercard', 'American Express', 'Discover'];
const REASONS = ['Not a licensed service', 'Wrong details', 'Business has closed', 'Inappropriate content', 'Other'];

const S = {
  L: {}, loaded: false, err: '', favs: new Set(), q: '', cat: '', lcity: '',
  rate: {}, revs: {}, editRev: false, avatars: {}, alerts: [], updates: {}, postFor: null, user: null, admin: false, profile: null, convs: [], names: {}, chat: null, msgs: [], members: [], signKind: 'visitor', delAcct: false, near: null, radius: 5, map: null, layer: null, fmap: null, fpin: null, pinMoved: false, settings: { grace_hours: 4, auto_publish: true },
  imgs: {}, reports: [], edit: null, del: null, route: '', acctTab: 'login', reported: new Set()
};
try { JSON.parse(localStorage.getItem('lux-favs') || '[]').forEach(id => S.favs.add(id)); } catch (e) {}
try { JSON.parse(localStorage.getItem('lux-reported') || '[]').forEach(id => S.reported.add(id)); } catch (e) {}
const saveFavs = () => { try { localStorage.setItem('lux-favs', JSON.stringify([...S.favs])); } catch (e) {} };

const toast = t => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 3800); };
const pub = (bucket, path) => path && sb ? sb.storage.from(bucket).getPublicUrl(path).data.publicUrl : '';

// Same rule as the database: new listings are live at once (Unverified) unless you
// switched on approval-first; Verified ones are live; Denied or hidden ones are not.
const isLive = l => !l.hidden && (l.status === 'approved' || (l.status === 'pending' && S.settings.auto_publish));
const tag = l => l.status === 'approved' && l.verified ? '✓ Verified' : 'Unverified';
const all = () => Object.values(S.L).sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
const list = () => all().filter(isLive);
// Popularity: saves to favorites count 2, each review 3, plus the average star rating. Ties go to the newest.
const popScore = l => { const r = S.rate[l.id] || {}; return 2 * ((S.pop || {})[l.id] || 0) + 3 * (r.review_count || 0) + Number(r.avg_rating || 0); };
const popular = () => list().sort((a, b) => popScore(b) - popScore(a) || Date.parse(b.submitted_at || 0) - Date.parse(a.submitted_at || 0));
const cityNames = () => { const s = new Set(BASE); list().forEach(l => l.city && s.add(String(l.city).trim())); return [...s]; };
const inCity = (l, c) => slug(l.city) === slug(c);
const place = l => [l.area, l.city].filter(Boolean).join(', ') + (STATE[l.city] ? ', ' + STATE[l.city] : '') + (l.zip ? ' ' + l.zip : '');
const match = (l, q) => { q = q.trim().toLowerCase(); if (!q) return true; return [l.name, l.city, l.area, l.zip, l.category, l.about, l.addr].join(' ').toLowerCase().includes(q); };
const statusText = l => l.hidden ? 'Hidden by admin' : l.status === 'rejected' ? 'Denied' : l.status === 'approved' ? 'Live, verified' : isLive(l) ? 'Live, unverified' : 'Waiting for review';

const sky = c => `<svg viewBox="0 0 112 70" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="g${slug(c)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c0a0e"/><stop offset="1" stop-color="#4a1a24"/></linearGradient></defs><rect width="112" height="70" fill="url(#g${slug(c)})"/><circle cx="84" cy="22" r="11" fill="#e3343c"/><circle cx="84" cy="22" r="17" fill="#e3343c" opacity=".18"/><path d="${SKY[c] || GEN}" fill="#12090b"/></svg>`;
// Built-in photos (free to use, credited). A photo the admin uploads replaces one of these.
const DEF = {
  'city:san-diego': { src: 'img/san-diego.jpg?v=2', credit: 'Rufustelestrat, CC BY 2.5, via Wikimedia Commons, colors edited' },
  'city:las-vegas': { src: 'img/las-vegas.jpg?v=2', credit: 'Michael Rehfeldt, CC BY 2.0, via Wikimedia Commons, colors edited' },
  'city:glendale': { src: 'img/glendale.jpg?v=2', credit: 'Busition, CC BY 4.0, via Wikimedia Commons, colors edited' },
  'city:montebello': { src: 'img/montebello.jpg?v=6', credit: '' },
};
const cityPic = c => { const k = 'city:' + slug(c), im = S.imgs[k], d = DEF[k]; return im ? `<img src="${esc(pub('site', im.path))}" alt="${esc(c)}" loading="lazy">` : d ? `<img src="${esc(d.src)}" alt="${esc(c)}" loading="lazy">` : sky(c); };
const room = () => `<svg viewBox="0 0 190 150" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="190" height="150" fill="#2a1015"/><ellipse cx="170" cy="70" rx="60" ry="60" fill="#ffb45c" opacity=".07"/><rect x="18" y="92" width="130" height="14" rx="7" fill="#e8dcdc"/><path d="M34 106v30M132 106v30" stroke="#7d3a42" stroke-width="6"/><rect x="26" y="80" width="40" height="12" rx="6" fill="#c4222b"/><path d="M162 136V96M178 136V110" stroke="#e8dcdc" stroke-width="8"/><circle cx="162" cy="87" r="6" fill="#ffb45c"/><circle cx="178" cy="101" r="6" fill="#ffb45c"/><rect y="136" width="190" height="14" fill="#1a0a0d"/></svg>`;
const pics = l => [l.banner_path, ...(Array.isArray(l.photos) ? l.photos : [])].filter(Boolean);
const discTile = l => { const p = pics(l); return `<button class="city dtile" data-disc="${esc(l.id)}" aria-label="${esc(l.name)}, ${p.length} ${p.length === 1 ? 'photo' : 'photos'}"><div class="cimg">${p[0] ? `<img src="${esc(pub('banners', p[0]))}" alt="" loading="lazy">` : room()}${p.length > 1 ? `<span class="dcount">${p.length} photos</span>` : ''}</div><div><b>${esc(l.name || 'Listing')}</b><span>${esc(l.city || '')}</span></div></button>`; };
const banner = l => l.banner_path ? `<img src="${esc(pub('banners', l.banner_path))}" alt="" loading="lazy">` : room();
const heart = '<svg viewBox="0 0 24 24"><path d="M12 21S3 15 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 15 12 21 12 21z"/></svg>';
const stars = id => { const r = S.rate[id]; return r && r.review_count ? `★ ${Number(r.avg_rating).toFixed(1)} (${r.review_count} ${r.review_count === 1 ? 'review' : 'reviews'})` : 'No reviews yet'; };
const favBtn = id => `<button class="fav" data-fav="${esc(id)}" aria-pressed="${S.favs.has(id)}" aria-label="${S.favs.has(id) ? 'Remove from favorites' : 'Save to favorites'}">${heart}</button>`;
const card = (l, dist) => `<div class="card"><a class="cl" href="#listing-${esc(l.id)}"><div class="cpic">${banner(l)}</div><div class="ci"><span class="tag">${tag(l)} · ${esc(l.category || 'Listing')}</span><strong>${esc(l.name || 'Untitled listing')}</strong><span class="mut">${esc(place(l))}</span><span class="mut">${dist != null ? dist.toFixed(1) + ' mi away' + (S.near && dist > S.radius ? ', just outside' : '') + ' · ' : ''}${stars(l.id)}</span></div></a>${favBtn(l.id)}</div>`;
const cityTile = c => { const n = list().filter(l => inCity(l, c)).length; return `<a class="city" href="#city-${slug(c)}"><div class="cimg">${cityPic(c)}</div><div><b>${esc(c)}</b><span>${n} ${n === 1 ? 'listing' : 'listings'}</span></div></a>`; };
const status = () => S.err ? `<div class="empty">${esc(S.err)}</div>` : !S.loaded ? '<div class="empty">Loading listings…</div>' : '';
const grid = (arr, empty) => status() || (arr.length ? `<div class="grid">${arr.map(l => card(l)).join('')}</div>` : `<div class="empty">${empty}</div>`);
const listYours = ' <a href="#my-listings">List your business</a>.';
const credit = k => { const im = S.imgs[k], d = DEF[k]; const t = im ? im.credit : ''; return t ? `<p class="credit">Photo: ${esc(t)}</p>` : ''; };
const picBtn = (k, label) => S.admin ? `<div class="adminbar"><label class="sbtn" style="display:inline-flex;align-items:center;cursor:pointer">${label}<input type="file" accept="image/*" data-sitepic="${esc(k)}" hidden></label>${S.imgs[k] ? `<button class="sbtn" data-credit="${esc(k)}">Edit photo credit</button><button class="sbtn danger" data-rmpic="${esc(k)}">Remove photo</button>` : ''}</div>` : '';

// ---------- Regions that refresh when data changes ----------
const fills = {
  hero: el => {
    const im = S.imgs.home, d = DEF.home; const h = el.closest('.hero');
    h.classList.toggle('has-photo', !!(im || d));
    el.innerHTML = im ? `<img class="photo" src="${esc(pub('site', im.path))}" alt="">` : d ? `<img class="photo" src="${esc(d.src)}" alt="">` : heroSky;
    const c = $('#herocredit'); if (c) c.innerHTML = credit('home') + picBtn('home', im ? 'Change banner photo' : 'Add banner photo');
  },
  cities: el => el.innerHTML = cityNames().map(cityTile).join(''),
  discover: el => { const a = list().filter(l => pics(l).length).sort((x, y) => Date.parse(y.updated_at || 0) - Date.parse(x.updated_at || 0)).slice(0, 24); const sec = el.closest('section'); if (sec) sec.hidden = !a.length; el.innerHTML = a.map(discTile).join(''); },
  featured: el => { el.innerHTML = grid(popular().slice(0, 6), 'No listings yet.' + listYours); },
  city: el => { const c = el.dataset.c; const a = list().filter(l => inCity(l, c) && (!S.cat || l.category === S.cat)); el.innerHTML = grid(a, S.cat ? 'No ' + esc(S.cat.toLowerCase()) + ' listings here yet.' : 'No listings in ' + esc(c) + ' yet.' + listYours); },
  cityhead: el => { const c = el.dataset.c; el.innerHTML = `<div class="cityhead">${cityPic(c)}</div>${credit('city:' + slug(c))}${picBtn('city:' + slug(c), S.imgs['city:' + slug(c)] ? 'Change city photo' : 'Add city photo')}`; },
  all: el => { const a = list().filter(l => (!S.lcity || inCity(l, S.lcity)) && (!S.cat || l.category === S.cat)); el.innerHTML = grid(a, 'Nothing matches these filters.'); },
  results: el => { const a = list().filter(l => match(l, S.q)); el.innerHTML = grid(a, S.q ? 'Nothing matches “' + esc(S.q) + '”. Try a city name or ZIP.' : 'Type a city, area or ZIP to search.'); const c = $('#rc'); if (c) c.textContent = S.loaded && S.q ? a.length + ' ' + (a.length === 1 ? 'result' : 'results') : ''; },
  favs: el => { const a = list().filter(l => S.favs.has(l.id)); el.innerHTML = grid(a, 'Tap the heart on any listing to save it here.'); },
  detail: el => {
    const l = S.L[el.dataset.id];
    const mine = l && S.user && l.owner === S.user.id;
    if (!l || (!isLive(l) && !mine && !S.admin)) { el.innerHTML = status() || '<div class="empty">This listing isn\'t available. <a href="#listings">See all listings</a>.</div>'; return; }
    const maps = l.addr || l.city ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([l.addr, l.city, STATE[l.city], l.zip].filter(Boolean).join(', ')) : '';
    const facts = [['Category', l.category], ['Address', l.addr], ['Area', place(l)], ['Hours', l.hours], ['Phone', l.phone], ['Parking', l.parking === true ? 'Yes' : l.parking === false ? 'No' : '']].filter(f => f[1]);
    const reported = S.reported.has(l.id);
    const pays = (l.payments || []);
    el.innerHTML = `<a class="back" href="#city-${slug(l.city)}">‹ ${esc(l.city || 'Back')}</a>
    ${!isLive(l) ? `<p><span class="pill warn">${esc(statusText(l))}</span> Only you${S.admin && !mine ? ' (admin)' : ''} can see this listing right now.</p>` : ''}
    <div class="detcol">
      <h1>${esc(l.name || 'Untitled listing')}</h1>
      ${pics(l).length > 1 ? `<div class="pstrip" aria-label="Photos">${pics(l).map((p, i) => `<img src="${esc(pub('banners', p))}" alt="Photo ${i + 1} of ${pics(l).length}" loading="lazy">`).join('')}</div><p class="mut" style="margin:-6px 0 0;font-size:13px">Swipe to see all ${pics(l).length} photos.</p>` : `<div class="pic${(S.admin || mine) ? ' picedit' : ''}"${(S.admin || mine) ? ` data-bannerpick="${esc(l.id)}" role="button" tabindex="0" aria-label="${l.banner_path ? 'Change' : 'Add'} the banner picture"` : ''}>${banner(l)}${(S.admin || mine) && !l.banner_path ? '<span class="pichint">Tap to add a picture</span>' : ''}</div>`}
      ${(S.admin || mine) ? `<div class="acts bannerctl"><button class="sbtn" data-bannerpick="${esc(l.id)}">${l.banner_path ? 'Change banner picture' : 'Add banner picture'}</button>${l.banner_path ? `<button class="sbtn danger" data-bannerdel="${esc(l.id)}">Remove banner picture</button>` : ''}<input type="file" id="bannerfile" accept="image/*" hidden data-lid="${esc(l.id)}"></div><p class="mut" style="margin:-4px 0 0;font-size:13px">Only you see this. Use your own photos, with no people or children in them.</p>` : ''}
      <div><span class="tag">${tag(l)} · ${esc(l.category || 'Listing')}</span> <span class="mut">${esc(stars(l.id))}</span></div>
      ${l.about ? `<p style="white-space:pre-line;margin:0">${esc(l.about)}</p>` : ''}
      <dl class="facts">${facts.map(f => `<div><dt>${f[0]}</dt><dd>${f[2] ? f[1] : esc(f[1])}</dd></div>`).join('')}${pays.length ? `<div><dt>Payments</dt><dd><span class="chips" style="margin:0">${pays.map(p => `<span class="pill">${esc(p)}</span>`).join('')}</span></dd></div>` : ''}</dl>
      <div class="acts"><button class="gbtn solid" data-favbig="${esc(l.id)}" aria-pressed="${S.favs.has(l.id)}">${S.favs.has(l.id) ? 'Saved to favorites' : 'Save to favorites'}</button>${!mine ? (S.user && locked() ? '<a class="gbtn" href="#premium">Message (Premium)</a>' : `<button class="gbtn" data-msg="${esc(l.id)}">Message this business</button>`) : ''}${l.phone ? `<a class="gbtn" href="tel:${esc(String(l.phone).replace(/[^0-9+]/g, ''))}">Call ${esc(l.phone)}</a>` : ''}<button class="gbtn" data-book>Book</button>${mine || S.admin ? `<button class="gbtn" data-edit="${esc(l.id)}">Edit listing</button>` : ''}</div>
      <p class="note" id="booknote" hidden style="margin:0">Online booking isn't set up yet. Call or message the business to book.</p>
      <section><h2 style="font-size:24px;margin:10px 0 8px">Location</h2>${l.lat != null && l.lng != null ? '<div id="dmap" class="lmap small hudmap" aria-label="Map showing where this business is"></div>' : '<p class="mut" style="margin:0">This business hasn\'t placed its map pin yet.</p>'}${maps ? `<div class="acts" style="margin-top:10px"><a class="gbtn" href="${esc(maps)}" target="_blank" rel="noopener">Directions</a></div>` : ''}</section>
      <section class="reviews" data-r="reviews" data-id="${esc(l.id)}"></section>
      ${reported ? '<p class="note">Thanks, your report was sent.</p>' : `<button class="linkbtn" data-report>Report this listing</button>
      <form class="box" id="rf" data-id="${esc(l.id)}" hidden><label>What's wrong?<select id="r-reason">${REASONS.map(r => `<option>${r}</option>`).join('')}</select></label><label>Details (optional)<textarea id="r-details" maxlength="500"></textarea></label><div class="acts"><button class="gbtn solid">Send report</button></div></form>`}
    </div>`;
    initDetailMap(l);
  },
  mine: el => {
    if (!S.user) { el.innerHTML = ''; return; }
    const a = all().filter(l => l.owner === S.user.id);
    el.innerHTML = status() || (a.length ? a.map(row).join('') : '<div class="empty">You have no listings yet. Fill in the form above to add your business.</div>');
  },
  queue: el => {
    const p = all().filter(l => l.status === 'pending' && !l.hidden).sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
    el.innerHTML = p.length ? p.map(l => {
      const left = Math.max(0, Date.parse(l.submitted_at) + S.settings.grace_hours * 3600e3 - Date.now());
      const when = !S.settings.auto_publish ? 'Hidden until you verify' : left === 0 ? 'Live, unverified: review time is up' : 'Live, unverified: ' + (m => (m >= 60 ? Math.floor(m / 60) + ' h ' : '') + (m % 60) + ' min')(Math.ceil(left / 60000)) + ' left to review';
      return `<div class="mrow"><div class="n"><b><a href="#listing-${esc(l.id)}">${esc(l.name)}</a></b><span class="mut">${esc(place(l))} · ${esc(when)}</span></div><button class="sbtn" data-approve="${esc(l.id)}">Verify</button><button class="sbtn danger" data-deny="${esc(l.id)}">Deny</button></div>`;
    }).join('') : '<div class="empty">Nothing waiting for review.</div>';
  },
  reports: el => {
    el.innerHTML = S.reports.length ? S.reports.map(r => { const l = S.L[r.listing_id]; return `<div class="mrow"><div class="n"><b>${l ? `<a href="#listing-${esc(l.id)}">${esc(l.name)}</a>` : 'Removed listing'}</b><span class="mut">${esc(r.reason)}${r.details ? ': ' + esc(r.details) : ''} · ${esc(new Date(r.created_at).toLocaleString())}</span></div>${r.review_id ? `<button class="sbtn danger" data-revdel2="${esc(r.review_id)}">Remove review</button>` : ''}${r.conversation_id ? `<a class="sbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="#chat-${esc(r.conversation_id)}">Open conversation</a>` : ''}${l ? `<button class="sbtn" data-hide="${esc(l.id)}">${l.hidden ? 'Unhide' : 'Hide listing'}</button>` : ''}<button class="sbtn" data-clear="${esc(r.id)}">Dismiss</button></div>`; }).join('') : '<div class="empty">No reports.</div>';
  },
  everything: el => { const a = all(); el.innerHTML = a.length ? a.map(row).join('') : '<div class="empty">No listings yet.</div>'; },
  lmap: () => drawMarkers(),
  hudlist: el => {
    const a = hudItems();
    const head = `<div class="hudh"><span>${S.near ? 'NEAR YOU · ' + fmtMi(S.radius).toUpperCase() : 'ON THE MAP'}</span><span>${a.length}</span></div>`;
    if (!a.length) { el.innerHTML = head + `<p class="hudempty">${S.near ? 'Nothing pinned within ' + fmtMi(S.radius) + ' yet.' : 'No pinned listings yet.'}</p>`; return; }
    el.innerHTML = head + '<ol class="hudl">' + a.map(({ l, d }) => `<li><button class="hudi${S.sel === l.id ? ' on' : ''}" data-hudsel="${esc(l.id)}"><span class="hn">${esc(l.name)}</span><span class="hd">${d != null ? d.toFixed(1) + ' mi' + (d > S.radius ? ' · just outside' : '') : esc(l.area || l.city)}</span></button>${S.sel === l.id ? `<a class="hudgo" href="#listing-${esc(l.id)}">Open listing ›</a>${S.near ? '' : '<p class="hudtip">Tap Near me to trace a line from you.</p>'}` : ''}</li>`).join('') + '</ol>';
  },
  near: el => {
    if (!S.near) { el.innerHTML = ''; return; }
    const a = nearby();
    const next = RADII.find(r => r > S.radius);
    const inN = a.filter(x => !x.out).length, outN = a.length - inN;
    const chipsHtml = `<div class="chips" role="group" aria-label="Distance">${RADII.map(r => `<button class="chip" data-radius="${r}" aria-pressed="${S.radius === r}">${r} mi</button>`).join('')}</div><label class="ringctl"><span>Ring size <b id="ringval">${fmtMi(S.radius)}</b></span><input type="range" id="ring" min="0" max="${STEPS.length - 1}" step="1" value="${stepIdx(S.radius)}" aria-label="Ring size in miles"></label>`;
    el.innerHTML = chipsHtml + (a.length ? `<p class="mut">${inN} within ${fmtMi(S.radius)}${outN ? `, plus ${outN} just outside` : ''}, closest first.</p><div class="grid">${a.map(x => card(x.l, x.d)).join('')}</div>`
      : `<div class="empty">No listings within ${fmtMi(S.radius)} of you.${next ? ` <button class="linkbtn" data-radius="${next}">Show within ${next} mi</button>` : ' Try searching by city or ZIP.'}</div>`);
  },
  citygrid: el => el.innerHTML = '<div class="cgrid">' + cityNames().map(cityTile).join('') + '</div>',
  account: el => {
    if (!ready) { el.innerHTML = '<div class="empty">Accounts start working once the site owner finishes setup.</div>'; return; }
    if (S.user) {
      const p = S.profile || {};
      el.innerHTML = `${!S.profile ? '<p class="note" style="margin-top:0">One more step: set up your profile.</p>' : ''}
      <form class="box" id="prof"><h2 style="font-size:24px">Your profile</h2>
      <div style="display:flex;align-items:center;gap:12px">${avatar(S.user.id, p.username)}${isPrem() ? '<label class="sbtn" style="display:inline-flex;align-items:center;cursor:pointer">Change picture<input type="file" accept="image/jpeg,image/png,image/webp,image/*" id="p-avatar" hidden></label>' : '<span class="mut">Premium members can add their own profile picture. <a href="#premium">Learn more</a></span>'}</div>
      <label>Username<input id="p-user" maxlength="30" autocomplete="username" value="${esc(p.username || '')}" required></label>
      ${S.admin ? `<label>Account type<input value="Owner" readonly aria-readonly="true"></label><input type="hidden" id="p-kind" value="${esc(p.kind === 'business' ? 'business' : 'visitor')}">` : `<label>Account type<select id="p-kind"><option value="visitor"${(p.kind || S.user.user_metadata?.kind) !== 'business' ? ' selected' : ''}>Visitor</option><option value="business"${(p.kind || S.user.user_metadata?.kind) === 'business' ? ' selected' : ''}>Business</option></select></label>`}
      <label>City<input id="p-city" list="p-cities" maxlength="60" value="${esc(p.city || '')}"></label><datalist id="p-cities">${cityNames().map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <label>Phone (optional)<input id="p-phone" type="tel" maxlength="30" autocomplete="tel" value="${esc(p.phone || '')}"></label>
      <label>Email<input id="p-email" type="email" autocomplete="email" value="${esc(S.user.email || '')}"></label>
      <p class="mut" style="margin:0">Your email and phone stay private: only you and the site owner can see them. If you change your email, we'll send a link to confirm it.</p>
      <div class="acts"><button class="gbtn solid">${S.profile ? 'Save profile' : 'Save and continue'}</button></div></form>
      ${S.admin ? (() => { const pend = all().filter(l => l.status === 'pending' && !l.hidden).length, nb = S.members.filter(m => m.banned).length; return `<div class="box" style="margin-top:14px"><h2 style="font-size:24px;margin:0 0 4px">Owner tools</h2><p class="mut" style="margin:0 0 10px">Only your owner account sees these, and the database checks it's you before any of them work.</p><div class="acts"><button class="gbtn" data-ownerjump="o-queue">Review new listings (${pend})</button><button class="gbtn" data-ownerjump="o-reports">Reports (${S.reports.length})</button><button class="gbtn" data-ownerjump="o-listings">Hide or remove listings</button><button class="gbtn" data-ownerjump="o-members">Members and suspensions (${S.members.length}${nb ? ', ' + nb + ' suspended' : ''})</button><button class="gbtn" data-ownerjump="o-settings">Site settings</button></div><p class="mut" style="margin:10px 0 0;font-size:13px">Featured listings rank themselves by popularity: saves to favorites, reviews and star rating.</p></div>`; })() : ''}
      <div class="box" style="margin-top:14px"><div class="acts"><a class="gbtn" href="#favorites">My favorites (${S.favs.size} of ${FAV_MAX})</a><a class="gbtn" href="#my-listings">My listings</a>${S.admin ? '<a class="gbtn" href="#admin">Admin</a>' : ''}<button class="gbtn" data-logout>Log out</button></div>
      ${S.delAcct ? '<p style="margin:0">Delete your account, profile, listings and favorites for good?</p><div class="acts"><button class="sbtn danger" data-delacct="yes">Yes, delete everything</button><button class="sbtn" data-delacct="no">Keep my account</button></div>' : '<button class="linkbtn" data-delacct="ask">Delete my account</button>'}</div>`;
      return;
    }
    const t = S.acctTab;
    el.innerHTML = `<div class="tabs"><button class="chip" data-tab="login" aria-pressed="${t === 'login'}">Log in</button><button class="chip" data-tab="signup" aria-pressed="${t === 'signup'}">Sign up</button></div>
    <form class="box" id="af" style="margin-top:12px"><p class="mut" style="margin:0">${t === 'signup' ? 'You can browse and use Near me without an account. Sign up to keep favorites on all your devices, or to list your business.' : 'Log in to see your favorites or manage your listings.'}</p>
    ${t === 'signup' ? `<fieldset style="border:0;padding:0;margin:0;display:grid;gap:8px"><legend class="mut" style="font-size:14px;margin-bottom:6px">I'm signing up as</legend><label class="ck"><input type="radio" name="a-kind" value="visitor" ${S.signKind !== 'business' ? 'checked' : ''}>A visitor</label><label class="ck"><input type="radio" name="a-kind" value="business" ${S.signKind === 'business' ? 'checked' : ''}>A business</label></fieldset>` : ''}
    <label>Email<input id="a-email" type="email" autocomplete="email" required></label>
    <label>Password<input id="a-pass" type="password" autocomplete="${t === 'signup' ? 'new-password' : 'current-password'}" minlength="8" required></label>
    ${t === 'signup' ? '<p class="mut" style="margin:0">Use at least 8 characters. We\'ll email you a link to confirm your address, then you\'ll set up your profile.</p>' : ''}
    <div class="acts"><button class="gbtn solid">${t === 'signup' ? 'Sign up' : 'Log in'}</button></div>
    ${t === 'login' ? '<button type="button" class="linkbtn" data-forgot>Forgot your password?</button>' : '<p class="mut" style="margin:0">By signing up you agree to the <a href="#terms">terms</a> and <a href="#privacy">privacy notice</a>.</p>'}</form>`;
  },
  reviews: el => {
    const id = el.dataset.id, l = S.L[id]; if (!l) return;
    const list = S.revs[id]; const me = S.user?.id; const ownsListing = me && l.owner === me;
    if (!list) { el.innerHTML = '<p class="mut">Loading reviews…</p>'; return; }
    const mine = list.find(r => r.author === me);
    const form = r => `<form class="box" id="rvf" data-id="${esc(id)}" style="margin-top:10px"><fieldset class="starpick"><legend>Your rating</legend><div class="stars5" id="rv-rating">${[5, 4, 3, 2, 1].map(n => `<input type="radio" name="rvstar" id="rvs${n}" value="${n}"${(r?.rating || 5) === n ? ' checked' : ''}><label for="rvs${n}" title="${n} star${n > 1 ? 's' : ''}"><span class="sr">${n} star${n > 1 ? 's' : ''}</span>★</label>`).join('')}</div></fieldset><label>Your review (optional)<textarea id="rv-body" maxlength="1000">${esc(r?.body || '')}</textarea></label><div class="acts"><button class="gbtn solid">${r ? 'Save review' : 'Post review'}</button>${r ? '<button type="button" class="gbtn" data-revcancel>Cancel</button>' : ''}</div></form>`;
    const r0 = S.rate[id];
    let shown = list, hiddenN = 0;
    if (locked()) {
      let seen; try { seen = new Set(JSON.parse(localStorage.getItem('lux-seen-revs') || '[]')); } catch (e) { seen = new Set(); }
      const lim = S.settings.review_limit ?? 15;
      shown = list.filter(r => { if (seen.has(r.id) || r.author === me) return true; if (seen.size < lim) { seen.add(r.id); return true; } return false; });
      hiddenN = list.length - shown.length;
      try { localStorage.setItem('lux-seen-revs', JSON.stringify([...seen])); } catch (e) {}
    }
    const ups = S.updates[id] || [];
    el.innerHTML = `${ups.length ? `<h2 style="font-size:24px;margin:18px 0 4px">Updates from the business</h2>${ups.map(u => `<div class="rev"><span class="mut">${esc(new Date(u.created_at).toLocaleDateString())}</span><p>${esc(u.body)}</p></div>`).join('')}` : ''}<h2 style="font-size:24px;margin:18px 0 4px">Reviews</h2><p class="mut" style="margin:0">${r0 && r0.review_count ? `★ ${Number(r0.avg_rating).toFixed(1)} from ${r0.review_count} ${r0.review_count === 1 ? 'review' : 'reviews'}` : 'No reviews yet.'}</p>
    ${!S.user ? '<p class="note"><a href="#account">Log in or sign up</a> to write a review.</p>' : ownsListing && !S.admin ? '' : mine && !S.editRev ? '' : locked() && !mine ? '<p class="note">Writing reviews is a Premium perk. <a href="#premium">Go Premium</a>.</p>' : form(S.editRev ? mine : null)}
    ${shown.map(r => `<div class="rev"><div>${avatar(r.author, S.names[r.author])}<b>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</b> <span class="mut">${esc(S.names[r.author] || 'Member')} · ${esc(new Date(r.created_at).toLocaleDateString())}</span>${r.by_admin ? ' <span class="pill ownerpill">Owner of LUX</span>' : ''}</div>${r.body ? `<p>${esc(r.body)}</p>` : ''}
      ${r.reply ? `<div class="reply"><span class="mut">Reply from the business</span><p>${esc(r.reply)}</p></div>` : ''}
      ${ownsListing ? `<form class="replyf" data-rev="${esc(r.id)}"><textarea aria-label="Reply" maxlength="1000" placeholder="Write a public reply…">${esc(r.reply || '')}</textarea><button class="sbtn">${r.reply ? 'Update reply' : 'Reply'}</button></form>` : ''}
      <div class="acts">${r.author === me ? '<button class="sbtn" data-revedit>Edit</button><button class="sbtn danger" data-revdel="' + esc(r.id) + '">Delete</button>' : ''}${S.admin && r.author !== me ? '<button class="sbtn danger" data-revdel="' + esc(r.id) + '">Remove review</button>' : ''}${r.author !== me ? (S.reportedRev?.has(r.id) ? '<span class="mut">Reported</span>' : '<button class="linkbtn" data-revreport="' + esc(r.id) + '">Report review</button>') : ''}</div></div>`).join('')}
    ${hiddenN ? `<div class="empty">You've read your ${S.settings.review_limit ?? 15} free reviews. <a href="#premium">Go Premium</a> to read ${hiddenN} more ${hiddenN === 1 ? 'review' : 'reviews'} here.</div>` : ''}`;
  },
  alertsList: el => {
    if (!S.user) { el.innerHTML = ''; return; }
    if (locked()) { el.innerHTML = '<div class="empty">Alerts from your favorite places are a Premium perk. <a href="#premium">Go Premium</a>.</div>'; return; }
    const seen = alertsSeen();
    el.innerHTML = S.alerts.length ? S.alerts.map(a => { const l = S.L[a.listing_id]; return `<a class="mrow" style="text-decoration:none;color:inherit" href="#listing-${esc(a.listing_id)}"><div class="n"><b>${esc(l?.name || 'A favorite place')}</b><span class="mut" style="display:block">${esc(a.text)}</span><span class="mut">${esc(new Date(a.at).toLocaleString())}</span></div>${Date.parse(a.at) > seen ? '<span class="pill warn">New</span>' : ''}</a>`; }).join('')
      : `<div class="empty">${S.favs.size ? 'No news from your favorite places in the last 30 days.' : 'Save places to your favorites and their news shows up here.'}</div>`;
  },
  inbox: el => {
    if (!S.user) { el.innerHTML = ''; return; }
    el.innerHTML = S.convs.length ? S.convs.map(c => `<a class="mrow" style="text-decoration:none;color:inherit" href="#chat-${esc(c.id)}"><div class="n"><b>${esc(convTitle(c))}</b><span class="mut">${esc(new Date(c.last_at).toLocaleString())}${c.blocked_by ? ' · Blocked' : ''}</span></div>${isUnread(c) ? '<span class="pill warn">New</span>' : ''}</a>`).join('')
      : '<div class="empty">No messages yet. Open a listing and tap Message this business to start a conversation.</div>';
  },
  chat: el => {
    const c = S.chat;
    if (!c) { el.innerHTML = '<div class="empty">This conversation isn\'t available. <a href="#messages">Back to messages</a>.</div>'; return; }
    const me = S.user?.id; const part = me === c.visitor || me === c.business;
    const blockedByMe = c.blocked_by && c.blocked_by === me;
    el.innerHTML = `<a class="back" href="#messages">‹ Messages</a><h1 style="font-size:clamp(28px,5vw,40px)">${esc(convTitle(c))}</h1>
    ${S.L[c.listing_id] ? `<p class="mut" style="margin:0"><a href="#listing-${esc(c.listing_id)}">View listing</a></p>` : ''}
    <div class="thread" id="thread">${S.msgs.length ? S.msgs.map(m => `<div class="msg${m.sender === me ? ' me' : ''}">${m.sender !== me ? avatar(m.sender, S.names[m.sender]) : ''}<p>${esc(m.body)}</p><span>${m.sender === me ? 'You' : esc(S.names[m.sender] || (m.sender === c.business ? 'Business' : 'Visitor'))} · ${esc(new Date(m.created_at).toLocaleString())}</span></div>`).join('') : '<p class="mut">No messages yet. Say hello.</p>'}</div>
    ${!part ? '<p class="note">You are viewing this conversation as the site owner.</p>' : c.blocked_by ? `<div class="empty">${blockedByMe ? 'You blocked this conversation.' : 'This conversation is closed.'}</div>` : `<form class="sf" id="mf" style="margin-top:12px"><textarea id="m-body" aria-label="Message" maxlength="2000" rows="2" placeholder="Write a message…" style="flex:1;min-height:50px;padding:12px 16px;border-radius:18px;border:1px solid var(--r);background:#0d0809;color:var(--ink);font-size:16px;resize:vertical"></textarea><button aria-label="Send">→</button></form>`}
    ${part ? `<div class="acts" style="margin-top:12px">${blockedByMe ? '<button class="sbtn" data-block="off">Unblock</button>' : !c.blocked_by ? '<button class="sbtn danger" data-block="on">Block</button>' : ''}${S.reportedChat?.has(c.id) ? '<span class="mut">Reported</span>' : '<button class="sbtn" data-reportchat>Report</button>'}</div>` : ''}`;
    const th = $('#thread'); if (th) th.scrollTop = th.scrollHeight;
  },
  members: el => {
    el.innerHTML = S.members.length ? `<div class="scroll"><table class="stack" style="width:100%;border-collapse:collapse"><thead><tr><th align="left">Username</th><th align="left">Type</th><th align="left">City</th><th align="left">Email</th><th align="left">Phone</th><th align="left">Premium</th><th align="left">Access</th></tr></thead><tbody>${S.members.map(m => `<tr><td>${esc(m.username || '(no profile yet)')}${m.banned ? ' <span class="pill warn">Suspended</span>' : ''}</td><td>${esc(m.id === S.user?.id ? 'owner' : m.kind || '')}</td><td>${esc(m.city || '')}</td><td>${esc(m.email || '')}</td><td>${esc(m.phone || '')}</td><td>${m.username ? `<button class="sbtn" data-prem="${esc(m.id)}" data-on="${m.premium ? '0' : '1'}">${m.premium ? 'Premium: turn off' : 'Make Premium'}</button>` : ''}</td><td>${m.id === S.user?.id ? '' : S.banAsk && S.banAsk === m.id ? `<span>Suspend ${esc(m.username || m.email || 'this member')}? Their listings come down and they can't post.</span> <button class="sbtn danger" data-ban="${esc(m.id)}" data-on="1">Yes, suspend</button> <button class="sbtn" data-banno>Cancel</button>` : m.banned ? `<button class="sbtn" data-ban="${esc(m.id)}" data-on="0">Unsuspend</button>` : `<button class="sbtn danger" data-banask="${esc(m.id)}">Suspend</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No members yet.</div>';
  },
  settings: el => {
    el.innerHTML = `<form class="box" id="sf-admin"><label class="ck"><input type="checkbox" id="s-auto" ${S.settings.auto_publish ? 'checked' : ''}>New listings go live right away, marked Unverified</label>
    <label>Time I give myself to verify or deny (hours)<input id="s-hours" type="number" min="0" max="720" step="1" value="${esc(S.settings.grace_hours)}"></label>
    <label class="ck"><input type="checkbox" id="s-locks" ${S.settings.premium_locks ? 'checked' : ''}>Premium-only features on (messaging, writing reviews, reading more than the free reviews, alerts)</label>
    <label>Free reviews a visitor can read<input id="s-revlim" type="number" min="0" max="1000" value="${esc(S.settings.review_limit ?? 15)}"></label>
    <p class="mut" style="margin:0">Leave Premium-only features off until payments are connected, so nobody gets locked out before they can upgrade.</p>
    <p class="mut" style="margin:0">If you don't act in time, a listing stays live and Unverified until you do. Turn the switch off to keep every new listing hidden until you tap Verify. Owners' later edits go live right away.</p><div class="acts"><button class="gbtn solid">Save settings</button></div></form>`;
  }
};
const row = l => `<div class="mrow"><div class="n"><b>${esc(l.name || 'Untitled')}</b><span class="mut">${esc(place(l))}</span> <span class="pill${isLive(l) ? '' : ' warn'}">${esc(statusText(l))}</span>${l.status === 'rejected' && l.reject_reason ? `<span class="mut" style="display:block">Reason: ${esc(l.reject_reason)}</span>` : ''}</div>${S.del === l.id ? `<span>Delete this listing?</span><button class="sbtn danger" data-delyes="${esc(l.id)}">Yes, delete</button><button class="sbtn" data-delno>Keep it</button>` : `<a class="sbtn" style="display:inline-flex;align-items:center;text-decoration:none" href="#listing-${esc(l.id)}">View</a><button class="sbtn" data-edit="${esc(l.id)}">Edit</button>${S.user && l.owner === S.user.id ? `<button class="sbtn" data-post="${esc(l.id)}">Post an update</button>` : ''}${S.admin && l.status !== 'approved' ? `<button class="sbtn" data-approve="${esc(l.id)}">Verify</button>` : ''}${S.admin && l.status !== 'rejected' ? `<button class="sbtn danger" data-deny="${esc(l.id)}">Deny</button>` : ''}${S.admin ? `<button class="sbtn" data-hide="${esc(l.id)}">${l.hidden ? 'Unhide' : 'Hide'}</button>` : ''}<button class="sbtn danger" data-del="${esc(l.id)}">Delete</button>`}${S.postFor === l.id ? `<form class="replyf" id="upf" data-id="${esc(l.id)}" style="flex-basis:100%"><textarea aria-label="Update" maxlength="500" placeholder="Share news, like new hours, a special or a move. Fans who saved you get an alert."></textarea><button class="sbtn">Post</button></form>` : ''}</div>`;
// Fill every live region; regions that appear inside another (like reviews in a listing) get filled on the next pass.
const refresh = () => { const done = new Set(); for (let pass = 0; pass < 4; pass++) { const els = [...document.querySelectorAll('[data-r]')].filter(el => !done.has(el)); if (!els.length) break; els.forEach(el => { done.add(el); if (el.isConnected) fills[el.dataset.r]?.(el); }); } };

async function loadReviews(id) {
  const r = await sb.from('reviews').select('*').eq('listing_id', id).order('created_at', { ascending: false }).limit(200);
  S.revs[id] = r.data || [];
  const ids = [...new Set(S.revs[id].map(x => x.author).filter(a => !S.names[a]))];
  if (ids.length) { const p = await sb.from('public_profiles').select('id,username,avatar_path').in('id', ids); (p.data || []).forEach(x => { S.names[x.id] = x.username; S.avatars[x.id] = x.avatar_path; }); }
  const u = await sb.from('listing_updates').select('id,body,created_at').eq('listing_id', id).order('created_at', { ascending: false }).limit(5);
  S.updates[id] = u.data || [];
}
const avatar = (id, name) => S.avatars[id] ? `<img class="av" src="${esc(pub('avatars', S.avatars[id]))}" alt="">` : `<span class="av" aria-hidden="true">${esc(String(name || '?').slice(0, 1).toUpperCase())}</span>`;

// ---------- Alerts from favorite places ----------
// Built from updates businesses post and listing changes, for places on your favorites list.
const seenKey = () => 'lux-alerts-seen-' + (S.user?.id || '');
const alertsSeen = () => { try { return Date.parse(localStorage.getItem(seenKey()) || '') || 0; } catch (e) { return 0; } };
async function loadAlerts() {
  S.alerts = [];
  if (!sb || !S.user || locked() || !S.favs.size) return bell();
  const ids = [...S.favs].filter(id => S.L[id]);
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const u = ids.length ? await sb.from('listing_updates').select('id,listing_id,body,created_at').in('listing_id', ids).gte('created_at', since).order('created_at', { ascending: false }).limit(50) : { data: [] };
  const items = (u.data || []).map(x => ({ id: 'u' + x.id, listing_id: x.listing_id, text: x.body, at: x.created_at, kind: 'update' }));
  ids.forEach(id => { const l = S.L[id]; if (l.updated_at && Date.parse(l.updated_at) > Date.parse(since) && Date.parse(l.updated_at) > Date.parse(l.created_at || 0) + 60000) items.push({ id: 'c' + id + l.updated_at, listing_id: id, text: 'Changed its listing details.', at: l.updated_at, kind: 'change' }); });
  // New reviews and business replies on favorite places (not your own reviews).
  if (ids.length) {
    const [nr, rp] = await Promise.all([
      sb.from('reviews').select('id,listing_id,author,rating,created_at').in('listing_id', ids).gte('created_at', since).neq('author', S.user.id).order('created_at', { ascending: false }).limit(50),
      sb.from('reviews').select('id,listing_id,reply_at').in('listing_id', ids).gte('reply_at', since).not('reply', 'is', null).order('reply_at', { ascending: false }).limit(50)
    ]);
    (nr.data || []).forEach(x => items.push({ id: 'r' + x.id, listing_id: x.listing_id, text: 'New ' + x.rating + '-star review.', at: x.created_at, kind: 'review' }));
    (rp.data || []).forEach(x => items.push({ id: 'p' + x.id + x.reply_at, listing_id: x.listing_id, text: 'The business replied to a review.', at: x.reply_at, kind: 'reply' }));
  }
  S.alerts = items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 50);
  bell();
}
function bell() {
  const b = $('#bell'); if (!b) return;
  b.hidden = !S.user;
  const n = S.alerts.filter(a => Date.parse(a.at) > alertsSeen()).length;
  const c = b.querySelector('.badge'); if (c) { c.hidden = !n; c.textContent = n > 9 ? '9+' : String(n); }
  b.setAttribute('aria-label', n ? n + ' new alerts' : 'Alerts');
}

// ---------- Messages ----------
const myRead = c => S.user && c.visitor === S.user.id ? c.visitor_read_at : c.business_read_at;
const isUnread = c => S.user && c.last_sender && c.last_sender !== S.user.id && Date.parse(myRead(c)) < Date.parse(c.last_at);
const otherId = c => S.user && c.visitor === S.user.id ? c.business : c.visitor;
const convTitle = c => { const l = S.L[c.listing_id]; const mineSide = S.user && c.business === S.user.id; const who = S.names[otherId(c)] || (mineSide ? 'A visitor' : 'The business'); return mineSide ? who + ' about ' + (l?.name || 'your listing') : (l?.name || 'A listing'); };
async function loadConvs() {
  if (!sb || !S.user) { S.convs = []; return badge(); }
  const r = await sb.from('conversations').select('*').order('last_at', { ascending: false }).limit(100);
  if (r.error) return;
  S.convs = (r.data || []).filter(c => S.admin ? (c.visitor === S.user.id || c.business === S.user.id) : true);
  const ids = [...new Set(S.convs.map(otherId).filter(id => id && !S.names[id]))];
  if (ids.length) { const p = await sb.from('public_profiles').select('id,username').in('id', ids); (p.data || []).forEach(x => S.names[x.id] = x.username); }
  badge();
}
function badge() {
  const n = (S.convs || []).filter(isUnread).length;
  const a = document.querySelector('nav.bn a[data-n="messages"]'); if (!a) return;
  let b = a.querySelector('.badge'); if (!n) { b?.remove(); return; }
  if (!b) { b = document.createElement('span'); b.className = 'badge'; a.append(b); }
  b.textContent = n > 9 ? '9+' : String(n); b.setAttribute('aria-label', n + ' unread');
}
async function loadChat(id) {
  const c = await sb.from('conversations').select('*').eq('id', id).maybeSingle();
  if (!c.data) { S.chat = null; S.msgs = []; return; }
  S.chat = c.data;
  const m = await sb.from('messages').select('id,sender,body,created_at').eq('conversation_id', id).order('created_at', { ascending: true }).limit(500);
  S.msgs = m.data || [];
  const o = otherId(S.chat); if (o && !S.names[o]) { const p = await sb.from('public_profiles').select('id,username,avatar_path').eq('id', o).maybeSingle(); if (p.data) { S.names[o] = p.data.username; S.avatars[o] = p.data.avatar_path; } }
  if (S.user && (S.chat.visitor === S.user.id || S.chat.business === S.user.id) && isUnread(S.chat)) {
    const col = S.chat.visitor === S.user.id ? 'visitor_read_at' : 'business_read_at';
    await sb.from('conversations').update({ [col]: new Date().toISOString() }).eq('id', id);
    await loadConvs();
  }
}
async function startChat(listingId) {
  if (!S.user) { toast('Sign up or log in to message a business.'); S.acctTab = 'signup'; return go('account'); }
  if (locked()) { toast('Messaging is for Premium members.'); return go('premium'); }
  let c = await sb.from('conversations').select('id').eq('listing_id', listingId).eq('visitor', S.user.id).maybeSingle();
  if (!c.data) { const ins = await sb.from('conversations').insert({ listing_id: listingId }).select('id').single(); if (ins.error) return toast(friendly(ins.error)); c = ins; }
  go('chat-' + c.data.id);
}

// ---------- Maps (Leaflet + OpenStreetMap) ----------
// Approximate city centers, used to frame the map.
const CITY_LL = { 'Los Angeles': [34.0522, -118.2437], 'San Diego': [32.7157, -117.1611], 'Las Vegas': [36.1699, -115.1398], 'East LA': [34.0239, -118.1720], 'Glendale': [34.1425, -118.2551], 'Monterey Park': [34.0625, -118.1228], 'Montebello': [34.0165, -118.1138] };
// Free OpenStreetMap tiles, turned into a dark blue tracker look by a CSS filter in style.css.
const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
// Tiles drawn at twice their size (512 px from the next zoom out), so street names on the map read bigger.
const tiles = m => {
  const o = { maxZoom: 19 }; // tiles at their own size, so letters stay sharp on phone screens
  const t = window.L.tileLayer(TILE, { ...o, attribution: ATTR }).addTo(m);
  // Same tiles again on top, cut down to just the place names and blended in as white, so names read clearly over the blue.
  if (!m.getPane('names')) { const p = m.createPane('names'); p.style.zIndex = 210; p.style.pointerEvents = 'none'; }
  window.L.tileLayer(TILE, { ...o, pane: 'names' }).addTo(m);
  return t;
};
const pinIcon = cls => window.L.divIcon({ className: 'pinicon ' + (cls || ''), html: '<i></i>', iconSize: [22, 22], iconAnchor: [11, 11] });
const youIcon = () => window.L.divIcon({ className: 'youicon', html: '<i></i><b>YOU</b>', iconSize: [24, 24], iconAnchor: [12, 12] });
const hudItems = () => S.near ? nearby() : list().filter(l => l.lat != null && l.lng != null).map(l => ({ l, d: null }));
const RADII = [0.5, 1, 5, 10, 25];
// Ring sizes for the slider: quarter miles up to 1 mile, then whole miles up to 25.
const STEPS = [0.25, 0.5, 0.75, ...Array.from({ length: 25 }, (_, i) => i + 1)];
const fmtMi = r => r + ' mi';
const stepIdx = r => { let b = 0; STEPS.forEach((v, i) => { if (Math.abs(v - r) < Math.abs(STEPS[b] - r)) b = i; }); return b; };
// Spots up to 30% past the ring also show, after the ones inside it, marked as just outside.
const nearby = () => list().filter(l => l.lat != null && l.lng != null).map(l => ({ l, d: miles(S.near, l) })).filter(x => x.d <= S.radius * 1.3).map(x => ({ ...x, out: x.d > S.radius })).sort((x, y) => x.d - y.d);
const miles = (a, l) => { const R = 3958.8, r = x => x * Math.PI / 180; const dLat = r(l.lat - a.lat), dLng = r(l.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(l.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
function dropMaps() { if (S.dmap) { S.dmap.remove(); S.dmap = null; } if (S.map) { S.map.remove(); S.map = null; S.layer = null; } if (S.fmap) { S.fmap.remove(); S.fmap = null; S.fpin = null; } }
function initMap() {
  const el = $('#lmap'); if (!el) return;
  if (!window.L) { el.innerHTML = '<div class="empty">The map couldn\'t load. Check your connection and refresh.</div>'; return; }
  S.map = window.L.map(el, { scrollWheelZoom: false }).setView([34.05, -118.0], 8);
  tiles(S.map);
  S.layer = window.L.layerGroup().addTo(S.map);
  el.insertAdjacentHTML('beforeend', '<div class="hudgrid" aria-hidden="true"></div><div class="hudhdr" aria-hidden="true"><span>LUX · MAP SCAN</span><span>' + (S.near ? 'TRACKING' : 'LIVE') + '</span></div>');
  S.resize = false;
  ringButton(S.map);
  pinchRing(el);
  drawMarkers(true);
}
// "Resize circle" button, right under the + and - zoom buttons. Shown only with Near me on.
function ringButton(m) {
  const Ctl = window.L.Control.extend({ options: { position: 'topleft' }, onAdd() {
    const d = window.L.DomUtil.create('div', 'leaflet-bar ringbtnbar');
    d.innerHTML = '<a href="#" role="button" class="ringbtn" title="Resize circle" aria-label="Resize circle" aria-pressed="false">◎</a>';
    window.L.DomEvent.disableClickPropagation(d);
    d.firstChild.addEventListener('click', e => { e.preventDefault(); setResize(!S.resize, m); });
    return d;
  } });
  return new Ctl().addTo(m);
}
function setResize(on, m = S.map) {
  S.resize = !!on && !!S.near; if (!m) return;
  const b = m.getContainer().querySelector('.ringbtn'); if (b) b.setAttribute('aria-pressed', String(S.resize));
  m.getContainer().classList.toggle('resizing', S.resize);
  ['touchZoom', 'dragging', 'doubleClickZoom'].forEach(k => m[k] && m[k][S.resize ? 'disable' : 'enable']());
  if (S.resize) toast('Pinch the map to make the circle bigger or smaller. Tap ◎ again when you\'re done.');
}
// Two-finger pinch resizes the Near me circle while the resize button is on.
function pinchRing(el, ring = () => S.ring, done = () => { drawMarkers(false); const nl = $('[data-r="near"]'); if (nl) fills.near(nl); }) {
  let d0 = 0, r0 = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener('touchstart', e => { if (S.resize && e.touches.length === 2) { d0 = dist(e.touches); r0 = S.radius; e.preventDefault(); } }, { passive: false });
  el.addEventListener('touchmove', e => {
    if (!S.resize) return; e.preventDefault();
    if (e.touches.length !== 2 || !d0) return;
    const r = STEPS[stepIdx(Math.min(25, Math.max(0.25, r0 * dist(e.touches) / d0)))];
    if (r !== S.radius) { S.radius = r; const c = ring(); if (c) c.setRadius(r * 1609.34); syncRing(); }
  }, { passive: false });
  el.addEventListener('touchend', e => { if (S.resize && d0 && e.touches.length < 2) { d0 = 0; done(); } });
  ['gesturestart', 'gesturechange'].forEach(t => el.addEventListener(t, e => { if (S.resize) e.preventDefault(); }, { passive: false }));
}
function drawMarkers(fit) {
  if (!S.map || !S.layer) return;
  const L = window.L; S.layer.clearLayers(); const pts = []; S.ring = null;
  S.map.getContainer().classList.toggle('neron', !!S.near);
  Object.entries(CITY_LL).forEach(([c, ll]) => {
    const n = list().filter(l => inCity(l, c)).length;
    const m = L.marker(ll, { icon: pinIcon('city'), title: c, keyboard: true }).addTo(S.layer);
    m.bindTooltip(c + ' · ' + n, { direction: 'top', className: 'hudtag city', offset: [0, -10] });
    const div = document.createElement('div'); const a = document.createElement('a'); a.href = '#city-' + slug(c); a.textContent = c; const sp = document.createElement('span'); sp.textContent = ' · ' + n + (n === 1 ? ' listing' : ' listings'); div.append(a, sp); m.bindPopup(div); pts.push(ll);
  });
  const shown = hudItems(); let sel = null;
  shown.forEach(({ l, d }) => {
    const on = S.sel === l.id; if (on) sel = { l, d };
    const m = L.marker([l.lat, l.lng], { icon: pinIcon(on ? 'sel' : ''), title: l.name, keyboard: true, zIndexOffset: on ? 1000 : 0 }).addTo(S.layer);
    m.bindTooltip(`<a class="taglink" href="#listing-${esc(l.id)}">${esc(l.name)}${d != null ? ' · ' + d.toFixed(1) + ' mi' : ''} <span aria-hidden="true">›</span></a>`, { direction: 'top', className: 'hudtag', offset: [0, -12], permanent: on, interactive: true });
    m.on('click', () => selectPin(l.id));
  });
  if (S.near) {
    const me = [S.near.lat, S.near.lng];
    L.marker(me, { icon: youIcon(), title: 'You are here', zIndexOffset: 2000, interactive: false }).addTo(S.layer);
    const c = S.ring = L.circle(me, { radius: S.radius * 1609.34, color: '#5ee7ff', weight: 1, dashArray: '4 6', fillOpacity: 0.04, interactive: false }).addTo(S.layer);
    // Drag handle on the ring's edge: resizes the ring by touch, in step with the slider.
    const edge = [me[0], me[1] + S.radius / (69.172 * Math.cos(me[0] * Math.PI / 180))];
    const hd = L.marker(edge, { icon: L.divIcon({ className: 'ringhandle', html: '<i>↔</i>', iconSize: [34, 34], iconAnchor: [17, 17] }), draggable: true, zIndexOffset: 3000, title: 'Drag to resize the ring', keyboard: false }).addTo(S.layer);
    hd.on('drag', ev => { const p = ev.target.getLatLng(); const r = STEPS[stepIdx(Math.min(25, Math.max(0.25, miles(S.near, { lat: p.lat, lng: p.lng }))))]; if (r !== S.radius) { S.radius = r; c.setRadius(r * 1609.34); syncRing(); } });
    hd.on('dragend', () => { drawMarkers(false); const nl = $('[data-r="near"]'); if (nl) fills.near(nl); });
    if (sel) {
      const t = [sel.l.lat, sel.l.lng], dy = t[0] - me[0], dx = t[1] - me[1], len = Math.hypot(dx, dy) || 1e-9, w = len * 0.09, px = -dy / len * w, py = dx / len * w;
      L.polygon([me, [t[0] + py, t[1] + px], [t[0] - py, t[1] - px]], { className: 'cone', stroke: false, fillColor: '#ff2b3a', fillOpacity: 0.05, interactive: false }).addTo(S.layer);
      L.polyline([me, t], { className: 'trace', color: '#ff3344', weight: 2.5, opacity: 0.5, lineCap: 'butt', interactive: false }).addTo(S.layer);
      L.circleMarker(t, { className: 'tring', radius: 17, color: '#9fe6ff', weight: 1.5, fill: false, interactive: false }).addTo(S.layer);
      L.tooltip({ permanent: true, direction: 'center', className: 'beamtag', interactive: false }).setLatLng([(me[0] + t[0]) / 2, (me[1] + t[1]) / 2]).setContent(sel.d.toFixed(1) + ' MI').addTo(S.layer);
      S.map.fitBounds([me, t], { padding: [70, 70], maxZoom: 16 });
    } else S.map.fitBounds(c.getBounds(), { padding: [16, 16] });
  }
  if (fit && !S.near) S.map.fitBounds(pts, { padding: [24, 24] });
}
function syncRing() {
  const v = $('#ringval'); if (v) v.textContent = fmtMi(S.radius);
  const r = $('#ring'); if (r) r.value = stepIdx(S.radius);
  document.querySelectorAll('[data-radius]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.radius === S.radius)));
  const h = $('[data-r="hudlist"]'); if (h) fills.hudlist(h);
}
function selectPin(id) {
  S.sel = id; drawMarkers(false);
  const l = S.L[id]; if (l && S.map && !S.near) S.map.setView([l.lat, l.lng], Math.max(S.map.getZoom(), 14));
  const el = $('[data-r="hudlist"]'); if (el) fills.hudlist(el);
}
// Keeps YOU and the ring on the person's live spot while Near me is on. Stays on the device; nothing is sent or saved.
function followMe() {
  if (S.watch != null || !navigator.geolocation.watchPosition) return;
  S.watch = navigator.geolocation.watchPosition(p => {
    if (!S.near) return;
    const n = { lat: p.coords.latitude, lng: p.coords.longitude };
    if (miles(S.near, n) < 0.03) return; // ignore GPS jitter (about 50 m)
    S.near = n;
    if (S.dmap) drawDetail(false);
    if (S.route === 'map' && S.map) { drawMarkers(false); const h = $('[data-r="hudlist"]'); if (h) fills.hudlist(h); const nl = $('[data-r="near"]'); if (nl) fills.near(nl); }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
}
function nearMe() {
  if (!navigator.geolocation) return toast('This browser can\'t share your location. Search by city or ZIP instead.');
  toast('Finding listings near you…');
  navigator.geolocation.getCurrentPosition(p => {
    S.near = { lat: p.coords.latitude, lng: p.coords.longitude };
    followMe();
    if (S.route !== 'map') return go('map');
    refresh();
  }, () => {
    if (S.route === 'map') return toast('Location is off, so the map shows every pinned listing instead.');
    toast('Location is off, so search by city or ZIP instead.');
    if (S.route !== 'home') go('home'); setTimeout(() => $('#q')?.focus(), 50);
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
}
// Address to map pin, with OpenStreetMap's free Nominatim service (one look-up per save).
async function geocode(q) {
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&q=' + encodeURIComponent(q), { headers: { 'Accept': 'application/json' } });
    if (!r.ok) return null; const j = await r.json();
    return j[0] ? { lat: +j[0].lat, lng: +j[0].lon } : null;
  } catch (e) { return null; }
}
const addrQuery = () => [$('#m-addr').value, $('#m-city').value, STATE[$('#m-city').value.trim()] || 'CA', $('#m-zip').value].map(x => String(x || '').trim()).filter(Boolean).join(', ');
function setPin(ll, moved) {
  $('#m-lat').value = ll ? ll.lat.toFixed(6) : ''; $('#m-lng').value = ll ? ll.lng.toFixed(6) : '';
  if (moved !== undefined) S.pinMoved = moved;
  if (!S.fmap) return;
  if (ll) { if (S.fpin) S.fpin.setLatLng([ll.lat, ll.lng]); else { S.fpin = window.L.marker([ll.lat, ll.lng], { draggable: true, icon: pinIcon() }).addTo(S.fmap); S.fpin.on('dragend', () => { const p = S.fpin.getLatLng(); setPin({ lat: p.lat, lng: p.lng }, true); $('#pinnote').textContent = 'Pin moved. Save to keep this spot.'; }); } S.fmap.setView([ll.lat, ll.lng], 16); }
  else if (S.fpin) { S.fpin.remove(); S.fpin = null; }
}
// The listing's small map: same tracker look and tools as the big map.
function initDetailMap(l) {
  if (S.dmap) { S.dmap.remove(); S.dmap = null; }
  const el = $('#dmap'); if (!el || !window.L) { if (el) el.hidden = true; return; }
  S.dmap = window.L.map(el, { scrollWheelZoom: false, dragging: !window.L.Browser?.mobile }).setView([l.lat, l.lng], 15);
  tiles(S.dmap); S.dl = l; S.resize = false;
  S.dlayer = window.L.layerGroup().addTo(S.dmap);
  el.insertAdjacentHTML('beforeend', '<div class="hudgrid" aria-hidden="true"></div><div class="hudhdr" aria-hidden="true"><span>LUX · TARGET</span><span class="dstate">' + (S.near ? 'TRACKING' : 'LIVE') + '</span></div>');
  ringButton(S.dmap);
  const Loc = window.L.Control.extend({ options: { position: 'topleft' }, onAdd() {
    const d = window.L.DomUtil.create('div', 'leaflet-bar locbtnbar');
    d.innerHTML = '<a href="#" role="button" class="locbtn" title="Show me on the map" aria-label="Show me on the map">⌖</a>';
    window.L.DomEvent.disableClickPropagation(d);
    d.firstChild.addEventListener('click', e => { e.preventDefault(); locateHere(); });
    return d;
  } });
  new Loc().addTo(S.dmap);
  pinchRing(el, () => S.dring, () => drawDetail(false));
  drawDetail(true);
}
function drawDetail(fit) {
  const m0 = S.dmap, l = S.dl; if (!m0 || !S.dlayer || !l) return;
  const L = window.L; S.dlayer.clearLayers(); S.dring = null;
  m0.getContainer().classList.toggle('neron', !!S.near);
  const st = m0.getContainer().querySelector('.dstate'); if (st) st.textContent = S.near ? 'TRACKING' : 'LIVE';
  const t = [l.lat, l.lng];
  const m = L.marker(t, { icon: pinIcon('sel'), title: l.name }).addTo(S.dlayer);
  m.bindTooltip(esc(l.name) + (S.near ? ' · ' + miles(S.near, l).toFixed(1) + ' mi away' : ''), { permanent: true, direction: 'top', className: 'hudtag', offset: [0, -12] }).on('click', () => m.openTooltip());
  if (!S.near) { if (fit) m0.setView(t, 15); return; }
  const me = [S.near.lat, S.near.lng], d = miles(S.near, l);
  L.marker(me, { icon: youIcon(), title: 'You are here', zIndexOffset: 2000, interactive: false }).addTo(S.dlayer);
  const c = S.dring = L.circle(me, { radius: S.radius * 1609.34, color: '#5ee7ff', weight: 1, dashArray: '4 6', fillOpacity: 0.04, interactive: false }).addTo(S.dlayer);
  const edge = [me[0], me[1] + S.radius / (69.172 * Math.cos(me[0] * Math.PI / 180))];
  const hd = L.marker(edge, { icon: L.divIcon({ className: 'ringhandle', html: '<i>↔</i>', iconSize: [34, 34], iconAnchor: [17, 17] }), draggable: true, zIndexOffset: 3000, title: 'Drag to resize the ring', keyboard: false }).addTo(S.dlayer);
  hd.on('drag', ev => { const p = ev.target.getLatLng(); const r = STEPS[stepIdx(Math.min(25, Math.max(0.25, miles(S.near, { lat: p.lat, lng: p.lng }))))]; if (r !== S.radius) { S.radius = r; c.setRadius(r * 1609.34); } });
  hd.on('dragend', () => drawDetail(false));
  const dy = t[0] - me[0], dx = t[1] - me[1], len = Math.hypot(dx, dy) || 1e-9, w = len * 0.09, px = -dy / len * w, py = dx / len * w;
  L.polygon([me, [t[0] + py, t[1] + px], [t[0] - py, t[1] - px]], { className: 'cone', stroke: false, fillColor: '#ff2b3a', fillOpacity: 0.05, interactive: false }).addTo(S.dlayer);
  L.polyline([me, t], { className: 'trace', color: '#ff3344', weight: 2.5, opacity: 0.5, lineCap: 'butt', interactive: false }).addTo(S.dlayer);
  L.circleMarker(t, { className: 'tring', radius: 17, color: '#9fe6ff', weight: 1.5, fill: false, interactive: false }).addTo(S.dlayer);
  L.tooltip({ permanent: true, direction: 'center', className: 'beamtag', interactive: false }).setLatLng([(me[0] + t[0]) / 2, (me[1] + t[1]) / 2]).setContent(d.toFixed(1) + ' MI').addTo(S.dlayer);
  if (fit) m0.fitBounds([me, t], { padding: [40, 40], maxZoom: 16 });
}
// Finds the visitor's spot for the small map without leaving the listing. Stays on the device.
function locateHere() {
  if (!navigator.geolocation) return toast('This browser can\'t share your location.');
  toast('Finding you…');
  navigator.geolocation.getCurrentPosition(p => {
    S.near = { lat: p.coords.latitude, lng: p.coords.longitude }; followMe(); drawDetail(true);
  }, () => toast('Location is off, so the map shows just this place.'), { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
}
function initFormMap(l) {
  const el = $('#fmap'); if (!el) return;
  if (!window.L) { el.hidden = true; return; }
  S.fmap = window.L.map(el, { scrollWheelZoom: false }).setView(CITY_LL[l?.city] || [34.05, -118.2], l?.lat != null ? 16 : 10);
  tiles(S.fmap);
  S.fmap.on('click', e => { setPin({ lat: e.latlng.lat, lng: e.latlng.lng }, true); $('#pinnote').textContent = 'Pin placed. Save to keep this spot.'; });
  setPin(l?.lat != null ? { lat: l.lat, lng: l.lng } : null, false);
}

// ---------- Pages ----------
const heroSky = `<svg class="sky" viewBox="0 0 400 140" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><radialGradient id="moon"><stop offset="0" stop-color="#e3343c" stop-opacity=".55"/><stop offset="1" stop-color="#e3343c" stop-opacity="0"/></radialGradient></defs><circle cx="320" cy="44" r="60" fill="url(#moon)"/><circle cx="320" cy="44" r="20" fill="#e3343c"/><path d="M0 140V96h18V74h14v22h12V60h16v36h14V80h20v26h18V70h10v-24h8v24h10v36h20V88h14l10-44 10 44h16V76h22v30h18V58h6v48h40V58h6v48h22V84h18v22h16V90h20v50z" fill="#3a1620"/><path d="M0 140v-26h22v-12h18v14h20V98h14v30h26v-18h24v20h30v-24h12v24h40v-14h22v18h26v-30h10v30h34v-16h22v18h20v18z" fill="#12090b"/><g fill="#ffb45c" opacity=".7"><rect x="64" y="66" width="3" height="4"/><rect x="134" y="76" width="3" height="4"/><rect x="236" y="66" width="3" height="4"/><rect x="290" y="92" width="3" height="4"/><rect x="104" y="86" width="3" height="4"/></g></svg>`;
const chips = (sel, opts) => `<div class="chips" role="group" aria-label="Filter">${['', ...opts].map(o => `<button class="chip" data-${sel}="${esc(o)}" aria-pressed="${(sel === 'cat' ? S.cat : S.lcity) === o}">${o ? esc(o) : 'All'}</button>`).join('')}</div>`;
const foot = '<div class="foot"><p style="margin:0">Licensed therapeutic services only. Reviews are from signed-in members.</p><div class="flinks"><a href="#my-listings">List your business</a><a href="#terms">Terms</a><a href="#privacy">Privacy</a></div></div>';
const wrapPage = (title, body) => `<div class="wrap page"><h1>${title}</h1>${body}${foot}</div>`;
const needLogin = what => `<div class="empty">Log in or create a free account to ${what}. <a href="#account">Go to log in</a>.</div>`;
const F = ['name', 'cat', 'city', 'area', 'zip', 'addr', 'phone', 'hours', 'about'];
const HOURS_DEFAULT = '8 a.m. to 12 a.m.';
const form = () => `<form class="ed" id="ef" novalidate><h2 class="w" id="eft" style="font-size:26px">Add your business</h2>
  <p class="w mut" style="margin:0">A new listing shows as Unverified until the LUX team checks it. Changes you make later go live right away.</p>
  <label class="w">Business name<input id="m-name" required maxlength="80"></label>
  <label>Category<select id="m-cat">${CATS.map(c => `<option>${c}</option>`).join('')}</select></label>
  <label>City<input id="m-city" list="m-cities" required maxlength="60"></label><datalist id="m-cities">${cityNames().map(c => `<option value="${esc(c)}">`).join('')}</datalist>
  <label>Area or neighborhood<input id="m-area" maxlength="60"></label>
  <label>ZIP<input id="m-zip" inputmode="numeric" maxlength="10"></label>
  <label class="w">Street address<input id="m-addr" maxlength="120"></label>
  <label>Phone<input id="m-phone" type="tel" maxlength="30"></label>
  <label>Hours<input id="m-hours" maxlength="100"></label>
  <label class="w">About your business<textarea id="m-about" maxlength="1500"></textarea></label>
  <fieldset class="w" style="border:0;padding:0;margin:0"><legend class="mut" style="font-size:14px;margin-bottom:6px">Parking</legend><div class="paygrid"><label class="ck"><input type="radio" name="m-park" value="yes">Yes</label><label class="ck"><input type="radio" name="m-park" value="no">No</label></div></fieldset>
  <fieldset class="w" style="border:0;padding:0;margin:0"><legend class="mut" style="font-size:14px;margin-bottom:6px">Payments accepted</legend><div class="paygrid">${PAYS.map((p, i) => `<label class="ck"><input type="checkbox" class="m-pay" value="${esc(p)}">${esc(p)}</label>`).join('')}</div></fieldset>
  <div class="w"><div class="acts" style="margin:0 0 8px"><button type="button" class="gbtn" data-findpin>Find address on map</button></div><div id="fmap" class="lmap small" aria-label="Map pin for this listing"></div><p class="mut" id="pinnote" style="margin:6px 0 0">We place the pin from the address when you save. Drag it if it's in the wrong spot.</p><label style="margin-top:8px">Or paste map coordinates (optional)<input id="m-ll" inputmode="decimal" maxlength="60" placeholder="34.104665, -118.258067"></label><input type="hidden" id="m-lat"><input type="hidden" id="m-lng"></div>
  <label class="w">Banner picture (JPEG, PNG or WebP)<input id="m-banner" type="file" accept="image/jpeg,image/png,image/webp,image/*"></label>
  <img class="w bprev" id="m-prev" alt="Banner preview" hidden>
  <label class="w">More photos, up to 3 (your place, rooms or team)<input id="m-photos" type="file" multiple accept="image/jpeg,image/png,image/webp,image/*"></label>
  <p class="w mut" style="margin:-4px 0 0;font-size:13px">Photos show in Discover and on your listing. No nudity or sexual content, as the Terms say. Choosing new photos replaces the old ones.</p>
  <div class="w pprev" id="m-pprev"></div>
  <label class="ck w" id="m-nophotos-l" hidden><input type="checkbox" id="m-nophotos">Remove my extra photos</label>
  <label class="ck w"><input type="checkbox" id="m-lic">This business offers licensed therapeutic services</label>
  <div class="w acts"><button class="gbtn solid" id="m-save">Submit listing</button><button type="button" class="gbtn" id="m-new">Clear form</button></div></form>`;

const views = {
  home: () => `<section class="hero"><div data-r="hero"></div>
    <div class="wrap"><div class="hin"><span class="tagl">DISCOVER • EXPLORE • CONNECT</span><h1>The ultimate directory</h1><span class="sub">FIND THE BEST IN YOUR CITY</span>
    <form class="sf" id="sf" role="search"><input id="q" aria-label="City, area or ZIP" placeholder="Search by city, area or ZIP…" autocomplete="off" enterkeyhint="search"><button aria-label="Search">→</button></form><div class="acts" style="margin-top:2px"><button class="gbtn" data-nearme>Near me</button></div><div id="herocredit"></div></div></div></section>
    <div class="wrap"><section class="blk"><div class="hd"><h2>EXPLORE CITIES</h2><a href="#cities">View all ›</a></div><div class="cities" data-r="cities"></div></section>
    <section class="blk" hidden><div class="hd"><h2>DISCOVER</h2><a href="#listings">View all ›</a></div><div class="cities disc" data-r="discover"></div></section>
    <section class="blk"><div class="hd"><h2>FEATURED LISTINGS</h2><a href="#listings">View all ›</a></div><div data-r="featured"></div></section>
    <div class="prem"><div><strong>OWN A SPA?</strong><span class="mut">Add your business, banner picture and details for free.</span></div><a class="gbtn" href="#my-listings">List your business →</a></div>
    <div class="prem"><svg width="58" height="48" viewBox="0 0 58 48" aria-hidden="true" style="flex:none"><path d="M10 37L5 16l14 11L29 6l10 21 14-11-5 21z" fill="#5c0b12" stroke="#ff3b45" stroke-width="1.6" stroke-linejoin="round"/><path d="M11 41q18-4 36 0" fill="none" stroke="#ff3b45" stroke-width="3" stroke-linecap="round"/><g fill="#ff7a7f"><circle cx="5" cy="15" r="2.5"/><circle cx="29" cy="4.5" r="3"/><circle cx="53" cy="15" r="2.5"/></g></svg><div><strong>GO PREMIUM</strong><span class="mut">Priority booking and member rates.</span></div><a class="gbtn" href="#premium">Upgrade now →</a></div>${foot}</div>`,
  cities: () => wrapPage('All cities', '<p class="mut">Pick a city to see its listings.</p><div data-r="citygrid" style="margin-top:18px"></div>'),
  city: c => `<div class="wrap page"><a class="back" href="#cities">‹ All cities</a><div data-r="cityhead" data-c="${esc(c)}"></div><h1>${esc(c)}</h1>${chips('cat', CATS)}<div data-r="city" data-c="${esc(c)}"></div>${foot}</div>`,
  listings: () => wrapPage('All listings', chips('lcity', cityNames()) + chips('cat', CATS) + '<div data-r="all"></div>'),
  results: () => wrapPage('Search', `<form class="sf" id="sf2" role="search" style="max-width:640px"><input id="q2" aria-label="City, area or ZIP" placeholder="Search by city, area or ZIP…" autocomplete="off" value="${esc(S.q)}"><button aria-label="Search">→</button></form><p class="mut" id="rc" style="min-height:1.5em"></p><div data-r="results"></div>`),
  alerts: () => wrapPage('Alerts', S.user ? '<p class="mut">News from the places on your favorites list: updates they post and changes to their listing.</p><div data-r="alertsList"></div>' : needLogin('get alerts from your favorite places')),
  favorites: () => wrapPage('Favorites', `<p class="mut">${S.user ? 'Saved to your account, so they follow you to any device.' : 'Saved on this device. <a href="#account">Create a free account</a> to keep them on all your devices.'} Up to ${FAV_MAX} places.</p><div data-r="favs" style="margin-top:14px"></div>`),
  listing: id => `<div class="wrap page"><div data-r="detail" data-id="${esc(id)}"></div>${foot}</div>`,
  map: () => wrapPage('Map', `<div class="acts" style="margin:6px 0 12px"><button class="gbtn solid" data-nearme>Near me</button><a class="gbtn" href="#cities">Browse cities</a></div><p class="mut" style="margin:0 0 10px">Tap Near me to see the closest listings. Your location stays on your device and isn't saved.</p><div class="hud"><div id="lmap" class="lmap hudmap" data-r="lmap" role="region" aria-label="Map of listings"></div><aside class="hudpanel" data-r="hudlist" aria-label="Listings on the map"></aside></div><div data-r="near" style="margin-top:16px"></div>`),
  messages: () => wrapPage('Messages', S.user ? '<p class="mut">Your conversations with businesses and visitors. Only the two of you, and the site owner for safety, can read them.</p><div data-r="inbox"></div>' : needLogin('message businesses')),
  chat: id => `<div class="wrap page">${S.user ? `<div data-r="chat" data-id="${esc(id)}"></div>` : needLogin('read your messages')}${foot}</div>`,
  // Premium: shows only to signed-in people. Payments stay off until PREMIUM_CHECKOUT_URL
  // (config.js) is set to a Stripe Checkout or Payment Link address. No card details are ever typed here.
  premium: () => wrapPage('LUX Premium', !S.user ? needLogin('see Premium') : `<div class="ph"><strong style="font-family:var(--serif);font-size:24px;letter-spacing:3px">PRIORITY BOOKING AND MEMBER RATES</strong><p style="margin:0;font-family:var(--serif);font-size:30px">${esc(cfg.PREMIUM_PRICE_TEXT || '$25 a month')}</p><p class="mut" style="margin:0">Cancel anytime.</p><ul class="mut" style="margin:0;padding-left:20px"><li>Message businesses directly</li><li>Read every review, not just ${esc(S.settings.review_limit ?? 15)}, and write your own review and rate it</li><li>Alerts from your favorite places</li><li>Your own profile picture</li></ul>${isPrem() ? '<p class="pill">You\'re a Premium member</p>' : ''}<p class="mut" style="margin:0">${/^https:\/\//.test(cfg.PREMIUM_CHECKOUT_URL || '') ? 'You\'ll finish paying on our payment provider\'s secure page.' : 'Premium membership is coming soon. Nothing can be bought yet.'}</p>${/^https:\/\//.test(cfg.PREMIUM_CHECKOUT_URL || '') ? `<a class="gbtn solid" style="justify-self:start" href="${esc(cfg.PREMIUM_CHECKOUT_URL)}" target="_blank" rel="noopener">Upgrade now →</a>` : '<button class="gbtn" disabled style="justify-self:start;opacity:.6;cursor:not-allowed">Coming soon</button>'}</div>`),
  account: () => wrapPage('Account', '<div data-r="account"></div>'),
  reset: () => wrapPage('Set a new password', '<form class="box" id="pf"><label>New password<input id="p-new" type="password" autocomplete="new-password" minlength="8" required></label><div class="acts"><button class="gbtn solid">Save password</button></div></form>'),
  'my-listings': () => wrapPage('My listings', S.user ? form() + '<h2 style="font-size:26px;margin:28px 0 6px">Your listings</h2><div data-r="mine"></div>' : needLogin('add your business')),
  admin: () => wrapPage('Admin', !S.admin ? '<div class="empty">This page is for the site owner.</div>' :
    '<h2 id="o-queue" style="font-size:26px;margin:18px 0 6px">Waiting for review</h2><div data-r="queue"></div><h2 id="o-reports" style="font-size:26px;margin:28px 0 6px">Reports</h2><div data-r="reports"></div><h2 id="o-settings" style="font-size:26px;margin:28px 0 10px">Review settings</h2><div data-r="settings"></div><h2 id="o-listings" style="font-size:26px;margin:28px 0 6px">All listings</h2><div data-r="everything"></div><h2 id="o-members" style="font-size:26px;margin:28px 0 6px">Members</h2><div data-r="members"></div><p class="note">To change the home banner or a city photo, open that page while logged in as admin.</p>'),
  terms: () => wrapPage('Terms', '<div class="legal"><p class="pill warn">Template: replace this with your own terms before you launch.</p><p>LUX is a directory of licensed therapeutic services. Business owners are responsible for the accuracy of their listings and for holding the licenses their services require. Listings may be reviewed, edited, hidden or removed at the site owner\'s discretion. Visitors use listed services at their own choice and should confirm details with the business.</p></div>'),
  privacy: () => wrapPage('Privacy', '<div class="legal"><p class="pill warn">Template: replace this with your own privacy notice before you launch.</p><p>Visitors can browse without an account. Favorites are kept on your own device, or in your account if you have one. Business owners who create an account give an email address and password, which are stored by our hosting provider (Supabase) to run logins. Listing details and pictures that owners submit are shown publicly. Reports sent about a listing are seen only by the site owner. Member profiles show only the username and city to others; email and phone are seen only by the member and the site owner. Messages are seen only by the two people in the conversation and, if reported, by the site owner. Reviews are public. Members can delete their account from the Account page.</p></div>')
};
const NAV = { home: 'home', map: 'map', favorites: 'favorites', messages: 'messages', chat: 'messages', account: 'account', 'my-listings': 'account' };

function fillForm(l) {
  const blank = k => k === 'cat' ? CATS[0] : k === 'hours' ? HOURS_DEFAULT : '';
  F.forEach(k => { const e = $('#m-' + k); if (e) e.value = l ? (k === 'cat' ? l.category : l[k]) || (k === 'cat' ? CATS[0] : '') : blank(k); });
  const lic = $('#m-lic'); if (lic) lic.checked = !!l?.licensed;
  document.querySelectorAll('.m-pay').forEach(c => c.checked = !!l?.payments?.includes(c.value));
  document.querySelectorAll('input[name="m-park"]').forEach(c => c.checked = (c.value === 'yes' && l?.parking === true) || (c.value === 'no' && l?.parking === false));
  const b = $('#m-banner'); if (b) b.value = '';
  const mp = $('#m-photos'); if (mp) mp.value = '';
  const pp = $('#m-pprev'); if (pp) pp.innerHTML = (l?.photos || []).map(x => `<img src="${esc(pub('banners', x))}" alt="">`).join('');
  const np = $('#m-nophotos'); if (np) { np.checked = false; $('#m-nophotos-l').hidden = !(l?.photos || []).length; }
  const p = $('#m-prev'); if (p) { const u = l?.banner_path ? pub('banners', l.banner_path) : ''; p.hidden = !u; if (u) p.src = u; else p.removeAttribute('src'); }
  if ($('#m-lat')) setPin(l?.lat != null ? { lat: l.lat, lng: l.lng } : null, false);
  if ($('#m-ll')) $('#m-ll').value = '';
  const t = $('#eft'); if (t) t.textContent = l ? 'Edit listing' : 'Add your business';
  const s = $('#m-save'); if (s) s.textContent = l ? 'Save changes' : 'Submit listing';
}

function render() {
  const h = decodeURIComponent(location.hash.slice(1)) || 'home';
  let v, a;
  if (h.startsWith('city-')) { const c = cityNames().find(x => slug(x) === h.slice(5)); v = 'city'; a = c || h.slice(5).replace(/-/g, ' ').replace(/\b\w/g, m => m.toUpperCase()); }
  else if (h.startsWith('listing-')) { v = 'listing'; a = h.slice(8); }
  else if (h.startsWith('chat-')) { v = 'chat'; a = h.slice(5); }
  else v = views[h] && !['city', 'listing', 'chat'].includes(h) ? h : 'home';
  if (v === 'city' && S.route !== h) S.cat = '';
  if (v === 'listings' && S.route !== h) { S.cat = ''; S.lcity = ''; }
  if (v !== 'my-listings' && v !== 'listing') S.del = null;
  dropMaps();
  $('#main').innerHTML = views[v](a);
  document.querySelectorAll('nav.bn a').forEach(x => { if (x.dataset.n === NAV[v]) x.setAttribute('aria-current', 'page'); else x.removeAttribute('aria-current'); });
  if (S.route !== h) scrollTo(0, 0);
  S.route = h; closeMenu(); refresh();
  if (v === 'my-listings' && S.user) { fillForm(S.edit ? S.L[S.edit] : null); initFormMap(S.edit ? S.L[S.edit] : null); }
  if (v === 'map') initMap();
  if (v === 'alerts' && S.user) { loadAlerts().then(() => { refresh(); try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch (e) {} setTimeout(bell, 50); }); }
  if (v === 'listing' && sb) { S.editRev = false; loadReviews(a).then(refresh); }
  if (v === 'chat' && S.user) loadChat(a).then(refresh);
  if (v === 'messages' && S.user) loadConvs().then(refresh);
  badge();
  document.title = v === 'listing' && S.L[a] ? S.L[a].name + ' · LUX' : v === 'city' ? a + ' · LUX' : 'LUX directory';
}
const go = h => { if (location.hash.slice(1) === h) render(); else location.hash = h; };
const closeMenu = () => { $('#menu').hidden = true; $('#mb').setAttribute('aria-expanded', 'false'); };
$('#mb').onclick = () => { const m = $('#menu'); m.hidden = !m.hidden; $('#mb').setAttribute('aria-expanded', String(!m.hidden)); };
$('#menu').addEventListener('click', e => { if (e.target.closest('a')) closeMenu(); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu') && !e.target.closest('#mb')) closeMenu(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
addEventListener('hashchange', render);
const updateMenu = () => { $('#menu-acct').textContent = S.user ? 'Account' : 'Log in'; $('#menu-admin').hidden = !S.admin; };

// ---------- Data ----------
async function load() {
  if (!sb) return;
  const t = setTimeout(() => { if (!S.loaded) { S.err = 'Listings are taking a while to load. Check your connection and refresh.'; refresh(); } }, 10000);
  const [ls, st, im, rt, pop] = await Promise.all([
    sb.from('listings').select('*'),
    sb.from('settings').select('grace_hours,auto_publish,premium_locks,review_limit').eq('id', 1).maybeSingle(),
    sb.from('site_images').select('key,path,credit'),
    sb.from('listing_ratings').select('*'),
    sb.from('listing_popularity').select('*').then(r => r, () => ({}))
  ]);
  clearTimeout(t);
  if (ls.error) { S.err = 'Couldn\'t load listings right now. Please refresh.'; S.loaded = true; refresh(); return; }
  const L = {}; ls.data.forEach(l => L[l.id] = l); S.L = L;
  if (st.data) S.settings = st.data;
  S.pop = {}; if (pop && pop.data) pop.data.forEach(r => S.pop[r.listing_id] = r.saves || 0);
  if (rt && rt.data) { S.rate = {}; rt.data.forEach(r => S.rate[r.listing_id] = r); }
  if (im.data) { S.imgs = {}; im.data.forEach(r => S.imgs[r.key] = r); }
  if (S.user) {
    const fv = await sb.from('favorites').select('listing_id');
    if (!fv.error) {
      const remote = new Set(fv.data.map(r => r.listing_id));
      const extra = [...S.favs].filter(id => !remote.has(id) && L[id]).slice(0, Math.max(0, FAV_MAX - remote.size));
      if (extra.length) { const ins = await sb.from('favorites').insert(extra.map(listing_id => ({ listing_id }))); if (!ins.error) extra.forEach(id => remote.add(id)); }
      S.favs = remote; saveFavs();
    }
  }
  if (S.user) { const pr = await sb.from('profiles').select('*').eq('id', S.user.id).maybeSingle(); S.profile = pr.data || null; if (S.profile) S.avatars[S.user.id] = S.profile.avatar_path; }
  if (S.admin) { const mm = await sb.rpc('admin_members'); S.members = mm.data || []; }
  if (S.admin) { const r = await sb.from('reports').select('*').order('created_at', { ascending: false }).limit(200); S.reports = r.data || []; }
  S.err = ''; S.loaded = true;
  const r = S.route;
  if (r.startsWith('city-') || r.startsWith('listing-')) render(); else refresh();
}
async function onAuth(session) {
  S.user = session?.user || null;
  S.admin = false; S.profile = null;
  if (S.user) { const { data } = await sb.rpc('is_admin'); S.admin = data === true; }
  updateMenu(); await load(); await loadConvs(); await loadAlerts();
  // New account with no profile yet: send them to set it up first.
  if (S.user && !S.profile && S.route !== 'reset') return go('account');
  if (['account', 'my-listings', 'admin'].includes(S.route)) render();
}

// Shrink a photo before upload so pages stay fast.
// The site owner, or the listing's own owner, can change its banner picture. The database enforces the same rule.
const canPic = id => !!S.user && (S.admin || S.L[id]?.owner === S.user.id);
function shrink(file, max = 1600) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('Could not read that picture')), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Could not read that picture. Try a JPEG or PNG.')); };
    img.src = u;
  });
}
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const friendly = e => { const m = String(e?.message || e || ''); return /limit|suspended/i.test(m) ? m : /row-level|permission|not allowed/i.test(m) ? 'You don\'t have permission to do that.' : m || 'Something went wrong. Please try again.'; };

async function toggleFav(id) {
  const on = !S.favs.has(id);
  if (on && S.favs.size >= FAV_MAX) return toast('You can save up to ' + FAV_MAX + ' favorites. Remove one first.');
  if (S.user && sb) {
    const r = on ? await sb.from('favorites').insert({ listing_id: id }) : await sb.from('favorites').delete().eq('user_id', S.user.id).eq('listing_id', id);
    if (r.error) return toast(/up to/i.test(r.error.message) ? 'You can save up to ' + FAV_MAX + ' favorites. Remove one first.' : 'Couldn\'t update favorites. Please try again.');
  }
  on ? S.favs.add(id) : S.favs.delete(id); saveFavs(); refresh();
  const b = document.querySelector('[data-favbig]'); if (b) { b.textContent = on ? 'Saved to favorites' : 'Save to favorites'; b.setAttribute('aria-pressed', on); }
  toast(on ? 'Saved to favorites' : 'Removed from favorites');
}
async function setListing(id, patch, msg) {
  const { error } = await sb.from('listings').update(patch).eq('id', id);
  if (error) return toast(friendly(error));
  toast(msg); await load();
}

document.addEventListener('click', async e => {
  const t = e.target.closest('button,[data-go]'); if (!t) return; const d = t.dataset;
  if (d.disc) { const l = S.L[d.disc]; if (!l) return; const p = pics(l); const v = document.createElement('div'); v.className = 'dview'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', l.name || 'Photos');
    v.innerHTML = `<div class="dvtop"><strong>${esc(l.name || 'Listing')}</strong><button class="dvx" data-dvclose aria-label="Close">✕</button></div><div class="dvbar">${p.map(() => '<i></i>').join('')}</div><div class="dvimgs">${p.map((x, i) => `<img src="${esc(pub('banners', x))}" alt="Photo ${i + 1} of ${p.length}">`).join('')}</div><div class="dvfoot"><span class="mut">${esc(l.city || '')}${p.length > 1 ? ' · swipe for more' : ''}</span><a class="gbtn solid" href="#listing-${esc(l.id)}" data-dvclose>View listing</a></div>`;
    document.body.append(v); document.body.style.overflow = 'hidden';
    const bar = [...v.querySelectorAll('.dvbar i')], im = v.querySelector('.dvimgs'); const mark = () => { const k = Math.round(im.scrollLeft / Math.max(1, im.clientWidth)); bar.forEach((b, i) => b.classList.toggle('on', i <= k)); }; im.addEventListener('scroll', mark, { passive: true }); mark();
    v.addEventListener('click', ev => { if (ev.target.closest('[data-dvclose]') || ev.target === v) { v.remove(); document.body.style.overflow = ''; } });
    return; }
  if (d.fav !== undefined) return toggleFav(d.fav);
  if (d.favbig !== undefined) return toggleFav(d.favbig);
  if (d.go) return go(d.go);
  if (d.cat !== undefined) { S.cat = d.cat; document.querySelectorAll('[data-cat]').forEach(c => c.setAttribute('aria-pressed', c.dataset.cat === S.cat)); return refresh(); }
  if (d.lcity !== undefined) { S.lcity = d.lcity; document.querySelectorAll('[data-lcity]').forEach(c => c.setAttribute('aria-pressed', c.dataset.lcity === S.lcity)); return refresh(); }
  if (d.tab) { S.acctTab = d.tab; return refresh(); }
  if (d.delacct) {
    if (d.delacct === 'ask' || d.delacct === 'no') { S.delAcct = d.delacct === 'ask'; return refresh(); }
    const mine = all().filter(l => l.owner === S.user.id).flatMap(pics);
    if (mine.length) await sb.storage.from('banners').remove(mine).catch(() => {});
    const { error } = await sb.rpc('delete_my_account');
    if (error) return toast(friendly(error));
    S.delAcct = false; await sb.auth.signOut(); toast('Your account was deleted.'); return go('home');
  }
  if (d.nearme !== undefined) return nearMe();
  if (d.hudsel !== undefined) return selectPin(d.hudsel);
  if (d.msg) return startChat(d.msg);
  if (d.banask) { S.banAsk = d.banask; return refresh(); }
  if (d.banno !== undefined) { S.banAsk = null; return refresh(); }
  if (d.ban) { S.banAsk = null; const { error } = await sb.rpc('admin_set_banned', { member: d.ban, on_off: d.on === '1', why: null }); if (error) return toast(/admin_set_banned|function/i.test(error.message || '') ? 'Suspending needs the owner tools update in Supabase first.' : friendly(error)); toast(d.on === '1' ? 'Member suspended. Their listings are down.' : 'Member unsuspended. Their listings are back.'); return load(); }
  if (d.ownerjump) { go('admin'); setTimeout(() => document.getElementById(d.ownerjump)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120); return; }
  if (d.prem) { const { error } = await sb.rpc('admin_set_premium', { member: d.prem, on_off: d.on === '1' }); if (error) return toast(friendly(error)); toast(d.on === '1' ? 'Premium turned on' : 'Premium turned off'); return load(); }
  if (d.post) { S.postFor = S.postFor === d.post ? null : d.post; return refresh(); }
  if (d.revedit !== undefined) { S.editRev = true; return refresh(); }
  if (d.revcancel !== undefined) { S.editRev = false; return refresh(); }
  if (d.bannerpick && canPic(d.bannerpick)) { const f = $('#bannerfile'); if (f) f.click(); return; }
  if (d.bannerdel && canPic(d.bannerdel)) {
    if (t.dataset.armed !== '1') { t.dataset.armed = '1'; t.textContent = 'Tap again to remove'; setTimeout(() => { if (t.isConnected) { t.dataset.armed = ''; t.textContent = 'Remove banner picture'; } }, 4000); return; }
    const l = S.L[d.bannerdel]; if (!l) return; const old = l.banner_path;
    const { error } = await sb.from('listings').update({ banner_path: null }).eq('id', l.id); if (error) return toast(friendly(error));
    if (old) sb.storage.from('banners').remove([old]).catch(() => {});
    toast('Banner picture removed'); await load(); return refresh();
  }
  if (d.revdel2) { const { error } = await sb.from('reviews').delete().eq('id', d.revdel2); if (error) return toast(friendly(error)); toast('Review removed'); return load(); }
  if (d.revdel) { const lid = t.closest('[data-r=reviews]').dataset.id; const { error } = await sb.from('reviews').delete().eq('id', d.revdel); if (error) return toast(friendly(error)); toast('Review removed'); await loadReviews(lid); await load(); return refresh(); }
  if (d.revreport) { const lid = t.closest('[data-r=reviews]').dataset.id; const { error } = await sb.from('reports').insert({ listing_id: lid, review_id: d.revreport, reason: 'Review report', details: null }); if (error) return toast('Couldn\'t send the report. Please try again.'); (S.reportedRev = S.reportedRev || new Set()).add(d.revreport); toast('Thanks, the site owner will look at this review.'); return refresh(); }
  if (d.block) { const { error } = await sb.from('conversations').update({ blocked_by: d.block === 'on' ? S.user.id : null }).eq('id', S.chat.id); if (error) return toast(friendly(error)); toast(d.block === 'on' ? 'Blocked. Neither of you can send messages here now.' : 'Unblocked'); await loadChat(S.chat.id); return refresh(); }
  if (d.reportchat !== undefined) { const c = S.chat; const { error } = await sb.from('reports').insert({ listing_id: c.listing_id, conversation_id: c.id, reason: 'Message report', details: null }); if (error) return toast('Couldn\'t send the report. Please try again.'); (S.reportedChat = S.reportedChat || new Set()).add(c.id); toast('Thanks, the site owner will look at this conversation.'); return refresh(); }
  if (d.radius) { S.radius = +d.radius; return refresh(); }
  if (d.findpin !== undefined) { const q = addrQuery(); if (!$('#m-city').value.trim()) return toast('Add the city first.'); const ll = await geocode(q); if (!ll) return toast('Couldn\'t find that address. Tap the map to place the pin.'); setPin(ll, false); $('#pinnote').textContent = 'Found it. Drag the pin if it\'s off.'; return; }
  if (d.book !== undefined) { $('#booknote').hidden = false; return; }
  if (d.report !== undefined) { $('#rf').hidden = false; t.hidden = true; return; }
  if (d.logout !== undefined) { await sb.auth.signOut(); toast('Logged out'); return go('home'); }
  if (d.forgot !== undefined) {
    const em = ($('#a-email').value || '').trim(); if (!em) return toast('Type your email first, then tap Forgot your password.');
    const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname + '?reset=1' });
    return toast(error ? friendly(error) : 'If that email has an account, a reset link is on its way.');
  }
  if (d.edit) { S.edit = d.edit; S.del = null; if (S.route === 'my-listings') { fillForm(S.L[d.edit]); $('#ef').scrollIntoView({ block: 'start' }); } else go('my-listings'); return; }
  if (d.del) { S.del = d.del; return refresh(); }
  if (d.delno !== undefined) { S.del = null; return refresh(); }
  if (d.delyes) {
    const l = S.L[d.delyes]; S.del = null;
    const { error } = await sb.from('listings').delete().eq('id', d.delyes);
    if (error) return toast(friendly(error));
    if (l && pics(l).length) sb.storage.from('banners').remove(pics(l)).catch(() => {});
    if (S.edit === d.delyes) { S.edit = null; fillForm(null); }
    toast('Listing deleted'); return load();
  }
  if (t.id === 'm-new') { S.edit = null; S.pinMoved = false; fillForm(null); return; }
  if (d.approve) return setListing(d.approve, { status: 'approved', verified: true, reject_reason: null }, 'Verified: the listing is live');
  if (d.deny) {
    const reason = (window.prompt ? window.prompt('Reason for denying (optional). The owner will see it.') : '') || '';
    return setListing(d.deny, { status: 'rejected', reject_reason: reason.slice(0, 300) || null }, 'Denied: the listing stays hidden');
  }
  if (d.feat) return setListing(d.feat, { featured: !S.L[d.feat]?.featured }, 'Updated');
  if (d.hide) return setListing(d.hide, { hidden: !S.L[d.hide]?.hidden }, S.L[d.hide]?.hidden ? 'Listing shown again' : 'Listing hidden');
  if (d.clear) { const { error } = await sb.from('reports').delete().eq('id', d.clear); if (error) return toast(friendly(error)); toast('Report dismissed'); return load(); }
  if (d.credit) {
    const cur = S.imgs[d.credit]?.credit || '';
    const v = window.prompt ? window.prompt('Photo credit (for example: Photo by Jane Doe on Unsplash)', cur) : null;
    if (v === null) return;
    const { error } = await sb.from('site_images').update({ credit: v.slice(0, 200) || null }).eq('key', d.credit);
    if (error) return toast(friendly(error)); toast('Credit saved'); return load();
  }
  if (d.rmpic) {
    const im = S.imgs[d.rmpic]; if (!im) return;
    const { error } = await sb.from('site_images').delete().eq('key', d.rmpic);
    if (error) return toast(friendly(error));
    sb.storage.from('site').remove([im.path]).catch(() => {});
    toast('Photo removed'); return load();
  }
});
document.addEventListener('keydown', e => { const g = e.target.closest?.('[data-go]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go(g.dataset.go); } });
document.addEventListener('input', e => {
  if (e.target.id === 'q2') { S.q = e.target.value; refresh(); }
  if (e.target.id === 'ring') { S.radius = STEPS[+e.target.value] || 5; syncRing(); drawMarkers(false); return; }
  if (e.target.id === 'm-ll') {
    const m = e.target.value.match(/(-?\d{1,3}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)/);
    if (!m) return;
    const lat = +m[1], lng = +m[2];
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
    setPin({ lat, lng }, true); $('#pinnote').textContent = 'Pin placed from the coordinates. Save to keep this spot.';
  }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'ring') { const n = $('[data-r="near"]'); if (n) fills.near(n); return; }
  const el = e.target;
  if (el.id === 'bannerfile' && el.files[0] && canPic(el.dataset.lid)) {
    const l = S.L[el.dataset.lid]; if (!l) return;
    try {
      toast('Uploading picture…');
      const blob = await shrink(el.files[0]);
      const path = S.user.id + '/' + l.id + '-' + Date.now() + '.jpg';
      const up = await sb.storage.from('banners').upload(path, blob, { contentType: 'image/jpeg' }); if (up.error) throw up.error;
      const { error } = await sb.from('listings').update({ banner_path: path }).eq('id', l.id); if (error) { sb.storage.from('banners').remove([path]).catch(() => {}); throw error; }
      if (l.banner_path) sb.storage.from('banners').remove([l.banner_path]).catch(() => {});
      toast('Banner picture saved'); await load(); refresh();
    } catch (err) { toast(friendly(err)); }
    el.value = ''; return;
  }
  if (el.id === 'p-avatar' && el.files[0]) {
    try {
      const blob = await shrink(el.files[0], 600);
      const path = S.user.id + '/avatar-' + Date.now() + '.jpg';
      const up = await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const old = S.profile?.avatar_path;
      const { error } = await sb.from('profiles').update({ avatar_path: path }).eq('id', S.user.id);
      if (error) throw error;
      if (old) sb.storage.from('avatars').remove([old]).catch(() => {});
      S.profile = { ...S.profile, avatar_path: path }; S.avatars[S.user.id] = path; toast('Picture updated'); refresh();
    } catch (err) { toast(friendly(err)); }
  }
  if (el.id === 'm-photos') { const fs = [...el.files].slice(0, 3); if (el.files.length > 3) toast('Only the first 3 photos will be used.'); $('#m-pprev').innerHTML = fs.map(f => `<img src="${URL.createObjectURL(f)}" alt="">`).join(''); }
  if (el.id === 'm-banner' && el.files[0]) { const p = $('#m-prev'); p.src = URL.createObjectURL(el.files[0]); p.hidden = false; }
  if (el.dataset.sitepic && el.files[0]) {
    const key = el.dataset.sitepic; toast('Uploading photo…');
    try {
      const blob = await shrink(el.files[0], 2000);
      const path = key.replace(/[^a-z0-9-]/gi, '-') + '-' + Date.now() + '.jpg';
      const up = await sb.storage.from('site').upload(path, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const old = S.imgs[key];
      const { error } = await sb.from('site_images').upsert({ key, path, credit: old?.credit || null, updated_at: new Date().toISOString() });
      if (error) throw error;
      if (old?.path) sb.storage.from('site').remove([old.path]).catch(() => {});
      toast('Photo updated. Add its credit if the photo needs one.'); await load();
    } catch (err) { toast(friendly(err)); }
  }
});

document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'sf' || f.id === 'sf2') {
    S.q = (f.querySelector('input').value || '').trim();
    const c = cityNames().find(x => slug(x) === slug(S.q));
    if (c && f.id === 'sf') return go('city-' + slug(c));
    if (S.route === 'results') return refresh(); return go('results');
  }
  if (!sb) return toast('The site isn\'t connected to its database yet.');
  if (f.id === 'af') {
    const email = $('#a-email').value.trim(), password = $('#a-pass').value;
    if (!email || password.length < 8) return toast('Enter your email and a password of at least 8 characters.');
    const b = f.querySelector('.solid'); b.disabled = true;
    if (S.acctTab === 'signup') {
      const kind = f.querySelector('input[name="a-kind"]:checked')?.value === 'business' ? 'business' : 'visitor'; S.signKind = kind;
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname, data: { kind } } });
      b.disabled = false;
      if (error) return toast(friendly(error));
      if (!data.session) { f.innerHTML = '<p style="margin:0">Check your email and tap the confirmation link, then come back and log in.</p>'; return; }
      toast('Account created. Now set up your profile.'); return go('account');
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    b.disabled = false;
    if (error) return toast(/confirm/i.test(error.message) ? 'Please confirm your email first. Check your inbox.' : 'Email or password is wrong.');
    toast('Logged in'); return go('account');
  }
  if (f.id === 'rvf') {
    if (!S.user) return go('account');
    const lid = f.dataset.id; const mine = (S.revs[lid] || []).find(r => r.author === S.user.id);
    const row = { rating: Math.min(5, Math.max(1, parseInt(($('#rvf input[name="rvstar"]:checked') || {}).value, 10) || 5)), body: ($('#rv-body').value || '').trim().slice(0, 1000) || null };
    const res = mine ? await sb.from('reviews').update(row).eq('id', mine.id) : await sb.from('reviews').insert({ listing_id: lid, ...row });
    if (res.error) return toast(/duplicate|unique/i.test(res.error.message) ? 'You already reviewed this place. Edit your review instead.' : friendly(res.error));
    toast(mine ? 'Review updated' : 'Thanks for your review'); S.editRev = false; await loadReviews(lid); await load(); return refresh();
  }
  if (f.id === 'upf') {
    const body = (f.querySelector('textarea').value || '').trim(); if (!body) return;
    const { error } = await sb.from('listing_updates').insert({ listing_id: f.dataset.id, body: body.slice(0, 500) });
    if (error) return toast(friendly(error)); S.postFor = null; toast('Update posted. People who saved your listing will see it.'); return refresh();
  }
  if (f.classList.contains('replyf')) {
    const lid = f.closest('[data-r=reviews]').dataset.id;
    const { error } = await sb.from('reviews').update({ reply: (f.querySelector('textarea').value || '').trim().slice(0, 1000) || null }).eq('id', f.dataset.rev);
    if (error) return toast(friendly(error)); toast('Reply posted'); await loadReviews(lid); return refresh();
  }
  if (f.id === 'mf') {
    const body = ($('#m-body').value || '').trim(); if (!body) return;
    const b = f.querySelector('button'); b.disabled = true;
    const { error } = await sb.from('messages').insert({ conversation_id: S.chat.id, body: body.slice(0, 2000) });
    b.disabled = false;
    if (error) return toast(friendly(error));
    await loadChat(S.chat.id); refresh(); setTimeout(() => $('#m-body')?.focus(), 30); return;
  }
  if (f.id === 'prof') {
    const username = $('#p-user').value.trim(), kind = $('#p-kind').value === 'business' ? 'business' : 'visitor';
    if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) return toast('Usernames are 3 to 30 letters, numbers, dots, dashes or underscores.');
    const first = !S.profile;
    const row = { id: S.user.id, username, kind, city: $('#p-city').value.trim() || null, phone: $('#p-phone').value.trim() || null, updated_at: new Date().toISOString() };
    const { error } = await sb.from('profiles').upsert(row);
    if (error) return toast(/duplicate|unique/i.test(error.message) ? 'That username is taken. Try another.' : friendly(error));
    const email = $('#p-email').value.trim();
    if (email && email !== S.user.email) {
      const r = await sb.auth.updateUser({ email }, { emailRedirectTo: location.origin + location.pathname });
      toast(r.error ? friendly(r.error) : 'Profile saved. Check both inboxes to confirm the new email.');
    } else toast('Profile saved');
    S.profile = row;
    if (first) return go(kind === 'business' ? 'my-listings' : 'home');
    return refresh();
  }
  if (f.id === 'pf') {
    const p = $('#p-new').value; if (p.length < 8) return toast('Use at least 8 characters.');
    const { error } = await sb.auth.updateUser({ password: p });
    if (error) return toast(friendly(error)); toast('Password saved'); return go('account');
  }
  if (f.id === 'rf') {
    const id = f.dataset.id;
    const { error } = await sb.from('reports').insert({ listing_id: id, reason: $('#r-reason').value, details: ($('#r-details').value || '').trim().slice(0, 500) || null });
    if (error) return toast('Couldn\'t send the report. Please try again.');
    S.reported.add(id); try { localStorage.setItem('lux-reported', JSON.stringify([...S.reported])); } catch (err) {}
    toast('Thanks, the site owner will look at it.'); return refresh();
  }
  if (f.id === 'sf-admin') {
    const hours = Math.max(0, Math.min(720, parseInt($('#s-hours').value, 10) || 0));
    const { error } = await sb.from('settings').update({ grace_hours: hours, auto_publish: $('#s-auto').checked, premium_locks: $('#s-locks').checked, review_limit: Math.max(0, Math.min(1000, parseInt($('#s-revlim').value, 10) || 0)), updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) return toast(friendly(error)); toast('Settings saved'); return load();
  }
  if (f.id === 'ef') {
    if (!S.user) return go('account');
    const v = k => ($('#m-' + k).value || '').trim();
    if (!v('name') || !v('city')) return toast('Add a business name and a city.');
    if (!$('#m-lic').checked) return toast('LUX lists licensed therapeutic services only. Tick the box to confirm.');
    const editing = S.edit && S.L[S.edit]; const id = editing ? S.edit : newId();
    const b = $('#m-save'); b.disabled = true; b.textContent = 'Saving…';
    try {
      let banner_path = editing ? editing.banner_path : null;
      const file = $('#m-banner').files[0];
      if (file) {
        const blob = await shrink(file);
        const path = S.user.id + '/' + id + '-' + Date.now() + '.jpg';
        const up = await sb.storage.from('banners').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
        if (banner_path) sb.storage.from('banners').remove([banner_path]).catch(() => {});
        banner_path = path;
      }
      const oldPhotos = editing?.photos || []; let photos = oldPhotos;
      const pfiles = [...($('#m-photos')?.files || [])].slice(0, 3);
      if (pfiles.length || $('#m-nophotos')?.checked) {
        photos = [];
        for (const [i, f] of pfiles.entries()) {
          const pb = await shrink(f);
          const pth = S.user.id + '/' + id + '-p' + i + '-' + Date.now() + '.jpg';
          const u2 = await sb.storage.from('banners').upload(pth, pb, { contentType: 'image/jpeg' });
          if (u2.error) throw u2.error;
          photos.push(pth);
        }
      }
      let lat = parseFloat($('#m-lat').value), lng = parseFloat($('#m-lng').value);
      const addrChanged = !editing || ['addr', 'city', 'zip'].some(k => (editing[k] || '') !== v(k));
      if (!S.pinMoved && (addrChanged || isNaN(lat))) { const ll = await geocode(addrQuery()); if (ll) { lat = ll.lat; lng = ll.lng; } else if (addrChanged) { lat = NaN; lng = NaN; } }
      const coords = isNaN(lat) || isNaN(lng) ? { lat: null, lng: null } : { lat, lng };
      const payments = [...document.querySelectorAll('.m-pay:checked')].map(c => c.value).filter(p => PAYS.includes(p));
      const pk = document.querySelector('input[name="m-park"]:checked')?.value;
      const doc = { ...coords, payments, pay_other: null, parking: pk === 'yes' ? true : pk === 'no' ? false : null, name: v('name'), category: v('cat'), city: v('city'), area: v('area') || null, zip: v('zip') || null, addr: v('addr') || null, phone: v('phone') || null, hours: v('hours') || null, about: v('about') || null, banner_path, licensed: true };
      if (photos !== oldPhotos) doc.photos = photos;
      const res = editing ? await sb.from('listings').update(doc).eq('id', id) : await sb.from('listings').insert({ id, ...doc });
      if (res.error) { if (/photos/.test(res.error.message || '')) throw new Error('Extra photos need a one-time database update. Ask the site owner to run the photo setup in Supabase.'); throw res.error; }
      if (photos !== oldPhotos) { const gone = oldPhotos.filter(x => !photos.includes(x)); if (gone.length) sb.storage.from('banners').remove(gone).catch(() => {}); }
      toast(S.admin ? 'Saved' : editing ? 'Saved. Your changes are live.' : S.settings.auto_publish ? 'Your listing is live, marked Unverified until we check it.' : 'Sent for review. It shows to the public once verified.');
      S.edit = null; S.pinMoved = false; fillForm(null); await load();
      if (coords.lat == null) toast('Saved, but we couldn\'t place it on the map. Edit it and tap the map to add a pin.');
    } catch (err) { toast(friendly(err)); }
    b.disabled = false; b.textContent = S.edit ? 'Save changes' : 'Submit listing';
  }
});

// ---------- Start ----------
render();
if (!ready) {
  const s = $('#setup'); s.hidden = false;
  s.textContent = 'Setup isn\'t finished: add your Supabase address and key to config.js. Until then the site shows no listings.';
  S.loaded = true; S.err = 'Listings appear here once the site is connected to its database.'; refresh();
} else {
  const qs = new URLSearchParams(location.search);
  let wantReset = qs.has('reset');
  const linkErr = qs.get('error_description');
  let tidied = false;
  sb.auth.onAuthStateChange((event, session) => {
    // After an email link, tidy the address bar once the login has been read from it.
    if (!tidied && /[?&](code|error|reset)=?/.test(location.search)) {
      tidied = true; history.replaceState(null, '', location.pathname + location.hash);
      if (linkErr) toast('That link didn\'t work: ' + linkErr + '. Try logging in.');
    }
    if ((event === 'PASSWORD_RECOVERY' || wantReset) && session) { wantReset = false; S.user = session.user; go('reset'); }
    if (['SIGNED_IN', 'SIGNED_OUT', 'INITIAL_SESSION', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(event)) setTimeout(() => onAuth(session), 0);
  });
  // Re-check every few minutes so auto-published listings appear on time.
  setInterval(() => { if (document.visibilityState === 'visible') load(); }, 5 * 60 * 1000);
  // Check for new messages every 20 seconds while the page is open.
  setInterval(async () => {
    if (document.visibilityState !== 'visible' || !S.user) return;
    if (S.route.startsWith('chat-') && !document.activeElement?.matches('#m-body')) { const n = S.msgs.length; await loadChat(S.route.slice(5)); if (S.msgs.length !== n) refresh(); }
    await loadConvs(); if (S.route === 'messages') refresh();
    if (Date.now() - (S.lastAlerts || 0) > 120000) { S.lastAlerts = Date.now(); await loadAlerts(); }
  }, 20000);
}
})();
