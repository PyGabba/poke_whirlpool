const a = require('assert');
const h = require('fs').readFileSync(__dirname + '/../public/kitchen.html', 'utf8');
const js = h.slice(h.indexOf('<script>') + 8, h.lastIndexOf('</script>'));
const { rowsForOrder, kitchenOrders } = new Function('document', 'setInterval', 'fetch', 'localStorage', js + ';return {rowsForOrder, kitchenOrders}')(
  { getElementById: () => ({}) }, () => 0, () => new Promise(() => {}), { getItem: () => null });
const rows = o => rowsForOrder(o, true);
const order = items => ({ id: 'x', orderNumber: 1, status: 'pending', createdAt: new Date().toISOString(), total: '9', customerName: 'Gabri', items });
const poke  = person => ({ id: 'pt1', name: 'Pokai', price: 9.9, qty: 1, person });
const other = person => ({ id: 'a1', name: 'Involtino', price: 2, qty: 1, person });

let html = rows(order([poke('Anna'), poke('Gabri')]));
a(html.includes('Anna') && html.includes('ordine di Gabri'));
a.equal(html.split('ordine di').length, 2);
html = rows(order([other('Luca')]));
a(html.includes('Luca') && html.includes('ordine di Gabri'));
html = rows(order([poke('Anna'), other('Luca')]));
// ogni piatto, anche non poke in un ordine misto, ha la sua cella Nome
const names = h => [...h.matchAll(/<td class="td-name">([^<]*)/g)].map(m => m[1]);
a.deepEqual(names(html), ['Anna', 'Luca']);
a(!html.includes('Altro'));
a(html.includes('rowspan="2"'));
a.equal(html.split('class="td-allergy"').length, 2);
a.equal(html.split('order-first-row').length, 2);
html = rows(order([poke('<b>"x\''), other('<b>')]));
a(!html.includes('<b>') && html.includes('&lt;b&gt;'));
html = rows(order([poke(undefined)]));
a(html.includes('Gabri') && !html.includes('ordine di'));
// poke con quantità: una riga per porzione, nomi numerati, un solo rimborso per voce
html = rows(order([{ ...poke('Jack'), qty: 2 }, other('Jack')]));
a.deepEqual(names(html), ['Jack-1', 'Jack-2', 'Jack-3']);
a(html.includes('rowspan="3"'));
a.equal(html.split("refundItem('x', 0,").length, 2);
a(html.includes('Rimborsa tutti (2)') && !html.includes('19,80'));
// due voci poke diverse della stessa persona: numerate anche loro
html = rows(order([poke('Jack'), poke('Jack'), poke('Anna')]));
a.deepEqual(names(html), ['Jack-1', 'Jack-2', 'Anna']);
// anche burger e altri piatti: una riga per porzione, numerazione unica per persona
const burger = person => ({ id: 'burger-1', name: 'Hamburger', price: 12.9, qty: 2, person, detail: 'Pane: Nero · Proteina: Wagyu' });
html = rows(order([burger('Jack'), { ...other('Jack'), qty: 2 }, other('Anna')]));
a.deepEqual(names(html), ['Jack-1', 'Jack-2', 'Jack-3', 'Jack-4', 'Anna']);
a.equal(html.split('Rimborsa tutti (2)').length, 3);
a.equal(html.split("refundItem('x',").length, 4);
a(!html.includes('2×'));
// vista senza chiave: stessi dati, nessun pulsante né stato di pagamento
const noted = { ...order([poke('Anna'), other('Luca'), burger('Jack')]), notes: 'noci', total: '9' };
delete noted.id; delete noted.status;
html = rowsForOrder(noted, false);
a(!html.includes('<button') && !html.includes('status-pill') && !html.includes('undefined'));
for (const text of ['Anna', 'Pokai', 'Involtino', 'noci', 'Tot: € 9,00']) a(html.includes(text), text);
// testo del cliente mai interpretato come HTML
html = rows({ ...order([
  { id: 'a1', name: '<b>x', price: 2, qty: 1, detail: '<b>y' },
  { id: 'poke-1', name: 'Poke Small<b>', price: 2, qty: 1, detail: 'Base: <b> · Proteine: <b>' },
  { id: 'burger-1', name: 'Hamburger', price: 2, qty: 1, detail: 'Pane: <b> · Menù: <b>' },
]), notes: '<b>allergia' });
a(!html.includes('<b>') && html.includes('&lt;b&gt;'));
// accettare e rifiutare si fa solo da Poke Reader
a(!rows(order([poke('Anna')])).includes('markPaid'));
a(rows(order([poke('Anna')])).includes('refundItem'));
a(!/rejectAll|markPaid|\/paid|\/reject/.test(h));
// in cucina solo gli ordini accettati; la vista pubblica (senza 'paid') è già filtrata dal server
a.deepEqual(kitchenOrders([{ n: 1, paid: false }, { n: 2, paid: true }, { n: 3 }]).map(o => o.n), [2, 3]);
console.log('kitchen names ok');
