let menu = null;
let cart = [];
let pokeBuilder = { size: 'regular', base: [], proteine: [], fruttaVerdura: [], salse: [], topping: [] };

// ── Favourites state ──────────────────────────────────────────────────────────
let _favourites     = [];   // array of favourite items from MongoDB
let _currentCode    = null; // currently entered customer code

document.addEventListener('DOMContentLoaded', async () => {
  await loadMenu();
  restoreCart();
  resumeRejectionPolling();
  setupNav();
  setupSizeSelector();
  setupCart();
  setupCustomerCode();
  setupNames();
  setupOrder();
  setupEmailMemory();
});

async function loadMenu() {
  const res = await fetch('/api/menu');
  menu = await res.json();
  renderPokeTradizonali();
  renderBuilderComponents();
  renderBurgerBuilder();
  renderMenuList('antipastiList',  menu.antipasti,     'antipasti');
  renderMenuList('contorniList',   menu.contorni,      'contorni');
  renderMenuList('primiList',      menu.primiPiatti,   'primiPiatti');
  renderSecondiList();
}

function setupNav() {
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-section').forEach(s => s.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('tab-' + tab).classList.add('active');
    });
  });
}

function renderPokeTradizonali() {
  const grid = document.getElementById('pokeTradizonaliGrid');
  grid.innerHTML = menu.pokeTradizonali.map(p => `
    <div class="poke-card">
      <h3>${p.name}</h3>
      <p class="desc">${p.description}</p>
      <div class="card-footer">
        <span class="price">€ ${p.price.toFixed(2).replace('.', ',')}</span>
        <button class="fav-btn ${isFavourite(p.id) ? 'fav-active' : ''}"
                onclick="toggleFavourite('${p.id}','${p.name.replace(/'/g,"\\'")}','pokeTradizonali',${p.price})"
                title="Aggiungi ai preferiti">♥</button>
        <button class="add-btn" onclick="addToCart({id:'${p.id}', name:'${p.name}', price:${p.price}, detail:'${p.description.replace(/'/g,"\\'")}', qty:1})">+ Aggiungi</button>
      </div>
    </div>
  `).join('');
}

function renderBuilderComponents() {
  const { base, proteine, fruttaVerdura, salse, topping } = menu.pokeComponents;
  document.getElementById('baseGrid').innerHTML       = base.map(b => `<span class="chip" data-cat="base" data-val="${b}">${b}</span>`).join('');
  document.getElementById('proteineGrid').innerHTML   = proteine.map(p => `<span class="chip${p.extra ? ' extra' : ''}" data-cat="proteine" data-val="${p.name}" data-extra="${p.extra}">${p.name}${p.extra ? ' +€' + p.extra : ''}</span>`).join('');
  const chipHtml = (cat, o) => { o = typeof o === 'string' ? { name: o, extra: 0 } : o; return `<span class="chip${o.extra ? ' extra' : ''}" data-cat="${cat}" data-val="${o.name}" data-extra="${o.extra}">${o.name}${o.extra ? ' +€' + o.extra : ''}</span>`; };
  document.getElementById('fruttaGrid').innerHTML     = fruttaVerdura.map(f => chipHtml('fruttaVerdura', f)).join('');
  document.getElementById('salseGrid').innerHTML      = salse.map(s => chipHtml('salse', s)).join('');
  document.getElementById('toppingGrid').innerHTML    = topping.map(t => `<span class="chip${t.extra ? ' extra' : ''}" data-cat="topping" data-val="${t.name}" data-extra="${t.extra}">${t.name}${t.extra ? ' +€' + t.extra : ''}</span>`).join('');
  document.querySelectorAll('.chip').forEach(chip => chip.addEventListener('click', () => toggleChip(chip)));
  updateBuilderQuotas();
}

function setupSizeSelector() {
  document.querySelectorAll('.size-opt').forEach(opt => {
    opt.addEventListener('click', () => {
      document.querySelectorAll('.size-opt').forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      pokeBuilder.size = opt.dataset.size;
      const limits = menu.pokeSizes[pokeBuilder.size];
      ['base','proteine','fruttaVerdura','salse','topping'].forEach(key => {
        const limit = limits[key];
        if (limit && pokeBuilder[key].length > limit) {
          pokeBuilder[key] = pokeBuilder[key].slice(0, limit);
          syncChipsUI(key);
        }
      });
      updateBuilderQuotas();
    });
  });
  document.querySelector('.size-opt[data-size="regular"]').classList.add('selected');
}

function setChipCount(chip, count) {
  chip.classList.toggle('selected', count > 0);
  const existing = chip.querySelector('.chip-count');
  if (existing) existing.remove();
  if (count > 1) {
    const badge = document.createElement('span');
    badge.className = 'chip-count';
    badge.textContent = '×' + count;
    chip.appendChild(badge);
  }
}

function toggleChip(chip) {
  const cat          = chip.dataset.cat;
  const val          = chip.dataset.val;
  const limits       = menu.pokeSizes[pokeBuilder.size];
  const limit        = limits[cat];
  const currentCount = pokeBuilder[cat].filter(v => v === val).length;
  const totalCount   = pokeBuilder[cat].length;

  if (cat === 'proteine') {
    // Cycle 0 → 1 → … → limit → 0 (extras charged at €2 each beyond limit)
    if (currentCount >= limit) {
      pokeBuilder[cat] = pokeBuilder[cat].filter(v => v !== val);
    } else {
      pokeBuilder[cat].push(val);
    }
  } else {
    if (currentCount === 0 && totalCount < limit) {
      pokeBuilder[cat].push(val);
    } else if (currentCount > 0 && totalCount < limit) {
      pokeBuilder[cat].push(val);
    } else if (currentCount > 0) {
      // At total limit or cycling back — remove all of this item
      pokeBuilder[cat] = pokeBuilder[cat].filter(v => v !== val);
    }
    // else: unselected and total at limit → do nothing
  }
  updateBuilderQuotas();
}

function syncChipsUI(cat) {
  document.querySelectorAll(`.chip[data-cat="${cat}"]`).forEach(chip => {
    const count = pokeBuilder[cat].filter(v => v === chip.dataset.val).length;
    setChipCount(chip, count);
  });
}

function updateBuilderQuotas() {
  const limits = menu.pokeSizes[pokeBuilder.size];
  [['base','baseQuota'],['proteine','proteineQuota'],['fruttaVerdura','fruttaQuota'],['salse','salseQuota'],['topping','toppingQuota']].forEach(([key, elId]) => {
    const el    = document.getElementById(elId);
    const count = pokeBuilder[key].length;
    const limit = limits[key];
    el.textContent = `${count}/${limit}`;
    el.classList.toggle('full', count >= limit);
  });
  document.querySelectorAll('.chip').forEach(chip => {
    const cat        = chip.dataset.cat;
    const limit      = limits[cat];
    const chipCount  = pokeBuilder[cat].filter(v => v === chip.dataset.val).length;
    const totalCount = pokeBuilder[cat].length;
    setChipCount(chip, chipCount);
    chip.classList.toggle('disabled', chipCount === 0 && cat !== 'proteine' && totalCount >= limit);
  });
  renderBuilderSummary();
}

function calcPokePrice(build = pokeBuilder) { return pokePrice(menu, build); }

function renderBuilderSummary() {
  const { base, proteine, fruttaVerdura, salse, topping, size } = pokeBuilder;
  const limits = menu.pokeSizes[size];
  const price = calcPokePrice();
  const parts = [];
  if (base.length)          parts.push(`🍚 ${base.join(', ')}`);
  if (proteine.length)      parts.push(`🐟 ${proteine.join(', ')}`);
  if (fruttaVerdura.length) parts.push(`🥗 ${fruttaVerdura.join(', ')}`);
  if (salse.length)         parts.push(`🫙 ${salse.join(', ')}`);
  if (topping.length)       parts.push(`✨ ${topping.join(', ')}`);
  document.getElementById('builderSummary').innerHTML =
    `<div style="margin-bottom:0.4rem">${parts.map(p => `<div style="margin-bottom:0.15rem;font-size:0.85rem">${p}</div>`).join('')}</div>` +
    `<strong style="color:var(--red)">€ ${price.toFixed(2).replace('.', ',')}</strong>`;
}

function pokeCartData() {
  const { base, proteine, fruttaVerdura, salse, topping, size } = pokeBuilder;
  if (!base.length || !proteine.length) { alert('Seleziona almeno una base e una proteina!'); return null; }
  const parts = [];
  if (base.length)          parts.push(`Base: ${base.join(', ')}`);
  if (proteine.length)      parts.push(`Proteine: ${proteine.join(', ')}`);
  if (fruttaVerdura.length) parts.push(`Verdure: ${fruttaVerdura.join(', ')}`);
  if (salse.length)         parts.push(`Salse: ${salse.join(', ')}`);
  if (topping.length)       parts.push(`Topping: ${topping.join(', ')}`);
  return { name: `Poke ${size.charAt(0).toUpperCase() + size.slice(1)}`, price: calcPokePrice(), detail: parts.join(' · ') };
}

document.getElementById('addPokeBtn').addEventListener('click', () => {
  const data = pokeCartData();
  if (!data) return;
  addToCart({ id: 'poke-' + Date.now(), name: data.name, price: data.price, detail: data.detail, qty: 1 });
  pokeBuilder = { size: pokeBuilder.size, base: [], proteine: [], fruttaVerdura: [], salse: [], topping: [] };
  document.querySelectorAll('.chip').forEach(c => { c.classList.remove('selected'); const b = c.querySelector('.chip-count'); if (b) b.remove(); });
  updateBuilderQuotas();
});

document.getElementById('favPokeBtn').addEventListener('click', () => {
  const data = pokeCartData();
  if (data) saveCustomFavourite('poke', data);
});

// ── renderMenuList — now includes ♥ favourite button ─────────────────────────
function renderMenuList(elId, items, category) {
  document.getElementById(elId).innerHTML = items.map(item => `
    <div class="menu-item">
      <span class="menu-item-name">${item.name}${item.piastra ? `<br><button class="add-btn" onclick="addToCart({id:'${item.id}-piastra', name:'${item.name.replace(/'/g,"\\'")} (su piastra)', price:${item.price + item.piastra}, detail:'', qty:1})">+ Su piastra € ${(item.price + item.piastra).toFixed(2).replace('.', ',')}</button>` : ''}</span>
      <span class="menu-item-price">€ ${item.price.toFixed(2).replace('.', ',')}</span>
      <div class="qty-ctrl">
        <button class="fav-btn ${isFavourite(item.id) ? 'fav-active' : ''}"
                onclick="toggleFavourite('${item.id}','${item.name.replace(/'/g,"\\'")}','${category}',${item.price})"
                title="Preferiti">♥</button>
        <button class="qty-btn" onclick="changeQty('${item.id}', -1)">−</button>
        <span class="qty-val" id="qty-${item.id}">0</span>
        <button class="qty-btn" onclick="changeQty('${item.id}', 1, '${item.name.replace(/'/g,"\\'")}', ${item.price})">+</button>
      </div>
    </div>
  `).join('');
}

// ── Secondi Piatti — richiedono la scelta di un condimento prima di aggiungere ──
function renderSecondiList() {
  document.getElementById('secondiList').innerHTML = menu.secondiPiatti.map(item => `
    <div class="menu-item">
      <span class="menu-item-name">${item.name}</span>
      <span class="menu-item-price">€ ${item.price.toFixed(2).replace('.', ',')}</span>
      <button class="add-btn" onclick="openCondimentoPicker('${item.id}','${item.name.replace(/'/g,"\\'")}',${item.price})">+ Aggiungi</button>
    </div>
  `).join('');
}

let _secondoDraft = null;

function openCondimentoPicker(id, name, price) {
  _secondoDraft = { id, name, price };
  document.getElementById('condimentoTitle').textContent = name;
  document.getElementById('condimentoGrid').innerHTML = menu.condimenti.map(c => `
    <span class="chip" data-cid="${c.id}" onclick="selectCondimento('${c.id}','${c.name.replace(/'/g,"\\'")}')">${c.name}</span>
  `).join('');
  document.getElementById('condimentoModal').classList.add('show');
}

function closeCondimentoPicker() {
  document.getElementById('condimentoModal').classList.remove('show');
  _secondoDraft = null;
}

function selectCondimento(condId, condName) {
  if (!_secondoDraft) return;
  addToCart({
    id:     `${_secondoDraft.id}-${condId}`,   // id composito: stesso secondo + condimento diverso restano righe distinte nel carrello
    name:   `${_secondoDraft.name} (${condName})`,
    price:  _secondoDraft.price,
    detail: `Condimento: ${condName}`,
    qty:    1,
  });
  closeCondimentoPicker();
}

function changeQty(id, delta, name, price) {
  const el      = document.getElementById('qty-' + id);
  const current = parseInt(el.textContent);
  const newVal  = Math.max(0, current + delta);
  el.textContent = newVal;
  if (delta > 0 && newVal === 1) {
    addToCart({ id, name, price, detail: '', qty: 1 });
  } else if (delta > 0) {
    const item = cart.find(c => c.id === id);
    if (item) { item.qty = newVal; updateCartUI(); }
  } else {
    if (newVal === 0) cart = cart.filter(c => c.id !== id);
    else { const item = cart.find(c => c.id === id); if (item) item.qty = newVal; }
    updateCartUI();
  }
}

function addToCart(item) {
  const existing = cart.find(c => c.id === item.id && !item.id.startsWith('poke-'));
  if (existing) { existing.qty = (existing.qty || 1) + 1; }
  else cart.push({ ...item, qty: item.qty || 1 });
  updateCartUI();
  const btn = document.getElementById('cartBtn');
  btn.style.transform = 'scale(1.15)';
  setTimeout(() => { btn.style.transform = ''; }, 200);
}

function removeFromCart(id) {
  cart = cart.filter(c => c.id !== id);
  const el = document.getElementById('qty-' + id);
  if (el) el.textContent = '0';
  updateCartUI();
}

// Voce salvata (storico o carrello) ricostruita col prezzo di oggi; null se non più ricostruibile
function currentItem(item) {
  const id = String(item.id);
  const { refunded, refundedAt, ...clean } = item;
  const custom = id.match(/^(poke|burger)-/);
  if (custom) {
    const d = {};
    String(item.detail || '').split(' · ').forEach(part => {
      const [label, values] = part.split(': ');
      if (values) d[label] = values.split(', ');
    });
    const fresh = { ...clean, id: `${custom[1]}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` };
    if (custom[1] === 'poke') {
      const size = (String(item.name).match(/small|regular|large/i) || [''])[0].toLowerCase();
      if (!menu.pokeSizes[size] || !d.Proteine) return null;
      return { ...fresh, price: calcPokePrice({ size, proteine: d.Proteine, fruttaVerdura: d.Verdure || [], salse: d.Salse || [], topping: d.Topping || [] }) };
    }
    if (!d.Pane || !d.Proteina) return null;
    return { ...fresh, price: calcBurgerPrice({ pane: d.Pane, proteina: d.Proteina, extra: d.Extra || [], menu: !!d['Menù'] }) };
  }
  if (!isItemId(id)) return null;
  const found = [menu.antipasti, menu.contorni, menu.primiPiatti, menu.secondiPiatti, menu.pokeTradizonali]
    .flat().find(m => m.id === id.split('-')[0]);
  // il nome deve coincidere: un id può passare a un altro piatto quando il menù cambia
  if (!found || (item.name !== found.name && !String(item.name).startsWith(found.name + ' ('))) return null;
  const piastra = id.endsWith('-piastra');
  if (piastra && !found.piastra) return null;
  return { ...clean, price: found.price + (piastra ? found.piastra : 0) };
}

function restoreCart() {
  try {
    cart = JSON.parse(localStorage.getItem('poke_cart') || '[]').map(currentItem).filter(Boolean);
  } catch (e) {
    cart = [];
  }
  cart.forEach(item => {
    const el = document.getElementById('qty-' + item.id);
    if (el) el.textContent = item.qty || 1;
  });
  updateCartUI();
}

function updateCartUI() {
  // un nome per porzione: se la quantità scende, i nomi in più si perdono
  cart.forEach(item => {
    if (!item.people && !item.person) return;
    item.people = peopleFor(item);
    delete item.person;
  });
  localStorage.setItem('poke_cart', JSON.stringify(cart));
  const count = cart.reduce((s, i) => s + (i.qty || 1), 0);
  const total = cart.reduce((s, i) => s + i.price * (i.qty || 1), 0);
  document.getElementById('cartCount').textContent    = count;
  document.getElementById('cartTotal').textContent    = `€ ${total.toFixed(2).replace('.', ',')}`;
  document.getElementById('cartTotalFinal').textContent = `€ ${total.toFixed(2).replace('.', ',')}`;
  const itemsEl = document.getElementById('cartItems');
  if (!cart.length) { itemsEl.innerHTML = '<p class="cart-empty">Il carrello è vuoto 🛒</p>'; return; }
  itemsEl.innerHTML = cart.map(item => `
    <div class="cart-item">
      <div class="cart-item-header">
        <span class="cart-item-name">${escHtml(item.name)}${item.qty > 1 ? ` ×${item.qty}` : ''}</span>
        <span class="cart-item-price">€ ${(item.price * (item.qty || 1)).toFixed(2).replace('.', ',')}</span>
      </div>
      ${item.detail ? `<p class="cart-item-detail">${escHtml(item.detail)}</p>` : ''}
      ${portionSelects(item)}
      <div class="cart-item-actions"><button class="remove-btn" data-id="${escHtml(item.id)}" onclick="removeFromCart(this.dataset.id)">✕ Rimuovi</button></div>
    </div>
  `).join('');
}

function setupCart() {
  document.getElementById('cartBtn').addEventListener('click', openCart);
  document.getElementById('closeCart').addEventListener('click', closeCart);
  document.getElementById('cartOverlay').addEventListener('click', closeCart);
  document.getElementById('closeCondimento').addEventListener('click', closeCondimentoPicker);
  document.getElementById('condimentoModal').addEventListener('click', (e) => {
    if (e.target.id === 'condimentoModal') closeCondimentoPicker();
  });
}

function openCart()  { document.getElementById('cartDrawer').classList.add('open');    document.getElementById('cartOverlay').classList.add('show'); }
function closeCart() { document.getElementById('cartDrawer').classList.remove('open'); document.getElementById('cartOverlay').classList.remove('show'); }

const SEND_FAILED = "Ordine non inviato. Se hai già pagato, contatta l'organizzatore.";
let _checkingPayment = false;

// ===== NOMI SU SATISPAY / PAYPAL, salvati sul dispositivo =====
const WALLET_APPS = { satispay: 'Satispay', paypal: 'PayPal' };
let _walletRequest = null;   // { name, method } mentre la finestra è aperta

function loadWallets() {
  try {
    const stored = JSON.parse(localStorage.getItem('poke_wallets') || '{}');
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch (e) {
    return {};
  }
}

function saveWallet(name, method, value) {
  localStorage.setItem('poke_wallets', JSON.stringify(withWallet(loadWallets(), name, method, value)));
}

function orderWallet(method) {
  return walletFor(loadWallets(), cleanName(document.getElementById('customerName').value), method);
}

function askWallet(method) {
  _walletRequest = { name: cleanName(document.getElementById('customerName').value), method };
  document.getElementById('walletLabel').textContent = `Il tuo nome esattamente come appare su ${WALLET_APPS[method]}`;
  document.getElementById('walletInput').value = '';
  document.getElementById('walletModal').classList.add('show');
  document.getElementById('walletInput').focus();
}

function setupWalletModal() {
  const modal = document.getElementById('walletModal');
  document.getElementById('walletCancel').addEventListener('click', () => modal.classList.remove('show'));
  document.getElementById('walletForm').addEventListener('submit', e => {
    e.preventDefault();
    const value = document.getElementById('walletInput').value.trim();
    if (!value || !_walletRequest) return;
    saveWallet(_walletRequest.name, _walletRequest.method, value);
    modal.classList.remove('show');
    startPayment(_walletRequest.method);   // il tocco su "Continua" permette di aprire l'app di pagamento
  });
}

// Controlla l'ordine sul server prima di aprire il pagamento
async function startPayment(method) {
  if (_checkingPayment) return;
  if (!cart.length) { alert('Il carrello è vuoto!'); return; }
  if (!validateName()) return;
  if (!orderWallet(method)) return askWallet(method);
  // la finestra va aperta subito nel tocco: dopo un await il telefono la blocca
  const win = isMobileDevice() ? window.open('', '_blank') : null;
  _checkingPayment = true;
  try {
    const total = cart.reduce((s, i) => s + i.price * (i.qty || 1), 0);
    const res = await fetch('/api/orders/check', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        items:         splitByPerson(cart, mainName()),
        total:         total.toFixed(2),
        customerName:  document.getElementById('customerName').value,
        customerEmail: document.getElementById('customerEmail').value.trim() || null,
        notes:         document.getElementById('orderNotes').value,
        payerName:     orderWallet(method),
      }),
    });
    if (!res.ok) throw new Error((await res.json()).error);
    (method === 'paypal' ? openPaypalModal : openSatispayModal)(win);
  } catch (e) {
    if (win) win.close();
    alert(e.message || 'Errore di connessione. Riprova.');
  } finally {
    _checkingPayment = false;
  }
}

async function submitOrder(paymentMethod) {
  const total = cart.reduce((s, i) => s + i.price * (i.qty || 1), 0);
  const res = await fetch('/api/orders', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      customerName:  document.getElementById('customerName').value,
      customerEmail: document.getElementById('customerEmail').value.trim() || null,
      items:        splitByPerson(cart, mainName()),
      total:       total.toFixed(2),
      notes:        document.getElementById('orderNotes').value,
      bacchette:    document.getElementById('bacchette').checked,
      paymentMethod: paymentMethod || 'unknown',
      payerName:     orderWallet(paymentMethod),
    }),
  });
  return { data: await res.json(), total };
}

function showSuccessModal(orderNumber, name, total, realOrderCount, paid) {
  document.getElementById('successTitle').textContent = paid ? 'Ordine confermato!' : 'Ordine in attesa di conferma';
  const modalText = document.getElementById('modalText');
  modalText.textContent = `Ordine #${realOrderCount || orderNumber}${name ? ` per ${name}` : ''} · € ${total.toFixed(2).replace('.', ',')}`;
  const state = document.createElement('div');
  state.textContent = paid ? 'Pagamento ricevuto: è in cucina.' : 'Andrà in cucina dopo la conferma del pagamento.';
  modalText.appendChild(state);
  if (realOrderCount) {
    const line = document.createElement('div');
    line.style.cssText = 'margin-top:0.6rem;font-weight:600';
    line.textContent = realOrderCount === 1
      ? '🎉 È il tuo primo ordine!'
      : `🎉 Con questo, hai effettuato ${realOrderCount} ordini`;
    modalText.appendChild(line);
  }
  document.getElementById('successModal').classList.add('show');
  cart = [];
  document.querySelectorAll('.qty-val').forEach(el => el.textContent = '0');
  updateCartUI();
  document.getElementById('customerEmail').value = '';
  document.getElementById('orderNotes').value    = '';
  document.getElementById('bacchette').checked   = false;
  useMainName();
}

function validateName() {
  const nameInput = document.getElementById('customerName');
  const nameError = document.getElementById('nameError');
  const name = nameInput.value.trim();
  if (!name) {
    nameInput.classList.add('field-error');
    nameError.classList.add('visible');
    nameInput.focus();
    nameInput.addEventListener('input', function clearErr() {
      if (nameInput.value.trim()) {
        nameInput.classList.remove('field-error');
        nameError.classList.remove('visible');
        nameInput.removeEventListener('input', clearErr);
      }
    });
    return false;
  }
  nameInput.classList.remove('field-error');
  nameError.classList.remove('visible');
  return true;
}

function setupOrder() {
  setupWalletModal();
  // Satispay
  document.getElementById('satispayBtn').addEventListener('click', () => startPayment('satispay'));
  document.getElementById('closeSatispay').addEventListener('click', closeSatispayModal);
  document.getElementById('satispayConfirm').addEventListener('click', async () => {
    const btn  = document.getElementById('satispayConfirm');
    btn.disabled = true; btn.querySelector('#satispayBtnText').textContent = 'Invio in corso...';
    const name = document.getElementById('customerName').value;
    try {
      const { data, total } = await submitOrder('satispay');
      if (data.success) { closeSatispayModal(); closeCart(); showSuccessModal(data.order.orderNumber, name, total, data.realOrderCount, data.order.paid); startRejectionPolling(data.order.id); }
      else alert(`${SEND_FAILED}\n${data.error || ''}`);
    } catch(e) { alert(SEND_FAILED); }
    btn.querySelector('#satispayBtnText').textContent = '✓ Ho pagato — Invia ordine';
    btn.disabled = false;
  });

  // PayPal
  document.getElementById('checkoutBtn').addEventListener('click', () => startPayment('paypal'));
  document.getElementById('closePaypal').addEventListener('click', closePaypalModal);
  document.getElementById('paypalConfirm').addEventListener('click', async () => {
    const btn  = document.getElementById('paypalConfirm');
    btn.disabled = true; btn.querySelector('#paypalBtnText').textContent = 'Invio in corso...';
    const name = document.getElementById('customerName').value;
    try {
      const { data, total } = await submitOrder('paypal');
      if (data.success) { closePaypalModal(); closeCart(); showSuccessModal(data.order.orderNumber, name, total, data.realOrderCount, data.order.paid); startRejectionPolling(data.order.id); }
      else alert(`${SEND_FAILED}\n${data.error || ''}`);
    } catch(e) { alert(SEND_FAILED); }
    btn.querySelector('#paypalBtnText').textContent = '✓ Ho pagato — Invia ordine';
    btn.disabled = false;
  });

  document.getElementById('modalClose').addEventListener('click', () => {
    document.getElementById('successModal').classList.remove('show');
  });
}

function isMobileDevice() {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
}

// ===== PAYPAL QR =====
const PAYPAL_ME = 'gabrielefelici98';
let _paypalTimerInterval = null;

function openPaypalModal(win) {
  const total     = cart.reduce((s, i) => s + i.price * (i.qty || 1), 0);
  const amount    = total.toFixed(2);
  const paypalUrl = `https://www.paypal.com/paypalme/${PAYPAL_ME}/${amount}EUR`;
  if (win) win.location = paypalUrl;
  document.getElementById('paypalAmount').textContent = `€ ${amount.replace('.', ',')}`;
  const container = document.getElementById('qrCanvas').parentElement;
  container.innerHTML = '<div id="qrCanvas"></div>';
  if (typeof QRCode !== 'undefined') {
    new QRCode(document.getElementById('qrCanvas'), { text: paypalUrl, width: 160, height: 160, colorDark: '#003087', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.H });
  } else {
    const el = document.getElementById('qrCanvas');
    el.style.cssText = 'width:160px;height:160px;display:flex;align-items:center;justify-content:center;font-size:11px;text-align:center;color:#003087;word-break:break-all;';
    el.textContent = paypalUrl;
  }
  const btn     = document.getElementById('paypalConfirm');
  const timerEl = document.getElementById('paypalTimer');
  btn.disabled = true; timerEl.style.display = 'flex';
  let remaining = 15; timerEl.textContent = remaining;
  clearInterval(_paypalTimerInterval);
  _paypalTimerInterval = setInterval(() => {
    remaining--; timerEl.textContent = remaining;
    if (remaining <= 0) { clearInterval(_paypalTimerInterval); btn.disabled = false; timerEl.style.display = 'none'; }
  }, 1000);
  document.getElementById('paypalModal').classList.add('show');
}

function closePaypalModal() {
  clearInterval(_paypalTimerInterval);
  document.getElementById('paypalModal').classList.remove('show');
}

// ===== SATISPAY QR =====
const SATISPAY_NAME = 'S6Y-CON--77B75E49-43A0-40D4-9D20-9620A9B11D88';
let _satispayTimerInterval = null;

function openSatispayModal(win) {
  const total       = cart.reduce((s, i) => s + i.price * (i.qty || 1), 0);
  const amount      = total.toFixed(2);
  const satispayUrl = `https://web.satispay.com/app/match/link/user/${SATISPAY_NAME}?amount=${amount*100}&currency=EUR`;
  if (win) win.location = satispayUrl;
  document.getElementById('satispayAmount').textContent = `€ ${amount.replace('.', ',')}`;
  const container = document.getElementById('satispayQrCanvas').parentElement;
  container.innerHTML = '<div id="satispayQrCanvas"></div>';
  if (typeof QRCode !== 'undefined') {
    new QRCode(document.getElementById('satispayQrCanvas'), { text: satispayUrl, width: 160, height: 160, colorDark: '#ff3d00', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.H });
  } else {
    const el = document.getElementById('satispayQrCanvas');
    el.style.cssText = 'width:160px;height:160px;display:flex;align-items:center;justify-content:center;font-size:11px;text-align:center;word-break:break-all;';
    el.textContent = satispayUrl;
  }
  const btn     = document.getElementById('satispayConfirm');
  const timerEl = document.getElementById('satispayTimer');
  btn.disabled = true; timerEl.style.display = 'flex';
  let remaining = 15; timerEl.textContent = remaining;
  clearInterval(_satispayTimerInterval);
  _satispayTimerInterval = setInterval(() => {
    remaining--; timerEl.textContent = remaining;
    if (remaining <= 0) { clearInterval(_satispayTimerInterval); btn.disabled = false; timerEl.style.display = 'none'; }
  }, 1000);
  document.getElementById('satispayModal').classList.add('show');
}

function closeSatispayModal() {
  clearInterval(_satispayTimerInterval);
  document.getElementById('satispayModal').classList.remove('show');
}

// ===== NOMI: principale e colleghi, salvati sul dispositivo =====
let _names = loadNames();

function loadNames() {
  let others = [];
  try {
    const list = JSON.parse(localStorage.getItem('poke_other_names') || '[]');
    if (Array.isArray(list)) others = list.map(cleanName).filter(Boolean);
  } catch (e) { /* dati corrotti: si riparte senza colleghi */ }
  return { main: cleanName(localStorage.getItem('poke_main_name')), others };
}

function saveNames(main, others) {
  _names = { main, others: [...new Set(others.map(cleanName).filter(n => n && n !== main))] };
  localStorage.setItem('poke_main_name', _names.main);
  localStorage.setItem('poke_other_names', JSON.stringify(_names.others));
}

// Il nome scritto nell'ordine vince su quello salvato
function mainName() {
  return document.getElementById('customerName').value.trim() || _names.main;
}

function useMainName() {
  document.getElementById('customerName').value = _names.main;
  document.getElementById('namesBtnLabel').textContent = _names.main;
  resetCodeUI();
  if (_names.main) lookupCode(_names.main);
}

function portionSelects(item) {
  const main = mainName();
  const people = peopleFor(item);
  return people.map((who, i) => {
    const names = [...new Set([..._names.others, who])].filter(n => n && n !== main);
    return `<label class="portion-person">Per${people.length > 1 ? ' (' + (i + 1) + ')' : ''}:
      <select data-id="${escHtml(item.id)}" data-i="${i}" onchange="setPerson(this)">
        <option value="">${escHtml(main || 'Io')}</option>
        ${names.map(n => `<option value="${escHtml(n)}"${n === who ? ' selected' : ''}>${escHtml(n)}</option>`).join('')}
        <option value="__new">+ Nuovo nome</option>
      </select></label>`;
  }).join('');
}

function setPerson(select) {
  const item = cart.find(c => c.id === select.dataset.id);
  if (!item) return;
  let who = select.value;
  if (who === '__new') {
    who = cleanName(prompt('Nome del collega:'));
    if (!who) return updateCartUI();
    saveNames(_names.main, [..._names.others, who]);
  }
  const people = peopleFor(item);
  people[select.dataset.i] = who === mainName() ? '' : who;
  item.people = people;
  delete item.person;
  updateCartUI();
}

function addNameRow(value) {
  const row = document.createElement('div');
  row.className = 'name-row';
  const field = (cls, label, text, max) => {
    const el = document.createElement('input');
    el.className = cls;
    el.maxLength = max;
    el.value = text;
    el.placeholder = label;
    el.setAttribute('aria-label', label);
    return el;
  };
  const input = field('name-input', 'Nome del collega', value, 40);
  const wallets = loadWallets();
  const accounts = Object.entries(WALLET_APPS).map(([method, app]) =>
    field('wallet-' + method, `Nome su ${app}`, walletFor(wallets, value, method), 60));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '✕';
  remove.setAttribute('aria-label', 'Rimuovi collega');
  remove.addEventListener('click', () => row.remove());
  row.append(input, remove, ...accounts);
  document.getElementById('otherNames').appendChild(row);
  return input;
}

function openNamesModal() {
  document.getElementById('mainNameInput').value = _names.main;
  const wallets = loadWallets();
  document.getElementById('mainSatispay').value = walletFor(wallets, _names.main, 'satispay');
  document.getElementById('mainPaypal').value   = walletFor(wallets, _names.main, 'paypal');
  document.getElementById('otherNames').innerHTML = '';
  _names.others.forEach(addNameRow);
  document.getElementById('namesCancel').hidden = !_names.main;   // al primo accesso il nome è obbligatorio
  document.getElementById('namesModal').classList.add('show');
  document.getElementById('mainNameInput').focus();
}

function setupNames() {
  const modal = document.getElementById('namesModal');
  document.getElementById('namesBtn').addEventListener('click', openNamesModal);
  document.getElementById('namesCancel').addEventListener('click', () => modal.classList.remove('show'));
  document.getElementById('addNameBtn').addEventListener('click', () => addNameRow('').focus());
  document.getElementById('customerName').addEventListener('input', updateCartUI);
  document.getElementById('namesForm').addEventListener('submit', e => {
    e.preventDefault();
    const main = cleanName(document.getElementById('mainNameInput').value);
    if (!main) return document.getElementById('mainNameInput').focus();
    const rows = [...document.querySelectorAll('#otherNames .name-row')];
    saveNames(main, rows.map(row => row.querySelector('.name-input').value));
    saveWallet(main, 'satispay', document.getElementById('mainSatispay').value);
    saveWallet(main, 'paypal',   document.getElementById('mainPaypal').value);
    rows.forEach(row => {
      const name = cleanName(row.querySelector('.name-input').value);
      if (name && name !== main) Object.keys(WALLET_APPS).forEach(m => saveWallet(name, m, row.querySelector('.wallet-' + m).value));
    });
    modal.classList.remove('show');
    useMainName();
    updateCartUI();
  });
  useMainName();
  updateCartUI();
  if (!_names.main) openNamesModal();
}

// ===== CUSTOMER CODE & HISTORY =====
let _currentHistory = null;
let _nameDebounce   = null;

function setupCustomerCode() {
  const nameInput = document.getElementById('customerName');

  nameInput.addEventListener('input', () => {
    clearTimeout(_nameDebounce);
    const val = nameInput.value.trim();
    if (!val) { resetCodeUI(); return; }
    if (val.length >= 2) {
      _nameDebounce = setTimeout(() => lookupCode(val), 450);
    } else {
      resetCodeUI();
    }
  });
}

function resetCodeUI() {
  const panel = document.getElementById('historyPanel');
  panel.style.display = 'none';
  panel.innerHTML     = '';
  _currentHistory     = null;
  _currentCode        = null;
  _favourites         = [];
  refreshFavouriteButtons();
}

async function lookupCode(name) {
  const panel = document.getElementById('historyPanel');
  try {
    const res  = await fetch(`/api/customer/${encodeURIComponent(name)}`);
    const data = await res.json();
    _currentCode = name;
    _favourites  = data.favourites || [];
    refreshFavouriteButtons();
    if (data.found && data.history.length > 0) {
      _currentHistory = data.history;
      renderHistoryPanel(data.history, panel);
      panel.style.display = 'block';
    } else {
      _currentHistory = null;
      panel.style.display = 'none';
    }
  } catch (e) {
    console.error('Errore lookupCode:', e);
    resetCodeUI();
  }
}

function renderHistoryPanel(history, panel) {
  const sorted    = [...history].sort((a, b) => new Date(b.date) - new Date(a.date));
  const lastOrder = sorted[0];

  const rows = [lastOrder].map((order, idx) => {
    const date         = new Date(order.date);
    const dateStr      = date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' });
    const timeStr      = date.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const itemsSummary = order.items.map(i => i.name + (i.qty > 1 ? ' ×' + i.qty : '')).join(', ');
    return `
      <div class="history-order">
        <div class="history-order-header">
          <span class="history-order-meta">Ordine #${order.orderNumber} · ${dateStr} ${timeStr}</span>
          <span class="history-order-total">€ ${parseFloat(order.total).toFixed(2).replace('.', ',')}</span>
        </div>
        <p class="history-order-items">${escHtml(itemsSummary)}</p>
        <button class="history-reorder-btn" onclick="reorder(${idx})">↩ Riordina</button>
      </div>
    `;
  }).join('');

  const favSection = _favourites.length ? `
    <p class="history-panel-title" style="margin-top:1rem">❤️ I tuoi preferiti</p>
    <div class="fav-list">
      ${_favourites.map(f => `
        <div class="fav-item">
          <div class="fav-item-info">
            <span class="fav-item-name">${escHtml(f.name)}</span>
            ${f.detail ? `<span class="fav-item-detail">${escHtml(f.detail)}</span>` : ''}
          </div>
          <span class="fav-item-price">${(i => i ? '€ ' + i.price.toFixed(2).replace('.', ',') : 'non disponibile')(favouriteItem(f))}</span>
          <button class="add-btn" data-id="${escHtml(f.itemId)}" onclick="addFavouriteById(this.dataset.id)">+ Aggiungi</button>
          <button class="remove-fav-btn" data-id="${escHtml(f.itemId)}" onclick="removeFavouriteById(this.dataset.id)">✕</button>
        </div>
      `).join('')}
    </div>
  ` : '';

  panel.innerHTML = `
    <p class="history-panel-title">👋 Bentornato! Il tuo ultimo ordine</p>
    ${rows}
    ${favSection}
  `;
}

function reorder(historyIdx) {
  if (!_currentHistory) return;
  const sorted = [..._currentHistory].sort((a, b) => new Date(b.date) - new Date(a.date));
  const order  = sorted[historyIdx];
  if (!order || !order.items) return;
  const wanted  = order.items.filter(i => !i.refunded);
  const items   = wanted.map(currentItem).filter(Boolean);
  if (items.length < wanted.length) alert('Alcuni articoli non sono più nel menù e non sono stati aggiunti.');
  if (!items.length) return;
  const btn = event.target;
  items.forEach(item => {
    const people = peopleFor(item).map(p => p === mainName() ? '' : p);
    delete item.person;
    const existing = cart.find(c => c.id === item.id);
    if (existing) {
      existing.people = [...peopleFor(existing), ...people];
      existing.qty = (existing.qty || 1) + (item.qty || 1);
    }
    else cart.push({ ...item, people });
    const qtyEl = document.getElementById('qty-' + item.id);
    if (qtyEl) {
      const current = parseInt(qtyEl.textContent) || 0;
      qtyEl.textContent = current + (item.qty || 1);
    }
  });
  if (order.notes)     document.getElementById('orderNotes').value  = order.notes;
  if (order.bacchette) document.getElementById('bacchette').checked = true;
  updateCartUI();
  btn.textContent = '✓ Aggiunto!';
  btn.style.background = 'var(--green)';
  setTimeout(() => { btn.textContent = '↩ Riordina'; btn.style.background = ''; }, 1500);
}

// ===== FAVOURITES =============================================================

function escHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

// Save a custom-built poke/burger as a favourite. data = { name, price, detail } (cart-item shape).
async function saveCustomFavourite(type, data) {
  if (!_currentCode) {
    alert('Inserisci il tuo nome per salvare i preferiti!');
    return;
  }
  const defaultLabel = `${data.name} personalizzato`;
  const label = (prompt('Dai un nome al tuo preferito:', defaultLabel) || '').trim();
  if (!label) return;
  const itemId = `custom-${type}-${Date.now()}`;
  try {
    const res = await fetch(`/api/customer/${encodeURIComponent(_currentCode)}/favourites`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        itemId,
        name:     label.slice(0, 60),
        category: type === 'poke' ? 'customPoke' : 'customBurger',
        price:    data.price,
        detail:   data.detail,
        config:   { type, cartName: data.name },
      }),
    });
    const out = await res.json();
    _favourites = out.favourites || _favourites;
    const panel = document.getElementById('historyPanel');
    if (panel.style.display !== 'none' && _currentHistory) renderHistoryPanel(_currentHistory, panel);
    alert('♥ Salvato nei preferiti!');
  } catch (err) {
    console.error('Save custom favourite error:', err);
    alert('Errore nel salvataggio. Riprova.');
  }
}

// Preferito col prezzo di oggi; null se non più disponibile
function favouriteItem(f) {
  const type = f.config && f.config.type;
  // custom poke/burger: currentItem assegna un id unico 'poke-'/'burger-' che la cucina riconosce
  return currentItem(type
    ? { id: `${type}-`, name: f.config.cartName || f.name, detail: f.detail || '', qty: 1 }
    : { id: f.itemId, name: f.name, detail: '', qty: 1 });
}

function addFavouriteById(itemId) {
  const f = _favourites.find(x => x.itemId === itemId);
  if (!f) return;
  const item = favouriteItem(f);
  if (!item) { alert('Questo preferito non è più disponibile.'); return; }
  if (f.config && f.config.type) addToCart(item);
  else addFavouriteToCart(item.id, item.name, item.price);
}

function removeFavouriteById(itemId) {
  const f = _favourites.find(x => x.itemId === itemId);
  if (f) toggleFavourite(f.itemId, f.name, f.category, f.price);
}

function isFavourite(itemId) {
  return _favourites.some(f => f.itemId === itemId);
}

async function toggleFavourite(itemId, name, category, price) {
  if (!_currentCode) {
    alert('Inserisci il tuo nome per salvare i preferiti!');
    return;
  }
  const alreadyFav = isFavourite(itemId);
  try {
    if (alreadyFav) {
      const res  = await fetch(`/api/customer/${encodeURIComponent(_currentCode)}/favourites/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
      const data = await res.json();
      _favourites = data.favourites || [];
    } else {
      const res  = await fetch(`/api/customer/${encodeURIComponent(_currentCode)}/favourites`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ itemId, name, category, price }),
      });
      const data = await res.json();
      _favourites = data.favourites || [];
    }
    refreshFavouriteButtons();
    const panel = document.getElementById('historyPanel');
    if (panel.style.display !== 'none' && _currentHistory) {
      renderHistoryPanel(_currentHistory, panel);
    }
  } catch (err) {
    console.error('Favourite toggle error:', err);
  }
}

function refreshFavouriteButtons() {
  document.querySelectorAll('.fav-btn').forEach(btn => {
    const onclick = btn.getAttribute('onclick') || '';
    const match   = onclick.match(/toggleFavourite\('([^']+)'/);
    if (!match) return;
    btn.classList.toggle('fav-active', isFavourite(match[1]));
  });
}

function addFavouriteToCart(itemId, name, price) {
  addToCart({ id: itemId, name, price, detail: '', qty: 1 });
  const el = document.getElementById('qty-' + itemId);
  if (el) {
    const current = parseInt(el.textContent) || 0;
    el.textContent = current + 1;
  }
}

// ===== DEADLINE COUNTDOWN (11:00) =============================================
(function() {
  const DEADLINE_HOUR = 11;
  const DEADLINE_MIN  = 0;

  function getDeadline() {
    const now = new Date();
    const d   = new Date(now);
    d.setHours(DEADLINE_HOUR, DEADLINE_MIN, 0, 0);
    if (now >= d) d.setDate(d.getDate() + 1);
    return d;
  }

  function getWindowStart() {
    const d = getDeadline();
    const s = new Date(d);
    s.setHours(8, 0, 0, 0);
    if (s > d) s.setDate(s.getDate() - 1);
    return s;
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function tick() {
    const now      = new Date();
    const deadline = getDeadline();
    const winStart = getWindowStart();
    const bar      = document.getElementById('deadlineBar');
    const countdown= document.getElementById('deadlineCountdown');
    const progress = document.getElementById('deadlineProgress');
    const icon     = document.getElementById('deadlineIcon');

    const totalMs = deadline - winStart;
    const leftMs  = deadline - now;

    if ((leftMs / 3600000) > 6) {
      countdown.textContent  = 'CHIUSO';
      progress.style.width   = '0%';
      bar.className          = 'deadline-bar closed';
      icon.textContent       = '🔒';
      return;
    }

    const h = Math.floor(leftMs / 3600000);
    const m = Math.floor((leftMs % 3600000) / 60000);
    const s = Math.floor((leftMs % 60000) / 1000);
    countdown.textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;

    const pct = Math.max(0, Math.min(100, (leftMs / totalMs) * 100));
    progress.style.width = pct + '%';

    const minsLeft = leftMs / 60000;
    bar.classList.remove('warn', 'urgent', 'closed');
    if (minsLeft <= 10) {
      bar.classList.add('urgent'); icon.textContent = '🚨';
    } else if (minsLeft <= 30) {
      bar.classList.add('warn');   icon.textContent = '⚠️';
    } else {
      icon.textContent = '⏰';
    }
  }

  tick();
  setInterval(tick, 1000);
})();

// ===== EMAIL MEMORY ===========================================================

function setupEmailMemory() {
  const emailInput = document.getElementById('customerEmail');
  if (!emailInput) return;

  // Restore saved email
  const saved = localStorage.getItem('poke_customer_email');
  if (saved) emailInput.value = saved;

  // Save on every change
  emailInput.addEventListener('input', () => {
    const val = emailInput.value.trim();
    if (val) localStorage.setItem('poke_customer_email', val);
    else     localStorage.removeItem('poke_customer_email');
  });
}

// ===== REJECTION POLLING ======================================================

let _pendingOrderId   = null;
let _rejectionPoller  = null;
const POLL_INTERVAL   = 10000; // 10 seconds

function startRejectionPolling(orderId) {
  _pendingOrderId = orderId;
  localStorage.setItem('poke_pending_order', orderId);
  stopRejectionPolling();
  _rejectionPoller = setInterval(checkForRejection, POLL_INTERVAL);
  showOrderState('⏳ Ordine in attesa di conferma');
  checkForRejection();
}

function showOrderState(text) {
  const el = document.getElementById('orderState');
  el.textContent = text;
  el.hidden = !text;
}

function resumeRejectionPolling() {
  const orderId = localStorage.getItem('poke_pending_order');
  if (!orderId) return;
  startRejectionPolling(orderId);
}

function finishRejectionPolling() {
  stopRejectionPolling();
  localStorage.removeItem('poke_pending_order');
}

function stopRejectionPolling() {
  if (_rejectionPoller) { clearInterval(_rejectionPoller); _rejectionPoller = null; }
}

async function checkForRejection() {
  if (!_pendingOrderId) return;
  try {
    const res  = await fetch(`/api/orders/${_pendingOrderId}/status-check`);
    if (res.status === 404) {   // server riavviato: ordine perso
      showOrderState("⚠️ Ordine non più presente. Se hai pagato, contatta l'organizzatore.");
      return finishRejectionPolling();
    }
    if (!res.ok) return;
    const data = await res.json();
    if (data.status === 'rejected') {
      finishRejectionPolling();
      showOrderState('');
      showRejectionModal(data);
    } else if (data.paid) {
      finishRejectionPolling();
      showOrderState('✅ Ordine confermato: è in cucina.');
    }
  } catch (e) { /* ignore network errors */ }
}

function showRejectionModal(order) {
  const reasonText = order.rejectionReason
    ? `Motivo: <em>${escHtml(order.rejectionReason)}</em>`
    : '';
  document.getElementById('rejectedModalText').innerHTML =
    `Il tuo ordine <strong>#${String(order.orderNumber).padStart(3,'0')}</strong> è stato rifiutato.${reasonText ? '<br>' + reasonText : ''}`;

  const payMethod = order.paymentMethod || '';
  let refundHTML = '';
  if (payMethod === 'paypal') {
    refundHTML = `<div class="refund-box refund-paypal">
      <strong>💳 Rimborso PayPal</strong><br>
      Il rimborso verrà accreditato automaticamente sul tuo Paypal entro 24 ore.
      Per assistenza scrivi a <a href="mailto:pygabba@gmail.com">Gabriele Felici</a>
    </div>`;
  } else if (payMethod === 'satispay') {
    refundHTML = `<div class="refund-box refund-satispay">
      <strong>💸 Rimborso Satispay</strong><br>
      Il rimborso verrà accreditato automaticamente sul tuo Satispay entro 24 ore.
      Per assistenza scrivi a <a href="mailto:pygabba@gmail.com">Gabriele Felici</a>
    </div>`;
  }
  document.getElementById('rejectedRefundInfo').innerHTML = refundHTML;
  document.getElementById('rejectedModal').classList.add('show');
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('rejectedModalClose').addEventListener('click', () => {
    document.getElementById('rejectedModal').classList.remove('show');
  });
});


// ── Hamburger componibile ─────────────────────────────────────────────────────
let burgerBuilder = null;

function resetBurger() {
  burgerBuilder = { pane: [], proteina: [], verdure: [], formaggio: [], salsa: [], topping: [], extra: [], menu: false, bevanda: 'Bibita' };
}

function burgerOpt(o) { return typeof o === 'string' ? { name: o, extra: 0 } : o; }

function renderBurgerBuilder() {
  resetBurger();
  const b = menu.burger;
  const render = (cat, list, flatExtra) => {
    document.getElementById('burger-' + cat + 'Grid').innerHTML = list.map(burgerOpt).map(o => {
      const x = flatExtra || o.extra;
      return `<span class="chip burger-chip${x ? ' extra' : ''}" data-bcat="${cat}" data-val="${o.name}" data-extra="${x}">${o.name}${x ? ' +€' + x : ''}</span>`;
    }).join('');
  };
  render('pane', b.pane);
  render('proteina', b.proteina);
  render('verdure', b.verdure);
  render('formaggio', b.formaggio);
  render('salsa', b.salsa);
  render('topping', b.topping);
  render('extra', b.extra, 1);
  document.getElementById('burgerMenuPrice').textContent = '+ € ' + b.menuExtra.toFixed(2).replace('.', ',');
  document.getElementById('burgerBevanda').innerHTML = b.bevande.map(v => `<option value="${v}">${v}</option>`).join('');
  document.querySelectorAll('.burger-chip').forEach(chip => chip.addEventListener('click', () => toggleBurgerChip(chip)));
  document.getElementById('burgerMenuCheck').addEventListener('change', e => { burgerBuilder.menu = e.target.checked; updateBurgerUI(); });
  document.getElementById('burgerBevanda').addEventListener('change', e => { burgerBuilder.bevanda = e.target.value; updateBurgerUI(); });
  document.getElementById('addBurgerBtn').addEventListener('click', addBurgerToCart);
  document.getElementById('favBurgerBtn').addEventListener('click', () => {
    const data = burgerCartData();
    if (data) saveCustomFavourite('burger', data);
  });
  updateBurgerUI();
}

function toggleBurgerChip(chip) {
  const cat = chip.dataset.bcat, val = chip.dataset.val;
  const list = burgerBuilder[cat];
  const limit = BURGER_LIMITS[cat];
  const i = list.indexOf(val);
  if (i >= 0) list.splice(i, 1);
  else if (!limit) list.push(val);                       // extra: nessun limite
  else if (limit === 1) burgerBuilder[cat] = [val];      // scelta singola: sostituisce
  else if (list.length < limit) list.push(val);
  updateBurgerUI();
}

function calcBurgerPrice(bb = burgerBuilder) { return burgerPrice(menu, bb); }

function burgerDetail() {
  const bb = burgerBuilder;
  const parts = [];
  if (bb.pane.length)      parts.push(`Pane: ${bb.pane.join(', ')}`);
  if (bb.proteina.length)  parts.push(`Proteina: ${bb.proteina.join(', ')}`);
  if (bb.verdure.length)   parts.push(`Verdure: ${bb.verdure.join(', ')}`);
  if (bb.formaggio.length) parts.push(`Formaggio: ${bb.formaggio.join(', ')}`);
  if (bb.salsa.length)     parts.push(`Salsa: ${bb.salsa.join(', ')}`);
  if (bb.topping.length)   parts.push(`Topping: ${bb.topping.join(', ')}`);
  if (bb.extra.length)     parts.push(`Extra: ${bb.extra.join(', ')}`);
  if (bb.menu)             parts.push(`Menù: ${bb.bevanda} + patatine`);
  return parts.join(' · ');
}

function updateBurgerUI() {
  const bb = burgerBuilder;
  [['pane','burger-paneQuota'],['proteina','burger-proteinaQuota'],['verdure','burger-verdureQuota'],['formaggio','burger-formaggioQuota'],['salsa','burger-salsaQuota'],['topping','burger-toppingQuota']].forEach(([k, id]) => {
    const el = document.getElementById(id);
    el.textContent = `${bb[k].length}/${BURGER_LIMITS[k]}`;
    el.classList.toggle('full', bb[k].length >= BURGER_LIMITS[k]);
  });
  document.querySelectorAll('.burger-chip').forEach(chip => {
    const cat = chip.dataset.bcat, limit = BURGER_LIMITS[cat];
    const sel = bb[cat].includes(chip.dataset.val);
    chip.classList.toggle('selected', sel);
    chip.classList.toggle('disabled', !sel && limit > 1 && bb[cat].length >= limit);
  });
  document.getElementById('burgerBevandaWrap').style.display = bb.menu ? '' : 'none';
  const detail = burgerDetail();
  document.getElementById('burgerSummary').innerHTML =
    (detail ? `<div style="margin-bottom:0.4rem;font-size:0.85rem">${detail.split(' · ').join('<br>')}</div>` : '') +
    `<strong style="color:var(--red)">€ ${calcBurgerPrice().toFixed(2).replace('.', ',')}</strong>`;
}

function burgerCartData() {
  const bb = burgerBuilder;
  if (!bb.pane.length || !bb.proteina.length) { alert('Seleziona almeno il pane e una proteina!'); return null; }
  if (bb.verdure.length < BURGER_LIMITS.verdure && !confirm('Hai scelto meno di 2 verdure. Continuare?')) return null;
  return { name: bb.menu ? 'Hamburger Menù' : 'Hamburger', price: calcBurgerPrice(), detail: burgerDetail() };
}

function addBurgerToCart() {
  const data = burgerCartData();
  if (!data) return;
  addToCart({ id: 'burger-' + Date.now(), name: data.name, price: data.price, detail: data.detail, qty: 1 });
  resetBurger();
  updateBurgerUI();
  document.getElementById('burgerMenuCheck').checked = false;
}
