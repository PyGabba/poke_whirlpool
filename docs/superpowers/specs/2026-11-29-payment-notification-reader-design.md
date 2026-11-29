# Payment notification reader: design

Date: 2026-11-29. Status: waiting for approval.

## Intent

Confirm Satispay and PayPal payments without checking the wallet apps by hand. A small Android app on the organiser's phone reads payment notifications and the server accepts the matching order. Orders without a match are accepted or dismissed by hand.

## Goals

- Ask each person for their Satispay or PayPal name once, at the first tap on that payment button. Let them edit it in the name settings.
- Notify the organiser's phone when an order arrives.
- Accept an order automatically when a payment notification matches it.
- Accept or dismiss unmatched orders from the app.
- Check prices on the server.
- Build the APK with GitHub Actions.

## Non-goals and anti-goals

- No iPhone app, Play Store release or Firebase.
- No official Satispay or PayPal API.
- A wrong automatic accept is worse than a manual one. When in doubt, do not accept.
- No notification from any other app may leave the phone.

## Constraints

- The repository is public. No keys, keystores or real payer names may be committed, including in test fixtures.
- Orders stay in memory. A server restart loses orders and unmatched payments.
- UI text is Italian.

## Approaches

1. **App forwards, server matches (chosen).** Matching is fixed by a deploy and tested in Node. Payment texts reach the server.
2. **App matches on the phone.** Texts stay on the phone, but each wording change needs a reinstall.
3. **MacroDroid or Tasker.** No app to build, but manual setup and no accept/dismiss app.

## Meaning of "accept" and "dismiss"

An order reaches the kitchen only after it is accepted. Until then the order page shows "Ordine in attesa di conferma" (changed 2026-11-29 after the first test).

- **Accept** sets `paid = true`. It does not change the preparation status.
- **Dismiss** uses the existing reject route, including the rejection email.

## Web app

- Wallet names are stored on the device per person name: `{ name: { satispay, paypal } }`.
- On a tap on a payment button, if the order's name has no wallet name for that method, ask for it before opening the payment window. Label: the name exactly as shown in Satispay or PayPal.
- The name settings show both fields for the main name and for each colleague.
- The order carries `payerName`. It is kept on the live order only, not in MongoDB.
- Before opening the payment window, the cart is sent to `POST /api/orders/check`, so a price mismatch is reported **before** money moves.
- If sending the order fails after payment, show an error that says to contact the organiser.
- The success window says the payment is awaiting confirmation.

## Server

### Price check

- Pricing rules move to `public/js/pricing.js`, used by both the browser and the server, in the same way as `names.js`. The menu stays in `server.js`.
- Every item is rebuilt from the menu: id, name, ingredients, slot limits, price. Quantity is an integer from 1 to 50. The total is the sum of the items.
- Only `id`, `name`, `price`, `qty`, `detail` and `person` are kept from the client. This stops a client from sending fields such as `refunded`.
- A mismatch returns HTTP 400 and no order is created.

### Authentication

- New environment variable `ADMIN_KEY`, sent as `Authorization: Bearer <key>`. If it is not set, protected routes refuse every request.
- Protected: `GET /api/orders` and the `status`, `paid`, `reject` and `refund` routes, plus the new notification route. Without this, anyone could accept their own order.
- `/kitchen` stays usable without the key, as a view-only list of active orders: names (including who each dish is for), dishes with ingredients, amounts in €, notes and chopsticks. It reads these from a new open route, `GET /api/orders/public`, which sends nothing else. Notes stay visible because they carry allergies, so anything typed there is public.
- With the key, the kitchen page also shows payment method, payment and preparation status, and the refund, prepare and archive actions. Accepting and rejecting orders is done only in the app (changed 2026-11-29 after the first test). A "Chiave cucina" button asks for the key, which is stored on that device. The page never prompts on its own, except after a stored key is refused.
- `status-check`, order creation, the menu and the customer routes stay open.
- Customer strings shown in the kitchen (item name, detail, notes, payer name) are escaped, because an injected script could steal the key.

### Matching

- New route `POST /api/payments` receives `{ method, title, text, key, postedAt }`.
- A parser per method extracts payer name and amount, and only from "money received" notifications. Anything unrecognised is ignored by matching and logged without its text.
- A match needs the same method, the same amount in cents and the same payer name (ignoring case, accents and extra spaces) on an unpaid, not rejected order.
- The payment normally arrives **before** the order, because the person pays and then taps "Ho pagato". Unmatched payments are therefore kept for 60 minutes and checked again when an order is created.
- Exactly one candidate order is accepted automatically. With zero or several, nothing happens.
- A payment is used once. A repeated delivery of the same notification is ignored.

## Android app (`android/`)

- Kotlin, minimum Android 8.
- A notification listener forwards only notifications from the Satispay and PayPal packages. Package names are confirmed on the real phone.
- Failed sends are saved and retried.
- A foreground service asks the server for orders every 10 seconds.
- A new order raises a notification. An unpaid one has "Accetta" and "Rifiuta" actions; an automatically accepted one says so.
- "Ferma servizio" stops alerts, payment reading and forwarding until started again.
- One screen: server address (default is the production URL), key, buttons for notification access and battery exemption, and the list of unpaid orders with accept and dismiss.

## Build

- `.github/workflows/android.yml` builds a signed APK on changes under `android/` and on manual start, and uploads it as an artifact.
- The organiser creates a keystore once and stores it in GitHub secrets, so updates install over the previous version.
- The APK contains no secrets.

## Testing

- Node tests for pricing (every item kind and tampered prices) and for matching (order of arrival, ambiguity, duplicates, accents).
- The Android app is checked by the CI build, then by hand on the phone with one real small payment per method.

## Needed from the organiser

- One real "money received" notification from Satispay and one from PayPal (title and text), with names replaced. Until then the parsers match nothing and every order is manual.
- `ADMIN_KEY` set on Render, and the keystore secrets on GitHub.

## Accepted risks

- Someone who types another person's wallet name could claim that person's pending payment if the amount is identical.
- Satispay or PayPal can change notification wording; orders then fall back to manual.
- Android battery saving can delay alerts.

## Left to the builder

File layout inside `android/`, exact wording, and visual layout.
