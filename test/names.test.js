const a = require('assert');
const { cleanName, peopleFor, splitByPerson } = require('../public/js/names.js');
a.equal(cleanName('  Anna  '), 'Anna');
a.equal(cleanName('x'.repeat(50)).length, 40);
a.deepEqual(peopleFor({ qty: 2 }), ['', '']);
a.deepEqual(peopleFor({ qty: 1, people: ['Anna', 'Luca'] }), ['Anna']);
a.deepEqual(peopleFor({ qty: 2, person: 'Anna' }), ['Anna', 'Anna']);
a.deepEqual(
  splitByPerson([{ id: 'c3', price: 3, qty: 3, people: ['Anna', '', 'Anna'] }], 'Gabri'),
  [{ id: 'c3', price: 3, qty: 2, person: 'Anna' }, { id: 'c3', price: 3, qty: 1, person: 'Gabri' }]);
const { walletFor, withWallet } = require('../public/js/names.js');
const w = withWallet({}, 'Anna', 'paypal', '  Anna Bianchi ');
a.equal(walletFor(w, 'Anna', 'paypal'), 'Anna Bianchi');
a.equal(walletFor(w, 'Anna', 'satispay'), '');
a.equal(walletFor(w, 'constructor', 'paypal'), '');
a.equal(walletFor(withWallet(w, 'Anna', 'paypal', ''), 'Anna', 'paypal'), '');
a.equal(walletFor(w, 'Anna', 'paypal'), 'Anna Bianchi');
a.equal(withWallet({}, 'A', 'paypal', 'y'.repeat(80)).A.paypal.length, 60);
console.log('names ok');
