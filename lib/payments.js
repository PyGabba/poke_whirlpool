// Abbina le notifiche di pagamento agli ordini. Nel dubbio non si accetta.
// Ogni regex si applica a "titolo\ntesto", con i gruppi nominati payer e amount.
// Satispay: titolo "Hai ricevuto € X", testo "Nome Cognome ti ha inviato € X" più un'eventuale nota.
// Niente flag m: la nota è scritta dal pagante e non deve poter imitare un'altra riga.
// PayPal: "Nome ti ha inviato X € EUR." e "Tocca per visualizzare…", eventualmente dopo un titolo.
const PARSERS = {
  satispay: [/^Hai ricevuto €\s*(?<amount>\d[\d.,]*)\n(?<payer>[^\n]+?) ti ha inviato €\s*\k<amount>(?![.,]?\d)/],
  paypal: [/^(?:[^\n]*\n)?(?<payer>[^\n]+?) ti ha inviato (?<amount>\d[\d.,]*)\s*€(?:\s*EUR)?\.?\s+Tocca per visualizzare i dettagli della transazione\.?$/],
};

const WINDOW_MS = 60 * 60_000;

const normalizeName = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

// "9,90", "9.90", "1.234,50", "1,234.50": le ultime due cifre dopo un separatore sono i centesimi
function toCents(text) {
  const m = /^(\d{1,3}(?:[.,]\d{3})*|\d+)(?:[.,](\d{1,2}))?$/.exec(String(text).replace(/[.,]$/, ''));
  return m ? Number(m[1].replace(/[.,]/g, '')) * 100 + Number((m[2] || '').padEnd(2, '0')) : null;
}

function parsePayment(method, title, text, parsers) {
  if (!Object.prototype.hasOwnProperty.call(parsers, method)) return null;
  for (const re of parsers[method]) {
    const g = (re.exec(`${title}\n${text}`) || {}).groups;
    const cents = g && toCents(g.amount);
    if (cents && normalizeName(g.payer)) return { payer: normalizeName(g.payer), cents };
  }
  return null;
}

function createPayments({ parsers = PARSERS, now = Date.now } = {}) {
  let pending = [];            // pagamenti in attesa del loro ordine
  const seen = new Map();      // notifiche già ricevute

  const cents = o => Math.round(Number(o.total) * 100);
  const nameMatch = (o, p) => [o.payerName, o.customerName].some(n => normalizeName(n) === p.payer);
  const pay = (o, p) => {
    o.paid = true;
    o.autoPaid = true;
    if (o.status === 'pending') o.status = 'preparing';
    p.orderId = o.id;
    p.done = true;
  };

  function settle(orders) {
    pending = pending.filter(p => now() - p.postedAt <= WINDOW_MS);
    for (const p of pending) {
      if (p.done) continue;
      // il nome del pagante può coincidere con quello scritto come pagante o come cliente
      const same = orders.filter(o => o.paymentMethod === p.method && cents(o) === p.cents && nameMatch(o, p));
      // un ordine già pagato a mano o rifiutato può essere quello di questo pagamento: nel dubbio non si usa
      if (same.some(o => !o.autoPaid && (o.paid || o.status === 'rejected'))) { p.done = true; continue; }
      const found = same.filter(o => !o.paid && o.status !== 'rejected');
      if (!found.length) continue;
      if (found.length === 1) pay(found[0], p);
      else p.done = true;   // con più candidati decide una persona, e questo pagamento non si usa più
    }
    // Nomi diversi: si abbina per metodo e importo solo se un ordine e un pagamento sono gli unici in attesa
    for (const p of pending) {
      if (p.done) continue;
      const open = orders.filter(o => o.paymentMethod === p.method && cents(o) === p.cents && !o.paid && o.status !== 'rejected');
      const rivals = pending.filter(q => !q.done && q.method === p.method && q.cents === p.cents);
      if (open.length === 1 && rivals.length === 1) pay(open[0], p);
    }
  }

  function add({ method, title, text, key, postedAt }, orders) {
    const parsed = parsePayment(method, title, text, parsers);
    if (!parsed) return { parsed: false, matched: null };
    for (const [id, at] of seen) if (now() - at > WINDOW_MS) seen.delete(id);
    // orario e testo cambiano quando l'app ricrea la notifica: non servono a distinguere i pagamenti
    const id = JSON.stringify([method, key, parsed.payer, parsed.cents]);
    if (seen.has(id) || now() - postedAt > WINDOW_MS) return { parsed: true, matched: null };
    seen.set(id, now());
    const payment = { method, postedAt: Math.min(postedAt, now()), ...parsed };
    pending.push(payment);
    settle(orders);
    return { parsed: true, matched: payment.orderId || null };
  }

  return { add, settle };
}

module.exports = { createPayments };
