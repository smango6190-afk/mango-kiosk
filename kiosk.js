'use strict';
/* =====================================================================
   MANGO SELF CHECKOUT - version 0.3
   Front end only. Every action is done by VRP web, using the same
   requests VRP's own register screen sends, from inside the open VRP tab.
   Nothing in VRP is changed or installed.
   ===================================================================== */

/* ---------- YOUR SETTINGS: change any wording here ----------
   {name} = customer's full name, {total} = the sale total            */
const TEXT = {
  welcome:      'Welcome to Mango!',
  phoneAsk:     'Enter your phone number to start',
  sayWelcome:   'Welcome to Mango. Please enter your phone number.',

  hello:        'Hi {name}!',
  sayHello:     'Hi {name}. Please scan your items.',
  scanAsk:      'Please scan your items',
  sayAdded:     'Added.',
  sayRemoved:   'Item removed.',
  sayQty:       '',
  sayFirstItem: 'When you are done, tap Finish and Pay.',
  choose:       'Please choose your size and color',
  sayChoose:    'Please choose your size and color.',

  payTitle:     'Your total',
  payAsk:       'Please insert, tap or swipe your card on the card machine',
  sayPay:       'Your total is {total}. Please pay with your card.',
  payNotReady:  'Card payment is not connected yet. The card machine still needs to be set up on this VRP register.',

  cancelAsk:    'Cancel your order and remove all items?',
  sayCancelAsk: 'Do you want to cancel your order?',
  sayCanceled:  'Your order was canceled.',

  thanks:       'Thank you!',
  thanksSub:    'Your receipt is printing. Have a great day!',
  sayThanks:    'Thank you for shopping at Mango. Have a great day!',

  notFound:     "We couldn't find that phone number. Please ask a worker for help.",
  needsWorker:  'A worker needs to help with this. Please wait.',
  busy:         'This register still has items from before. Please ask a worker to clear it.',
  noConnector:  'Kiosk connector is not installed in this Chrome.',
};
const VOICE = { on: true, rate: 0.95, pitch: 1.0, lang: 'en-US' };
const IDLE_SECONDS = 120;            // empty scan screen goes back to the start
const CONNECTOR_ID = 'angfjekmphnklokkdphadneebmakjnnk';  // Mango Self Checkout extension

/* ---------- talking to VRP (through the connector extension) ---------- */
function send(msg) {
  return new Promise((resolve, reject) => {
    const rt = window.chrome && chrome.runtime;
    if (!rt || !rt.sendMessage) { reject(new Error(TEXT.noConnector)); return; }
    const done = (r) => { if (rt.lastError || r === undefined) reject(new Error(TEXT.noConnector)); else resolve(r); };
    try {
      if (rt.id) rt.sendMessage(msg, done);                 // running inside the extension
      else rt.sendMessage(CONNECTOR_ID, msg, done);         // running on the website
    } catch (e) { reject(new Error(TEXT.noConnector)); }
  });
}
async function api(path, body) {
  const r = await send({ type: 'vrp', path, body });
  if (r.error) throw new Error(r.error);
  const json = r.json;
  if (!json) throw new Error('VRP sent an unreadable answer (HTTP ' + r.status + ')');
  if (r.status >= 400 || !json.ok) {
    const err = new Error(json.needsOverride ? TEXT.needsWorker
      : (json.message || json.error || json.description || ('VRP said no (HTTP ' + r.status + ')')));
    err.vrp = json;
    throw err;
  }
  return json;
}

/* ---------- helpers ---------- */
const $ = (id) => document.getElementById(id);
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? v[k] : ''));
const money = (n) => '$' + (Number(n) || 0).toFixed(2);
const digitsOf = (s) => String(s || '').replace(/\D/g, '');
function niceCase(s) {
  s = String(s || '').trim().replace(/\s+/g, ' ');
  if (s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s\-'])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  return s;
}
function fmtPhone(p) { const d = digitsOf(p); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : (p || ''); }
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
  touch();
}
function say(where, text, kind) { const m = $(where); m.textContent = text || ''; m.className = 'msg ' + (kind || ''); }

/* ---------- voice ---------- */
let voice = null;
function pickVoice() {
  const vs = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.startsWith('en'));
  voice = vs.find((v) => /natural|online|google us/i.test(v.name)) || vs.find((v) => v.lang === VOICE.lang) || vs[0] || null;
}
if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
function speak(text) {
  if (!VOICE.on || !text || !('speechSynthesis' in window)) return;
  try {   // a voice problem must never stop the checkout
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = VOICE.rate; u.pitch = VOICE.pitch; u.lang = VOICE.lang; if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  } catch (e) {}
}
$('btn-voice').addEventListener('click', () => {
  VOICE.on = !VOICE.on;
  $('btn-voice').classList.toggle('off', !VOICE.on);
  if (!VOICE.on) speechSynthesis.cancel();
});

/* ---------- put wording on screen ---------- */
[['t-welcome', 'welcome'], ['t-phone-ask', 'phoneAsk'], ['t-scan-ask', 'scanAsk'], ['t-choose', 'choose'],
 ['t-cancel-ask', 'cancelAsk'], ['t-pay-title', 'payTitle'], ['t-pay-ask', 'payAsk'], ['t-thanks', 'thanks'], ['t-thanks-sub', 'thanksSub']]
  .forEach(([id, k]) => { $(id).textContent = TEXT[k]; });

/* =====================================================================
   1. PHONE NUMBER
   ===================================================================== */
let digits = '';
let customer = null;
function paintPhone() {
  const d = (digits + '__________').slice(0, 10);
  $('phone').textContent = '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6, 10);
  $('btn-phone').disabled = digits.length !== 10;
}
function press(k) {
  if (k === 'clear') digits = '';
  else if (k === 'back') digits = digits.slice(0, -1);
  else if (/^\d$/.test(k) && digits.length < 10) digits += k;
  say('msg-phone', '');
  paintPhone(); touch();
}
$('keypad').addEventListener('click', (e) => { const k = e.target.dataset && e.target.dataset.k; if (k) press(k); });
document.addEventListener('keydown', (e) => {
  if (!$('screen-phone').classList.contains('active')) return;
  if (/^\d$/.test(e.key)) press(e.key);
  else if (e.key === 'Backspace') press('back');
  else if (e.key === 'Escape') press('clear');
  else if (e.key === 'Enter' && digits.length === 10) startWithPhone();
});
$('btn-phone').addEventListener('click', startWithPhone);

async function startWithPhone() {
  const phone = digits;
  $('btn-phone').disabled = true;
  say('msg-phone', 'Looking you up…');
  try {
    // Never start on top of someone else's sale.
    const before = saleOf((await api('/sale')).data);
    if (itemLines(before).length) throw new Error(TEXT.busy);

    // Same search VRP's register uses.
    const found = (await api('/customer/search?q=' + encodeURIComponent(phone))).data;
    const list = Array.isArray(found) ? found : [];
    const match = list.find((c) => digitsOf(c.phone).endsWith(phone) || digitsOf(c.mobile).endsWith(phone) || digitsOf(c.customerId) === phone);
    if (!match) throw new Error(TEXT.notFound);

    await api('/customer/attach', { customerId: String(match.customerId) });

    // Full customer record, the same one VRP's "edit customer" reads.
    let full = match;
    try { full = Object.assign({}, match, (await api('/customer/get')).data || {}); } catch (e) {}
    customer = full;
    paintCustomer(full);
    say('msg-phone', '');
    show('screen-scan');
    renderSale(null);
    speak(fill(TEXT.sayHello, { name: customerName(full) }));
  } catch (err) {
    say('msg-phone', err.message, 'err');
    $('btn-phone').disabled = digits.length !== 10;
  }
}

function customerName(c) {
  const fl = [c.firstName, c.lastName].filter(Boolean).join(' ');
  return niceCase(fl || c.companyName || c.displayName || '');
}
function paintCustomer(c) {
  $('cust-name').textContent = fill(TEXT.hello, { name: customerName(c) });
  $('cust-addr1').textContent = niceCase(c.address || '');
  const cityLine = [niceCase(c.city || ''), [String(c.state || '').toUpperCase(), c.postalCode || ''].filter(Boolean).join(' ')]
    .filter(Boolean).join(', ');
  $('cust-addr2').textContent = cityLine;
  $('cust-contact').textContent = [fmtPhone(c.phone || c.mobile || c.customerId), (c.email || '').toLowerCase()].filter(Boolean).join('  ·  ');
}

/* =====================================================================
   2. SCANNING
   ===================================================================== */
let lastCount = 0;
let sale = null;

function saleOf(d) { return d && d.lines ? d : (d && d.sale && d.sale.lines ? d.sale : d); }
function itemLines(s) { return ((s && s.lines) || []).filter((l) => !l.isPayment); }

function renderSale(s) {
  sale = s;
  const lines = itemLines(s);
  const cart = $('cart');
  cart.innerHTML = '';
  if (!lines.length) cart.innerHTML = '<div class="empty">No items yet</div>';
  let qty = 0, sub = 0, tax = 0;
  lines.forEach((l, i) => {
    const q = Number(l.quantity) || 1;
    const lineTotal = l.subTotal != null ? Number(l.subTotal) : (Number(l.salePrice) || 0) * q;
    qty += q; sub += lineTotal; tax += Number(l.tax) || 0;
    const row = document.createElement('div');
    row.className = 'line' + (i >= lastCount ? ' new' : '');
    const left = document.createElement('div');
    const d = document.createElement('div'); d.className = 'd'; d.textContent = niceCase(l.description || l.upc || 'Item');
    const sm = document.createElement('div'); sm.className = 's';
    sm.textContent = [l.color, l.details].filter(Boolean).map(niceCase).join(' · ');
    left.appendChild(d); left.appendChild(sm);
    const right = document.createElement('div'); right.className = 'r';
    const p = document.createElement('div'); p.className = 'p'; p.textContent = money(lineTotal);
    const acts = document.createElement('div'); acts.className = 'acts';
    const minus = document.createElement('button'); minus.textContent = '−'; minus.disabled = q <= 1;
    minus.setAttribute('aria-label', 'One less');
    minus.addEventListener('click', () => changeLine('/sale/qty', { id: l.id, quantity: q - 1 }, TEXT.sayQty));
    const qn = document.createElement('span'); qn.className = 'qn'; qn.textContent = q;
    const plus = document.createElement('button'); plus.textContent = '+';
    plus.setAttribute('aria-label', 'One more');
    plus.addEventListener('click', () => changeLine('/sale/qty', { id: l.id, quantity: q + 1 }, TEXT.sayQty));
    const del = document.createElement('button'); del.textContent = '✕'; del.className = 'del';
    del.setAttribute('aria-label', 'Remove item');
    del.addEventListener('click', () => changeLine('/sale/void', { id: l.id }, TEXT.sayRemoved));
    acts.appendChild(minus); acts.appendChild(qn); acts.appendChild(plus); acts.appendChild(del);
    right.appendChild(p); right.appendChild(acts);
    row.appendChild(left); row.appendChild(right);
    cart.appendChild(row);
  });
  cart.scrollTop = cart.scrollHeight;
  // VRP's own totals when it sends them, otherwise add up the lines.
  const T = (s && s.totals) || s || {};
  const total = T.total != null && lines.length ? Number(T.total) : sub + tax;
  const taxShown = T.tax != null && lines.length ? Number(T.tax) : tax;
  $('tot-count').textContent = qty;
  $('tot-sub').textContent = money(total - taxShown);
  $('tot-tax').textContent = money(taxShown);
  $('tot-total').textContent = money(total);
  $('btn-finish').disabled = !lines.length;
  sale && (sale._total = total);
  lastCount = lines.length;
}

async function refreshSale() { renderSale(saleOf((await api('/sale')).data)); }

// Remove an item or change how many - the same requests as VRP's ✕ and − / + buttons.
async function changeLine(path, body, spoken) {
  touch();
  say('msg-scan', '');
  try {
    await api(path, body);
    lastCount = Infinity;          // no "new item" flash after a change
    await refreshSale();
    speak(spoken);
  } catch (err) { say('msg-scan', err.message, 'err'); speak(err.message); }
}

$('scan-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('scan-input').value.trim();
  $('scan-input').value = '';
  if (!code) return;
  touch();
  say('msg-scan', '');
  const hadItems = itemLines(sale).length;
  try {
    const r = await api('/sale/scan', { code, negative: {} });
    if (r.needsChoice) { openChoices(Array.isArray(r.data) ? r.data : []); return; }
    await afterAdd(hadItems);
  } catch (err) {
    say('msg-scan', err.message, 'err');
    speak(err.message);
  }
});

async function afterAdd(hadItems) {
  await refreshSale();
  speak(hadItems ? TEXT.sayAdded : TEXT.sayAdded + ' ' + TEXT.sayFirstItem);
}

/* size / color picker (same list VRP shows the cashier) */
function openChoices(items) {
  const box = $('choices');
  box.innerHTML = '';
  const shown = items.filter((it) => !it.inactive);
  if (!shown.length) { say('msg-scan', TEXT.needsWorker, 'err'); speak(TEXT.needsWorker); return; }
  shown.forEach((it) => {
    const b = document.createElement('button');
    const big = document.createElement('b');
    big.textContent = [it.size, it.wil].filter(Boolean).join(' ') || niceCase(it.description || it.upc);
    const small = document.createElement('span');
    small.textContent = [niceCase(it.color || ''), niceCase(it.description || '')].filter(Boolean).join(' · ');
    b.appendChild(big); b.appendChild(small);
    b.addEventListener('click', () => pickChoice(it.upc));
    box.appendChild(b);
  });
  $('modal-choice').hidden = false;
  speak(TEXT.sayChoose);
}
async function pickChoice(upc) {
  $('modal-choice').hidden = true;
  const hadItems = itemLines(sale).length;
  try {
    await api('/sale/add', { upcs: [upc], negative: {} });
    await afterAdd(hadItems);
  } catch (err) { say('msg-scan', err.message, 'err'); speak(err.message); }
}
$('btn-choice-cancel').addEventListener('click', () => { $('modal-choice').hidden = true; });

// Keep the barcode box ready for the scanner.
setInterval(() => {
  if ($('screen-scan').classList.contains('active') && $('modal-choice').hidden && document.activeElement !== $('scan-input')) $('scan-input').focus();
}, 600);

/* Cancel = VRP's own Clear: removes the items and the customer from the register. */
$('btn-cancel').addEventListener('click', () => {
  touch();
  $('modal-cancel').hidden = false;
  speak(TEXT.sayCancelAsk);
});
$('btn-cancel-no').addEventListener('click', () => { $('modal-cancel').hidden = true; touch(); });
$('btn-cancel-yes').addEventListener('click', async () => {
  $('modal-cancel').hidden = true;
  if (await clearVrpSale()) { resetKiosk(); speak(TEXT.sayCanceled); }
});

async function clearVrpSale() {
  try {
    await api('/sale/clear', {});
    const after = saleOf((await api('/sale')).data);          // make sure VRP is really empty
    if (itemLines(after).length || (after && after.customerId)) throw new Error(TEXT.needsWorker);
    return true;
  } catch (err) {
    say('msg-scan', err.message, 'err'); speak(err.message);
    return false;
  }
}

/* =====================================================================
   3. PAY
   ===================================================================== */
$('btn-finish').addEventListener('click', async () => {
  try { await refreshSale(); } catch (e) {}
  const total = sale && sale._total || 0;
  $('pay-total').textContent = money(total);
  show('screen-pay');
  speak(fill(TEXT.sayPay, { total: money(total) }));
  // The card step is connected once this VRP register has a Cardknox (Sola) terminal.
  say('msg-pay', TEXT.payNotReady, 'err');
});
$('btn-back').addEventListener('click', () => { show('screen-scan'); say('msg-pay', ''); });

/* =====================================================================
   START / RESET / IDLE
   ===================================================================== */
function resetKiosk() {
  digits = ''; customer = null; sale = null; lastCount = 0;
  paintPhone(); renderSale(null);
  say('msg-phone', ''); say('msg-scan', ''); say('msg-pay', '');
  $('modal-choice').hidden = true;
  $('modal-cancel').hidden = true;
  show('screen-phone');
}
let lastTouch = Date.now();
function touch() { lastTouch = Date.now(); }
document.addEventListener('pointerdown', touch);
setInterval(() => {
  const onPhone = $('screen-phone').classList.contains('active');
  const emptyScan = $('screen-scan').classList.contains('active') && !itemLines(sale).length;
  if ((onPhone && digits) || emptyScan) {
    if (Date.now() - lastTouch > IDLE_SECONDS * 1000) {
      touch();
      // A customer left on an empty sale is taken off VRP too.
      if (emptyScan) clearVrpSale().then((ok) => { if (ok) resetKiosk(); });
      else resetKiosk();
    }
  }
}, 5000);

// First tap anywhere says the welcome (browsers only allow sound after a tap).
let welcomed = false;
document.addEventListener('pointerdown', () => { if (!welcomed && $('screen-phone').classList.contains('active')) { welcomed = true; speak(TEXT.sayWelcome); } }, true);

(async function check() {
  const f = $('status');
  try {
    await api('/setup/state');
    f.textContent = 'Connected to VRP';
    f.parentElement.className = '';
  } catch (e) {
    f.textContent = 'Not connected to VRP: ' + e.message + ' Open VRP in this Chrome and log in.';
    f.parentElement.className = 'bad';
  }
})();

paintPhone();
