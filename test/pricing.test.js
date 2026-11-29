const a = require('assert');
const menu = require('../lib/menu');
const { checkOrder } = require('../public/js/pricing.js');
const item = o => ({ qty: 1, person: 'Anna', ...o });
const ok = (it, total) => a.equal(checkOrder(menu, [item(it)], total).ok, true, it.name);
const no = (it, total) => a.equal(checkOrder(menu, [item(it)], total).ok, false, it.name);

ok({ id: 'a1', name: 'Involtino primavera', price: 2 }, '2.00');
ok({ id: 'pp1-piastra', name: 'Gnocchi di riso (su piastra)', price: 5 }, '5.00');
ok({ id: 'sp1-cd1', name: 'Gamberetti (Salsa chili)', price: 7 }, '7.00');
ok({ id: 'pt1', name: 'Pokai', price: 9.9 }, '9.90');
const poke = { id: 'poke-1', name: 'Poke Small', price: 8.9, detail: 'Base: Riso Bianco · Proteine: Anguilla' };
ok(poke, '8.90');
const burger = { id: 'burger-1', name: 'Hamburger Menù', price: 18.9,
  detail: 'Pane: Nero · Proteina: Wagyu · Menù: Birra Jupiler alla spina 0,25cl + patatine' };
ok(burger, '18.90');

no({ id: 'a1', name: 'Involtino primavera', price: 0.1 }, '0.10');       // tampered price
no({ id: 'a1', name: 'Involtino primavera', price: 2 }, '1.00');         // tampered total
no({ id: 'a1', name: 'Wagyu', price: 2 }, '2.00');                       // wrong name
no({ id: 'zz', name: 'x', price: 1 }, '1.00');                           // no longer on the menu
no({ id: 'sp1', name: 'Gamberetti', price: 7 }, '7.00');
no({ ...poke, detail: 'Base: Riso Bianco, Riso Venere · Proteine: Anguilla' }, '8.90'); // over limit
no({ ...poke, detail: 'Base: Riso Bianco · Proteine: Oro' }, '7.90');
no({ ...burger, name: 'Hamburger' }, '18.90');
for (const qty of [0, -1, 1.5, 51]) no({ id: 'a1', name: 'Involtino primavera', price: 2, qty }, (2 * qty).toFixed(2));
a.equal(checkOrder(menu, [], '0.00').ok, false);
a.equal(checkOrder(menu, [null], '0.00').ok, false);
a.equal(checkOrder(menu, undefined, '0.00').ok, false);

const clean = checkOrder(menu, [item({ id: 'a1', name: 'Involtino primavera', price: 2, refunded: true, detail: '<img>' })], '2.00');
a.equal(clean.items[0].refunded, undefined);
a.equal(clean.items[0].detail, '');
a.equal(checkOrder(menu, [item({ id: 'a1', name: 'Involtino primavera', price: 2, person: 'x'.repeat(60) })], '2.00').items[0].person.length, 40);
const { isItemId } = require('../public/js/pricing.js');
for (const id of ['a1', 'pp1-piastra', 'sp1-cd1', 'custom-poke-1700000000000']) a.equal(isItemId(id), true, id);
for (const id of ['a1-"><img src=x>', "a1-'", '', 'a'.repeat(61), undefined, ['a1']]) a.equal(isItemId(id), false, String(id));
console.log('pricing ok');
