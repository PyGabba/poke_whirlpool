// Prezzi e controllo ordine, condivisi tra browser e server (il menù arriva come argomento)
const BURGER_LIMITS = { pane: 1, proteina: 1, verdure: 2, formaggio: 1, salsa: 1, topping: 1 };   // 'extra' = illimitati

function menuOption(list, name) {
  const found = list.find(x => (typeof x === 'string' ? x : x.name) === name);
  return found === undefined ? null : { extra: found.extra || 0 };
}
function extrasOf(list, names) {
  return names.reduce((sum, n) => sum + ((menuOption(list, n) || {}).extra || 0), 0);
}

function pokePrice(menu, { size, proteine, fruttaVerdura, salse, topping }) {
  const limits = menu.pokeSizes[size];
  const c = menu.pokeComponents;
  return limits.price + Math.max(0, proteine.length - limits.proteine) * 2
    + extrasOf(c.proteine, proteine) + extrasOf(c.fruttaVerdura, fruttaVerdura)
    + extrasOf(c.salse, salse) + extrasOf(c.topping, topping);
}

function burgerPrice(menu, bb) {
  const b = menu.burger;
  return b.price + extrasOf(b.pane, bb.pane) + extrasOf(b.proteina, bb.proteina)
    + bb.extra.length + (bb.menu ? b.menuExtra : 0);
}

// "Label: a, b · Label: c" in { chiave: [valori] }; null se etichetta ignota o ripetuta
function parseDetail(detail, labels) {
  const out = {};
  for (const part of String(detail).split(' · ')) {
    const at = part.indexOf(': ');
    const label = part.slice(0, at);
    const key = at > 0 && Object.prototype.hasOwnProperty.call(labels, label) ? labels[label] : null;
    if (!key || out[key]) return null;
    const value = part.slice(at + 2);
    out[key] = key === 'menu' ? [value] : value.split(', ');   // il nome di una bibita contiene una virgola
  }
  return out;
}

function checkPoke(menu, item) {
  const size = (/^Poke (Small|Regular|Large)$/.exec(item.name) || [])[1];
  const d = parseDetail(item.detail, { Base: 'base', Proteine: 'proteine', Verdure: 'fruttaVerdura', Salse: 'salse', Topping: 'topping' });
  if (!size || !d || !d.base || !d.proteine) return null;
  const limits = menu.pokeSizes[size.toLowerCase()];
  const build = { size: size.toLowerCase() };
  for (const key of ['base', 'proteine', 'fruttaVerdura', 'salse', 'topping']) {
    const names = d[key] || [];
    if (!names.every(n => menuOption(menu.pokeComponents[key], n))) return null;
    // le proteine possono superare il totale (a pagamento), ma la stessa non più di limit volte
    if (key === 'proteine'
      ? names.some(n => names.filter(m => m === n).length > limits.proteine)
      : names.length > limits[key]) return null;
    build[key] = names;
  }
  return { name: item.name, detail: item.detail, price: pokePrice(menu, build) };
}

function checkBurger(menu, item) {
  const d = parseDetail(item.detail, { Pane: 'pane', Proteina: 'proteina', Verdure: 'verdure', Formaggio: 'formaggio', Salsa: 'salsa', Topping: 'topping', Extra: 'extra', 'Menù': 'menu' });
  if (!d || !d.pane || !d.proteina) return null;
  if (item.name !== (d.menu ? 'Hamburger Menù' : 'Hamburger')) return null;
  if (d.menu && !menu.burger.bevande.some(v => d.menu[0] === `${v} + patatine`)) return null;
  const build = { menu: !!d.menu };
  for (const key of ['pane', 'proteina', 'verdure', 'formaggio', 'salsa', 'topping', 'extra']) {
    const names = d[key] || [];
    if (!names.every(n => menuOption(menu.burger[key], n))) return null;
    if (names.length > (BURGER_LIMITS[key] || Infinity) || new Set(names).size !== names.length) return null;
    build[key] = names;
  }
  return { name: item.name, detail: item.detail, price: burgerPrice(menu, build) };
}

// La voce come la vuole il menù di oggi, o null
function expectedItem(menu, item) {
  const id = String(item.id);
  if (/^poke-[a-z0-9-]+$/.test(id)) return checkPoke(menu, item);
  if (/^burger-[a-z0-9-]+$/.test(id)) return checkBurger(menu, item);
  const [base, suffix, rest] = id.split('-');
  if (rest !== undefined) return null;
  const secondo = menu.secondiPiatti.find(m => m.id === base);
  if (secondo) {
    const cond = menu.condimenti.find(c => c.id === suffix);
    return cond ? { name: `${secondo.name} (${cond.name})`, detail: `Condimento: ${cond.name}`, price: secondo.price } : null;
  }
  const found = [menu.antipasti, menu.contorni, menu.primiPiatti, menu.pokeTradizonali].flat().find(m => m.id === base);
  if (!found) return null;
  if (suffix === undefined) return { name: found.name, detail: found.description || '', price: found.price };
  if (suffix === 'piastra' && found.piastra) return { name: `${found.name} (su piastra)`, detail: '', price: found.price + found.piastra };
  return null;
}

// Gli id finiscono nella pagina: solo lettere, cifre e trattini
const isItemId = id => typeof id === 'string' && id.length <= 60 && /^[a-z0-9]+(-[a-z0-9]+)*$/i.test(id);

const toCents = value => Math.round(Number(value) * 100);

function checkOrder(menu, items, total) {
  const fail = error => ({ ok: false, error });
  if (!Array.isArray(items) || !items.length || items.length > 100) return fail('Ordine vuoto o non valido.');
  const clean = [];
  let cents = 0;
  for (const item of items) {
    if (!item || typeof item.name !== 'string') return fail('Articolo non valido.');
    const expected = expectedItem(menu, item);
    const qty = item.qty;
    if (!expected || expected.name !== item.name || toCents(expected.price) !== toCents(item.price)
        || !Number.isInteger(qty) || qty < 1 || qty > 50) {
      return fail(`"${item.name.slice(0, 80)}" non corrisponde al menù di oggi. Rimuovilo e aggiungilo di nuovo.`);
    }
    const person = typeof item.person === 'string' ? item.person.slice(0, 40) : '';
    clean.push({ id: String(item.id), name: expected.name, price: expected.price, qty, detail: expected.detail, person });
    cents += toCents(expected.price) * qty;
  }
  if (cents !== toCents(total)) return fail('Il totale non corrisponde. Ricarica la pagina.');
  return { ok: true, items: clean, total: (cents / 100).toFixed(2) };
}

if (typeof module !== 'undefined') module.exports = { BURGER_LIMITS, pokePrice, burgerPrice, checkOrder, isItemId };
