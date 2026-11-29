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

for (const bad of [{ total: '9.91' }, { payerName: 'Nicolò' }, { paymentMethod: 'paypal' }, { status: 'rejected' }, { payerName: '' }]) {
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
// i parser pubblicati non riconoscono nulla finché mancano gli esempi veri
a.equal(createPayments().add(note(), [order('1')]).parsed, false);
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
