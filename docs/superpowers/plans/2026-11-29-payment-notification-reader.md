# Payment Notification Reader Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Accept orders automatically when a Satispay or PayPal notification on the organiser's phone matches them.

**Architecture:** A small Android app forwards wallet notifications to `server.js`, which matches them to live orders and also verifies prices. The app polls orders and offers manual accept and dismiss.

**Tech Stack:** Node and Express (no new npm dependencies), vanilla JS, Kotlin with no third-party libraries, Gradle 8.11.1, AGP 8.7.3, Kotlin 2.0.21, JDK 17, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-29-payment-notification-reader-design.md`

## Global Constraints

- The repository is public: no keys, keystores or real payer names, including in test fixtures.
- UI text is Italian.
- A wrong automatic accept is worse than a manual one.
- Only Satispay and PayPal notifications may leave the phone.
- Android `minSdk` 26, `compileSdk` and `targetSdk` 35, package `it.pokewhirlpool.reader`.
- Tests are plain `assert` scripts run with `node test/<name>.test.js`, like the existing two. Both existing tests must keep passing.
- Work on branch `payment-reader`.

## Review Focus

- On iPhone, a window opened after `await` is blocked: the wallet page must still open (Task 2, manual check).
- One payment with two identical unpaid orders: neither is accepted, also after one is accepted by hand (test in Task 4).
- A cart saved before a menu change: the error appears before payment (test in Task 1, check in Task 2).
- "Rifiuta" tapped on an old phone notification: it asks for confirmation (Task 6, manual check).
- Wrong or changed key in the kitchen page: orders stay visible in view-only mode and the key can be entered again (Task 3, manual check).

---

### Task 1: Shared pricing rules

**Files:** Create `public/js/pricing.js`, `test/pricing.test.js`. Modify `public/js/app.js` (`calcPokePrice`, `calcBurgerPrice`, `BURGER_LIMITS`), `public/index.html` (load `pricing.js` before `app.js`), `server.js` (export nothing; move `menu` to `lib/menu.js` so tests can load it without MongoDB).

**Produces:**
- `pokePrice(menu, build)` where `build = {size, proteine, fruttaVerdura, salse, topping}`; `burgerPrice(menu, build)` where `build = {pane, proteina, extra, menu}`.
- `BURGER_LIMITS = {pane:1, proteina:1, verdure:2, formaggio:1, salsa:1, topping:1}`.
- `checkOrder(menu, items, total)` returns `{ok:true, items, total:'12.90'}` or `{ok:false, error}`. Returned items hold only `id, name, price, qty, detail, person`.
- `lib/menu.js` exports the menu object, including the `piastra` supplement.

**Rules for `checkOrder`:**

| `id` | `name` | price | `detail` |
|---|---|---|---|
| menu id | menu name | menu price | description for `pt1`–`pt4`, else empty |
| `<id>-piastra` | `<name> (su piastra)` | price + `piastra` | empty |
| `sp*-cd*` | `<name> (<condimento>)` | secondo price | `Condimento: <condimento>` |
| `^poke-[a-z0-9-]+$` | `Poke Small`, `Poke Regular`, `Poke Large` | `pokePrice` | parsed and validated |
| `^burger-[a-z0-9-]+$` | `Hamburger`, or `Hamburger Menù` when detail has `Menù` | `burgerPrice` | parsed and validated |

A `sp*` id without a condiment is rejected. Poke: base and proteine have at least one entry; every category except proteine has at most the size limit in total; one protein name repeats at most `limits.proteine` times. Burger: exactly one pane and one proteina, other categories within `BURGER_LIMITS`, extras unique, drink from `menu.burger.bevande` (one drink name contains a comma, so do not comma-split the `Menù` value). All ingredient names must exist in the menu. `qty` is an integer 1–50; `person` is a string of at most 40 characters; `items` is a non-empty array of at most 100. Compare money in integer cents.

- [ ] **Step 1: Write `test/pricing.test.js`**

```js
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
for (const qty of [0, -1, 1.5, 51]) no({ id: 'a1', name: 'Involtino primavera', price: 2, qty }, (2 * qty).toFixed(2));
a.equal(checkOrder(menu, [], '0.00').ok, false);
a.equal(checkOrder(menu, [null], '0.00').ok, false);

const clean = checkOrder(menu, [item({ id: 'a1', name: 'Involtino primavera', price: 2, refunded: true, detail: '<img>' })], '2.00');
a.equal(clean.items[0].refunded, undefined);
a.equal(clean.items[0].detail, '');
console.log('pricing ok');
```

- [ ] **Step 2:** `node test/pricing.test.js` fails with "Cannot find module".
- [ ] **Step 3:** Move the menu to `lib/menu.js`, implement `pricing.js` with the `typeof module` guard used in `names.js`, and make `app.js` call it.
- [ ] **Step 4:** All three tests print `ok`; `node --check server.js && node --check public/js/app.js` is silent.
- [ ] **Step 5:** Commit `feat: shared pricing rules and order check`.

### Task 2: Server price check and pre-payment check

**Files:** Modify `server.js` (`POST /api/orders`), `public/js/app.js` (`submitOrder`, `setupOrder`, `openPaypalModal`, `openSatispayModal`, `showSuccessModal`).

**Consumes:** `checkOrder`. **Produces:** `POST /api/orders/check` taking `{items, total}`, returning 200 `{success:true}` or 400 `{error}`.

- [ ] **Step 1:** `POST /api/orders` uses `checkOrder` and stores its items and total; returns 400 on failure. Require string `customerName`, `notes` (max 500) and `payerName` (max 60), and `paymentMethod` of `paypal` or `satispay`; store `payerName` and `paid:false` on the live order only.
- [ ] **Step 2:** Add the check route. The payment buttons call it before opening the modal. On mobile, open a blank window synchronously in the click and set its location after the check passes, or close it on failure.
- [ ] **Step 3:** If submit fails after payment, alert: `Ordine non inviato. Se hai già pagato, contatta l'organizzatore.` Success window adds `In attesa di conferma del pagamento.`
- [ ] **Step 4:** Syntax check and the three tests pass. Run the app against a local or test MongoDB if one is available; otherwise report this as unverified. Check on a phone that the wallet page still opens.
- [ ] **Step 5:** Commit `feat: verify prices on the server before payment`.

### Task 3: Key protection and escaping

**Files:** Create `lib/auth.js`, `test/auth.test.js`. Modify `server.js`, `public/kitchen.html`, `public/js/app.js` (`showRejectionModal`, `updateCartUI`).

**Produces:** `requireKey(expected)` returning Express middleware: 401 unless `Authorization` is `Bearer <expected>`; always 401 when `expected` is empty. Compare with `crypto.timingSafeEqual` on equal lengths.

- [ ] **Step 1: Test**

```js
const a = require('assert');
const { requireKey } = require('../lib/auth');
const run = (expected, header) => {
  let status = 200;
  const res = { status(s) { status = s; return this; }, json() {} };
  requireKey(expected)({ get: () => header }, res, () => {});
  return status;
};
a.equal(run('k1', 'Bearer k1'), 200);
for (const h of [undefined, '', 'Bearer ', 'Bearer k2', 'k1', 'Bearer k11']) a.equal(run('k1', h), 401);
a.equal(run('', 'Bearer '), 401);
a.equal(run(undefined, 'Bearer undefined'), 401);
console.log('auth ok');
```

- [ ] **Step 2:** Run, see it fail, implement.
- [ ] **Step 3:** Protect `GET /api/orders` and `PATCH` `status`, `paid`, `reject`, `refund` with `ADMIN_KEY`. Make `reject` do nothing, and send no email, when already rejected. Escape the rejection reason and item names in both emails.
- [ ] **Step 4:** Add open route `GET /api/orders/public`: orders that are not `done` or `rejected`, each with only `orderNumber, customerName, total, notes, bacchette, createdAt` and `items` of `{id, name, qty, price, detail, person, refunded}`. No order `id`, email, payer name, payment or status fields. Build it by whitelist.
- [ ] **Step 5:** In `kitchen.html`, `loadOrders` uses `GET /api/orders` when `localStorage.kitchen_key` works and otherwise the public route. `rowsForOrder(order, unlocked)` shows status pills, payment pill, `Pagato` and refund buttons only when `unlocked`; the header bulk buttons are hidden without it. A header button `Chiave cucina` prompts for the key. A 401 removes the stored key, prompts once, then falls back to view-only. Read `localStorage` only inside functions that run after load, so `test/kitchen-names.test.js` still loads the script. Escape item name, detail, parsed ingredient tags, menu drink text and allergy note. DOM row ids must not depend on `order.id`.
- [ ] **Step 6:** Extend `test/kitchen-names.test.js`: pass `unlocked = true` in the existing refund assertions; with `false` the output has no `<button` and still contains the name, dish, total and notes; an order with `<b>` in `notes`, item `name` and `detail` renders no `<b>`.
- [ ] **Step 7:** All tests pass. Commit `feat: protect kitchen routes and escape customer text`.

### Task 4: Payment matching

**Files:** Create `lib/payments.js`, `test/payments.test.js`. Modify `server.js`.

**Produces:**
- `createPayments({parsers, now})` returning `{add(notification, orders), settle(orders)}`. `notification = {method, title, text, key, postedAt}` (`postedAt` in ms). `add` returns `{parsed:boolean, matched:orderId|null}`.
- `parsers = {satispay:[RegExp], paypal:[RegExp]}`, applied to `title + '\n' + text`, with named groups `payer` and `amount`. The shipped lists are **empty** until real samples arrive.
- Route `POST /api/payments` (protected).

**Rules:** names compare lower-case, without accents, spaces collapsed. A candidate order has the same method, same cents, same payer, `paid` false and status not `rejected`. One candidate: set `paid = true`, `autoPaid = true`, use up the payment. Several candidates: mark the payment ambiguous, never use it automatically. None: keep it 60 minutes from `postedAt`. The same `method+key+postedAt+text` is stored once. `settle` runs after each new payment and each new order.

- [ ] **Step 1: Test**

```js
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
console.log('payments ok');
```

- [ ] **Step 2:** Run, see it fail, implement. Amounts accept `9,90`, `9.90` and `1.234,50`.
- [ ] **Step 3:** Add the route; reject non-string fields with 400; log unparsed notifications without their text. Call `settle` before responding in `POST /api/orders`.
- [ ] **Step 4:** All tests pass. Commit `feat: match wallet payments to orders`.

### Task 5: Wallet names in the web app

**Files:** Modify `public/js/names.js`, `public/js/app.js`, `public/index.html`, `public/css/style.css`, `test/names.test.js`.

**Produces:** `walletFor(wallets, name, method)` returning a string; `withWallet(wallets, name, method, value)` returning a new object, value cleaned to 60 characters, empty value removes it. Storage key `poke_wallets` = `{name: {satispay, paypal}}`. `submitOrder` sends `payerName`.

- [ ] **Step 1:** Add to `test/names.test.js`:

```js
const { walletFor, withWallet } = require('../public/js/names.js');
const w = withWallet({}, 'Anna', 'paypal', '  Anna Bianchi ');
a.equal(walletFor(w, 'Anna', 'paypal'), 'Anna Bianchi');
a.equal(walletFor(w, 'Anna', 'satispay'), '');
a.equal(walletFor(w, 'constructor', 'paypal'), '');
a.equal(walletFor(withWallet(w, 'Anna', 'paypal', ''), 'Anna', 'paypal'), '');
```

- [ ] **Step 2:** Run, see it fail, implement. Corrupt stored JSON starts empty.
- [ ] **Step 3:** If the name has no wallet for the tapped method, show a modal form (not `prompt`, so its submit is a fresh tap that may open the wallet page): `Il tuo nome esattamente come appare su Satispay` or `... su PayPal`.
- [ ] **Step 4:** Name settings show labelled Satispay and PayPal inputs for the main name and each colleague.
- [ ] **Step 5:** Tests pass; check the flow in a browser. Commit `feat: ask and edit wallet names`.

### Task 6: Android app

**Files:** Create `android/settings.gradle.kts`, `android/build.gradle.kts`, `android/app/build.gradle.kts`, `android/app/src/main/AndroidManifest.xml`, and under `android/app/src/main/java/it/pokewhirlpool/reader/`: `Api.kt`, `PaymentListener.kt`, `OrderService.kt`, `MainActivity.kt`. Add Android build outputs and `*.jks` to `.gitignore`.

**Consumes:** `GET /api/orders`, `PATCH /api/orders/:id/paid`, `PATCH /api/orders/:id/reject`, `POST /api/payments`, all with `Authorization: Bearer <key>`.

- `Api.kt`: server address (default `https://poke-whp.onrender.com`) and key in private `SharedPreferences`; `HttpURLConnection` and `org.json`; HTTPS only. Persisted retry queue of unsent payments, at most 100.
- `PaymentListener.kt`: `NotificationListenerService`; returns at once unless the package is `com.satispay.customer` (satispay) or `com.paypal.android.p2pmobile` (paypal). Sends title, text, key and `notification.when` (or `postTime`).
- `OrderService.kt`: `specialUse` foreground service, every 10 s: flush the queue, fetch orders. One notification per order, updated when paid or rejected, cancelled when the order is gone. Unpaid: `Accetta` calls the server; `Rifiuta` opens the app with a confirmation dialog.
- `MainActivity.kt`: views built in code, labelled fields for address and key, buttons for notification access, battery exemption and notification permission, list of unpaid orders with accept and dismiss. Shows connection and key errors.

- [ ] **Step 1:** Write the files.
- [ ] **Step 2:** No Android SDK is expected locally; the build is verified in Task 7.
- [ ] **Step 3:** Commit `feat: Android payment reader`.

### Task 7: GitHub build and docs

**Files:** Create `.github/workflows/android.yml`. Modify `CLAUDE.md` (`ADMIN_KEY`, new tests, new files, auth, app), `package.json` (`"test"` runs every `test/*.test.js`).

- [ ] **Step 1:** Workflow on `push` touching `android/**` or the workflow, and `workflow_dispatch`: checkout, JDK 17, `gradle/actions/setup-gradle` with 8.11.1, build in `android/`, upload the APK as artifact `poke-reader`. `versionCode` is the run number. With secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD` (key alias `reader`) build a signed release; without them build a debug APK and print a warning that updates will need a reinstall.
- [ ] **Step 2:** `npm test` passes.
- [ ] **Step 3:** Commit, push `payment-reader`, watch the run with `gh run watch`. Expected: success and a downloadable APK. Fix build errors until it passes.
- [ ] **Step 4:** Give the organiser the commands for `ADMIN_KEY` and the keystore, and the phone checklist: install, grant access, one small real payment per method.

## After merge

`ADMIN_KEY` must be set on Render **before** the new server is deployed, or the kitchen stays view-only and the app cannot connect. Automatic matching stays off until real notification samples are added to the parsers.
