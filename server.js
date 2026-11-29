require('dotenv').config();
const express   = require('express');
const session   = require('express-session');
const { v4: uuidv4 } = require('uuid');
const path      = require('path');
const mongoose  = require('mongoose');
const nodemailer = require('nodemailer');
const MongoStore = require('connect-mongo');
const Customer  = require('./models/Customer');
const menu      = require('./lib/menu');
const { checkOrder, isItemId } = require('./public/js/pricing');
const axios = require('axios');
const { requireKey } = require('./lib/auth');
const { createPayments } = require('./lib/payments');

const url = `https://poke-whp.onrender.com/`; // Render URL
const interval = 300000; // Interval in milliseconds (300 seconds)

//Reloader Function
function reloadWebsite() {
  axios.get(url)
    .then(response => {
      console.log(`Reloaded at ${new Date().toISOString()}: Status Code ${response.status}`);
    })
    .catch(error => {
      console.error(`Error reloading at ${new Date().toISOString()}:`, error.message);
    });
}

setInterval(reloadWebsite, interval);

const app  = express();
const PORT = process.env.PORT || 3000;

// ── MongoDB connection ────────────────────────────────────────────────────────
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('✅  MongoDB connected!'))
  .catch(err => { console.error('❌  MongoDB connection error:', err.message); process.exit(1); });

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'pokewhirlpool-secret',
  resave: false,
  saveUninitialized: false,
  store: MongoStore.create({ mongoUrl: process.env.MONGO_URI }),
}));

const adminOnly = requireKey(process.env.ADMIN_KEY);
if (!process.env.ADMIN_KEY) console.warn('⚠️  ADMIN_KEY not set — kitchen actions disabled.');

const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// ── Mailer (Brevo HTTPS API — works on Render) ───────────────────────────────
async function sendRejectionEmail({ to, orderNumber, reason, paymentMethod }) {
  if (!to) return;
  if (!process.env.BREVO_API_KEY) {
    console.warn('⚠️  BREVO_API_KEY not set — rejection emails disabled.');
    return;
  }

  const refundNote = paymentMethod === 'paypal'
    ? 'Il rimborso verrà accreditato automaticamente sul tuo PayPal entro 24 ore.'
    : paymentMethod === 'satispay'
    ? 'Il rimborso verrà accreditato automaticamente sul tuo Satispay entro 24 ore.'
    : 'Contattaci per il rimborso.';

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto">
      <h2 style="color:#e8253a">❌ Ordine Rifiutato</h2>
      <p>Ci dispiace, il tuo ordine <strong>#${String(orderNumber).padStart(3,'0')}</strong> è stato rifiutato.</p>
      ${reason ? `<p><strong>Motivo:</strong> ${escHtml(reason)}</p>` : ''}
      <div style="background:#fff8f8;border:1px solid #fdd;border-radius:8px;padding:12px;margin-top:16px">
        <strong>💸 Rimborso</strong><br>${refundNote}
      </div>
      <p style="margin-top:20px;color:#888;font-size:0.85rem">Per assistenza rispondi a questa email.</p>
    </div>`;

  await axios.post(
    'https://api.brevo.com/v3/smtp/email',
    {
      sender:      { name: 'Poke Whirlpool', email: process.env.BREVO_FROM },
      to:          [{ email: to }],
      subject:     `Il tuo ordine #${String(orderNumber).padStart(3,'0')} è stato rifiutato`,
      htmlContent: html,
    },
    {
      headers: {
        'api-key':      process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    }
  );
}

async function sendItemRefundEmail({ to, orderNumber, itemName, paymentMethod }) {
  if (!to) return;
  if (!process.env.BREVO_API_KEY) {
    console.warn('⚠️  BREVO_API_KEY not set — refund emails disabled.');
    return;
  }

  const refundNote = paymentMethod === 'paypal'
    ? 'Il rimborso verrà accreditato automaticamente sul tuo PayPal entro 24 ore.'
    : paymentMethod === 'satispay'
    ? 'Il rimborso verrà accreditato automaticamente sul tuo Satispay entro 24 ore.'
    : 'Contattaci per il rimborso.';

  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto">
      <h2 style="color:#e8253a">💸 Articolo rimborsato</h2>
      <p>Il seguente articolo del tuo ordine <strong>#${String(orderNumber).padStart(3,'0')}</strong> è stato rimborsato:</p>
      <p><strong>${escHtml(itemName)}</strong></p>
      <div style="background:#fff8f8;border:1px solid #fdd;border-radius:8px;padding:12px;margin-top:16px">
        <strong>💸 Rimborso</strong><br>${refundNote}
      </div>
      <p style="margin-top:20px;color:#888;font-size:0.85rem">Per assistenza rispondi a questa email.</p>
    </div>`;

  await axios.post(
    'https://api.brevo.com/v3/smtp/email',
    {
      sender:      { name: 'Poke Whirlpool', email: process.env.BREVO_FROM },
      to:          [{ email: to }],
      subject:     `Rimborso per un articolo dell'ordine #${String(orderNumber).padStart(3,'0')}`,
      htmlContent: html,
    },
    {
      headers: {
        'api-key':      process.env.BREVO_API_KEY,
        'Content-Type': 'application/json',
      },
    }
  );
}

// ── In-memory orders (same as before) ────────────────────────────────────────
const orders = [];
const payments = createPayments();

// ── Static pages ──────────────────────────────────────────────────────────────
app.get('/',        (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/kitchen', (req, res) => res.sendFile(path.join(__dirname, 'public', 'kitchen.html')));

// ── Menu ──────────────────────────────────────────────────────────────────────
app.get('/api/menu', (req, res) => res.json(menu));

// ── Orders ────────────────────────────────────────────────────────────────────
// A "real" order = not rejected and with at least one item that wasn't refunded.
function isRealHistoryEntry(e) {
  if (!e || e.rejected) return false;
  const items = e.items || [];
  return items.length === 0 || items.some(i => !i.refunded);
}
function countRealOrders(doc, customer) {
  return (doc.orderHistory || []).filter(e => e.customer === customer && isRealHistoryEntry(e)).length;
}
// Fallback when MongoDB is unavailable: count from this session's in-memory orders.
function countRealOrdersInMemory(customer) {
  return orders.filter(o => o.customerName === customer && o.status !== 'rejected' && (o.items || []).some(i => !i.refunded)).length;
}

const optionalText = (v, max) => v == null || (typeof v === 'string' && v.length <= max);
const badTexts = ({ customerName, notes, payerName, customerEmail }) => !optionalText(customerName, 100)
  || !optionalText(notes, 500) || !optionalText(payerName, 60) || !optionalText(customerEmail, 200);
const BAD_TEXTS = 'Dati dell\'ordine non validi: nome, email o note troppo lunghi.';

// Controllo dell'ordine prima che il cliente paghi: tutto ciò che può farlo rifiutare dopo
app.post('/api/orders/check', (req, res) => {
  if (badTexts(req.body)) return res.status(400).json({ error: BAD_TEXTS });
  const result = checkOrder(menu, req.body.items, req.body.total);
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json({ success: true });
});

app.post('/api/orders', async (req, res) => {
  const { customerName, items, total, notes, bacchette, customerEmail, paymentMethod, payerName } = req.body;
  const customer = typeof customerName === 'string' ? customerName.trim() : '';
  if (badTexts(req.body)) return res.status(400).json({ error: BAD_TEXTS });
  if (!customer || !['paypal', 'satispay'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Dati dell\'ordine non validi.' });
  }
  const checked = checkOrder(menu, items, total);
  if (!checked.ok) return res.status(400).json({ error: checked.error });

  const order = {
    id:            uuidv4(),
    orderNumber:   orders.length + 1,
    customerName:  customer,
    customerEmail: customerEmail || null,
    paymentMethod,
    payerName:     (payerName || '').trim(),
    tableNumber:   '-',
    items:         checked.items,
    total:         checked.total,
    notes:         notes || '',
    bacchette:     !!bacchette,
    status:        'pending',
    paid:          false,
    createdAt:     new Date().toISOString(),
  };
  orders.push(order);
  payments.settle(orders);   // il pagamento di solito arriva prima dell'ordine

  // Persist order history to MongoDB
  let realOrderCount = countRealOrdersInMemory(customer);
  try {
    const historyEntry = {
      orderId:     order.id,
      orderNumber: order.orderNumber,
      customer:    order.customerName,
      date:        order.createdAt,
      items:       order.items,
      total:       parseFloat(order.total),
      notes:       order.notes || '',
      bacchette:   !!bacchette,
    };
    let doc = await Customer.findOne({ 'orderHistory.customer': customer });
    if (doc) {
      doc.orderHistory.push(historyEntry);
      await doc.save();
      realOrderCount = countRealOrders(doc, customer);
    } else {
      const created = await Customer.create({ orderHistory: [historyEntry], favourites: [] });
      realOrderCount = countRealOrders(created, customer);
    }
  } catch (err) {
    console.error('Failed to save order history:', err.message);
  }

  res.json({ success: true, order, realOrderCount });
});

// Vista senza chiave: solo quello che serve per preparare. Elenco dei campi esplicito.
app.get('/api/orders/public', (req, res) => {
  res.json(orders.filter(o => o.paid && o.status !== 'done' && o.status !== 'rejected').map(o => ({
    orderNumber: o.orderNumber, customerName: o.customerName, total: o.total,
    notes: o.notes, bacchette: o.bacchette, createdAt: o.createdAt,
    items: o.items.map(({ id, name, qty, price, detail, person, refunded }) => ({ id, name, qty, price, detail, person, refunded })),
  })));
});

app.get('/api/orders', adminOnly, (req, res) => {
  if (req.query.last === '1') {
    return res.json(orders.length ? [orders[orders.length - 1]] : []);
  }
  res.json(orders);
});

app.patch('/api/orders/:id/status', adminOnly, (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.status = req.body.status;
  res.json({ success: true, order });
});

app.patch('/api/orders/:id/paid', adminOnly, (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  order.paid = true;
  res.json({ success: true, order });
});

app.patch('/api/orders/:id/reject', adminOnly, async (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'rejected') return res.json({ success: true, order });
  order.status = 'rejected';
  order.rejectionReason = req.body.reason || '';
  try {
    await Customer.updateOne({ 'orderHistory.orderId': order.id }, { $set: { 'orderHistory.$.rejected': true } });
  } catch (e) {
    console.error('Failed to mark history entry rejected:', e.message);
  }
  try {
    await sendRejectionEmail({
      to:            order.customerEmail,
      orderNumber:   order.orderNumber,
      reason:        order.rejectionReason,
      paymentMethod: order.paymentMethod,
    });
    console.log(`📧  Rejection email sent to ${order.customerEmail}`);
  } catch (e) {
    console.error('Email send error:', e.message);
  }
  res.json({ success: true, order });
});

app.patch('/api/orders/:id/items/:index/refund', adminOnly, async (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const idx  = parseInt(req.params.index, 10);
  const item = order.items && order.items[idx];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (item.refunded) return res.json({ success: true, order });

  item.refunded   = true;
  item.refundedAt = new Date().toISOString();

  const itemTotal = (item.price || 0) * (item.qty || 1);
  order.total = Math.max(0, parseFloat(order.total || 0) - itemTotal);

  try {
    await Customer.updateOne(
      { 'orderHistory.orderId': order.id },
      { $set: {
          ['orderHistory.$.items.' + idx + '.refunded']:   true,
          ['orderHistory.$.items.' + idx + '.refundedAt']: item.refundedAt,
          'orderHistory.$.total': order.total,
      } }
    );
  } catch (e) {
    console.error('Failed to mark history item refunded:', e.message);
  }

  try {
    await sendItemRefundEmail({
      to:            order.customerEmail,
      orderNumber:   order.orderNumber,
      itemName:      item.name,
      paymentMethod: order.paymentMethod,
    });
    console.log(`📧  Refund email sent to ${order.customerEmail} for item "${item.name}"`);
  } catch (e) {
    console.error('Refund email send error:', e.message);
  }

  res.json({ success: true, order });
});

app.get('/api/orders/:id/status-check', (req, res) => {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Not found' });
  res.json({
    status:          order.status,
    paid:            order.paid,
    orderNumber:     order.orderNumber,
    rejectionReason: order.rejectionReason || '',
    paymentMethod:   order.paymentMethod   || '',
  });
});

// ── Notifiche di pagamento inoltrate dall'app ────────────────────────────────
app.post('/api/payments', adminOnly, (req, res) => {
  const { method, title, text, key, postedAt } = req.body;
  if (![method, title, text, key].every(v => typeof v === 'string' && v.length <= 1000) || !Number.isFinite(postedAt)) {
    return res.status(400).json({ error: 'Notifica non valida' });
  }
  const result = payments.add({ method, title, text, key, postedAt }, orders);
  if (!result.parsed) console.log(`Notifica ${method.slice(0, 20)} non riconosciuta`);   // senza testo: dati personali
  res.json(result);
});

// ── Customer: get history + favourites ────────────────────────────────────────
app.get('/api/customer/:name', async (req, res) => {
  const customer = req.params.name.trim();
  try {
    const doc = await Customer.findOne({ 'orderHistory.customer': customer });
    if (!doc) {
      return res.json({ customer, found: false, history: [], favourites: [] });
    }
    res.json({
      customer,
      found:      doc.orderHistory.length > 0,
      realOrderCount: countRealOrders(doc, customer),
      history:    doc.orderHistory,
      favourites: doc.favourites,
    });
  } catch (err) {
    console.error('Customer lookup error:', err.message);
    res.status(500).json({ error: 'Database error' });
  }
});

// ── Favourites: add ───────────────────────────────────────────────────────────
app.post('/api/customer/:name/favourites', async (req, res) => {
  const customer = req.params.name.trim();
  const { itemId, name: itemName, category = '', price = 0, detail = '', config = null } = req.body;
  if (!isItemId(itemId) || !itemName) {
    return res.status(400).json({ error: 'itemId and name are required' });
  }
  try {
    let doc = await Customer.findOne({ 'orderHistory.customer': customer });
    if (!doc) {
      doc = await Customer.create({ orderHistory: [], favourites: [] });
    }
    // Remove existing entry with same itemId (dedup), then add
    doc.favourites = doc.favourites.filter(f => f.itemId !== itemId);
    doc.favourites.push({ itemId, name: itemName, category, price, detail, config });
    await doc.save();
    res.json({ success: true, favourites: doc.favourites });
  } catch (err) {
    console.error('Add favourite error:', err.message);
    res.status(500).json({ error: 'Database error' });
  }
});

// ── Favourites: remove ────────────────────────────────────────────────────────
app.delete('/api/customer/:name/favourites/:itemId', async (req, res) => {
  const customer = req.params.name.trim();
  const itemId   = req.params.itemId;
  try {
    const doc = await Customer.findOneAndUpdate(
      { 'orderHistory.customer': customer },
      { $pull: { favourites: { itemId } } },
      { new: true }
    );
    if (!doc) return res.status(404).json({ error: 'Customer not found' });
    res.json({ success: true, favourites: doc.favourites });
  } catch (err) {
    console.error('Remove favourite error:', err.message);
    res.status(500).json({ error: 'Database error' });
  }
});

// ── Favourites: list ──────────────────────────────────────────────────────────
app.get('/api/customer/:name/favourites', async (req, res) => {
  const customer = req.params.name.trim();
  try {
    const doc = await Customer.findOne({ 'orderHistory.customer': customer });
    if (!doc) return res.json({ customer, favourites: [] });
    res.json({ customer, favourites: doc.favourites });
  } catch (err) {
    console.error('Get favourites error:', err.message);
    res.status(500).json({ error: 'Database error' });
  }
});
// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => console.log(`🍣  Poke Whirlpool running at http://localhost:${PORT}`));
