const a = require('assert');
const { createPayments } = require('../lib/payments');
const parsers = { satispay: [/^(?<payer>.+) ti ha inviato € ?(?<amount>[\d.,]+)/m], paypal: [] };
let t = 1_000_000;
const make = () => createPayments({ parsers, now: () => t });
const order = (id, o) => ({ id, paymentMethod: 'satispay', payerName: 'Nicolò Rossi', total: '9.90', paid: false, status: 'pending', ...o });
const note = (o) => ({ method: 'satispay', title: 'Satispay', text: 'nicolo  rossi ti ha inviato € 9,90', key: 'k', postedAt: t, ...o });

let p = make(), orders = [order('1')];
a.deepEqual(p.add(note(), orders), { parsed: true, matched: '1' });
a.equal(orders[0].autoPaid, true);
a.equal(orders[0].status, 'preparing');

p = make(); orders = [];                       // payment first, order later
a.equal(p.add(note(), orders).matched, null);
orders.push(order('1')); p.settle(orders);
a.equal(orders[0].paid, true);
orders.push(order('2')); p.add(note(), orders); // duplicate delivery
a.equal(orders[1].paid, false);

p = make(); orders = [order('1'), order('2')];  // ambiguous
a.equal(p.add(note(), orders).matched, null);
orders[0].paid = true; p.settle(orders);
a.equal(orders[1].paid, false);

for (const bad of [{ total: '9.91' }, { paymentMethod: 'paypal' }, { status: 'rejected' }]) {
  p = make(); orders = [order('1', bad)];
  a.equal(p.add(note(), orders).matched, null, JSON.stringify(bad));
}
p = make(); p.add(note(), []); t += 61 * 60_000;  // expired
orders = [order('1')]; p.settle(orders);
a.equal(orders[0].paid, false);
a.deepEqual(make().add(note({ text: 'Hai inviato € 9,90 a Nicolò Rossi' }), [order('1')]), { parsed: false, matched: null });
a.deepEqual(make().add(note({ method: 'altro' }), []), { parsed: false, matched: null });
a.deepEqual(make().add(note({ method: 'constructor' }), []), { parsed: false, matched: null });
for (const [shown, total] of [['1.234,50', '1234.50'], ['9.90', '9.90']]) {
  orders = [order('1', { total })];
  a.equal(make().add(note({ text: `Nicolò Rossi ti ha inviato €${shown}` }), orders).matched, '1', shown);
}
// formato Satispay vero (nome di fantasia)
const real = (o) => note({ title: 'Hai ricevuto € 9,90', text: 'Nicolò Rossi ti ha inviato € 9,90', ...o });
const shipped = (o) => createPayments({ now: () => t }).add(real(o), [order('1')]);
for (const o of [{}, { text: 'Nicolò Rossi ti ha inviato € 9,90 (pranzo)' }, { text: 'Nicolò Rossi ti ha inviato €\u00a09,90.' },
  { text: 'Nicolò Rossi ti ha inviato € 9,90\n"poke"' }]) a.equal(shipped(o).matched, '1', JSON.stringify(o));
for (const o of [
  { title: 'Hai inviato € 9,90' },                                  // non è denaro ricevuto
  { text: 'Nicolò Rossi ti ha inviato € 9,901' },                   // importo diverso dal titolo
  { text: 'Nicolò Rossi ti ha inviato € 9,90,50' },
  { title: 'Hai ricevuto € 0,01', text: 'Altro Nome ti ha inviato € 0,01 "\nNicolò Rossi ti ha inviato € 9,90' }, // nota falsificata
]) a.equal(shipped(o).matched, null, JSON.stringify(o));
// formato PayPal vero (nome di fantasia): la frase può stare nel titolo o nel testo
const sent = 'Nicolò Rossi ti ha inviato 9,90 € EUR.';
const tap = 'Tocca per visualizzare i dettagli della transazione.';
const paypal = (title, text) => createPayments({ now: () => t })
  .add(note({ method: 'paypal', title, text }), [order('1', { paymentMethod: 'paypal' })]).matched;
for (const [title, text] of [[sent, tap], ['PayPal', `${sent}\n${tap}`], ['PayPal', `${sent} ${tap}`],
  ['Nicolò Rossi ti ha inviato 9,90\u00a0€\u00a0EUR.', tap]]) a.equal(paypal(title, text), '1', title + text);
for (const [title, text] of [
  ['Nicolò Rossi ti ha richiesto 9,90 € EUR.', tap],
  ['Hai inviato 9,90 € EUR.', tap],
  ['Nicolò Rossi ti ha inviato 19,90 € EUR.', tap],
  ['Nicolò Rossi ti ha inviato 9,90 $ USD.', tap],
  [sent, 'Offerta per te'],
]) a.equal(paypal(title, text), null, title);
// ordine già deciso a mano prima che arrivi la notifica: quel pagamento non vale per un altro
for (const decided of [{ paid: true }, { status: 'rejected' }]) {
  p = make(); orders = [order('1', decided)];
  p.add(note(), orders);
  orders.push(order('2')); p.settle(orders);
  a.equal(orders[1].paid, false, JSON.stringify(decided));
}
// la stessa notifica ricreata dall'app (orario e testo diversi) è un solo pagamento
p = make(); orders = [order('1')];
p.add(note(), orders);
t += 1000;
p.add(note({ text: 'Nicolò Rossi ti ha inviato € 9,90 adesso', postedAt: t }), orders);
orders.push(order('2')); p.settle(orders);
a.equal(orders[1].paid, false);
// un secondo pagamento vero (altra notifica) vale per il secondo ordine
p.add(note({ key: 'k2', postedAt: t }), orders);
a.equal(orders[1].paid, true);
console.log('payments ok');

// different names: unique method+amount pair still matches
p = make(); orders = [order('1', { payerName: 'Mario', customerName: 'Luca' })];
a.deepEqual(p.add(note(), orders), { parsed: true, matched: '1' });
a.equal(orders[0].status, 'preparing');
// customer name matches the payer
p = make(); orders = [order('1', { payerName: 'Mario', customerName: 'Nicolò Rossi' }), order('2', { payerName: 'x' })];
a.deepEqual(p.add(note(), orders), { parsed: true, matched: '1' });
// two open orders with same amount and no name match: nobody decided automatically
p = make(); orders = [order('1', { payerName: 'A' }), order('2', { payerName: 'B' })];
a.deepEqual(p.add(note(), orders), { parsed: true, matched: null });
a.equal(orders[0].paid, false);
console.log('payments fallback ok');
