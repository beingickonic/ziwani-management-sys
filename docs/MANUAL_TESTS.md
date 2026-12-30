# Manual test checklist: ordering, dispatch and delivery

Follow this on your phone against a development copy of the app. Tick each line as you go.
Use test accounts and test money only. Do not run this against real customer orders.

## 0. Before you start
- [ ] Sign in as ADMIN on the dev site.
- [ ] Open **Delivery zones**. Every zone you will use has a fee set and is active.
- [ ] Open **Products**. At least one egg product has stock, and one product can be sent by parcel.
- [ ] Open **Finance**. Note the current income total for today so you can compare later.

## 1. Create the dispatcher and driver accounts
- [ ] As ADMIN, open **Users** and create a user with role DISPATCHER (use a Kenyan phone, 07XX or 01XX).
- [ ] Create a second user with role DRIVER. Note the driver's name.
- [ ] Both accounts are active. Sign in as each one in a private tab:
  - [ ] DISPATCHER lands on **Orders**.
  - [ ] DRIVER lands on **/driver** and sees "No deliveries assigned to you right now."
  - [ ] DRIVER opening **/orders** or **/deliveries** is sent back to **/driver**.

## 2. Place a boda order and a parcel order (as a customer)
Use a customer account (register one if needed, then approve it as ADMIN).
- [ ] Add a product to the cart.
- [ ] At checkout choose **Delivery** and a **Boda** zone (for example Meru Town).
  - [ ] Before a zone is chosen the fee line says "Choose a zone", not "Free".
  - [ ] "Place order" is blocked until a zone is chosen.
  - [ ] After choosing, the transport fee shows and is labelled as paid to the rider, not added to the M-Pesa amount.
- [ ] Place the order. The confirmation shows the Pochi la Biashara number and a **Copy number** button.
- [ ] Place a second order in a **Parcel** zone (for example Nkubu or Isiolo).

## 3. Report and verify payments
- [ ] As the customer, open the boda order and **Report payment** with a test M-Pesa code (10 characters).
- [ ] Reporting the same code on another order gives a generic message and does not say who used it.
- [ ] Report a payment on the parcel order too.
- [ ] As ADMIN, open **Orders**, then each order, then **Verify payment**. Confirm the amount received.
  - [ ] An exact payment sets the order to Paid.
  - [ ] Try one partial payment on a spare order: it shows Partly paid.
- [ ] Confirm both test orders so a delivery is created for each.

## 4. Unpaid-order block
- [ ] Create a third order and confirm it **without** verifying a payment.
- [ ] As DISPATCHER, try to assign and start it: it is blocked with "fully paid" wording.
- [ ] DISPATCHER does **not** see a payment override control.
- [ ] As ADMIN, the override asks for a written reason. Using it is recorded in the audit log.

## 5. Assign and hand over (as DISPATCHER)
- [ ] Open **Deliveries**. The boda order is under **Ready**.
- [ ] Assign the boda order to the DRIVER you created.
- [ ] Hand the parcel order to a carrier: enter carrier name, parcel reference and stage name. All three are required.
- [ ] The parcel order moves to **On the way**.
- [ ] If a payment is reversed after dispatch, the row shows "Payment reversed after dispatch" but the delivery can still finish.

## 6. Driver flow (as DRIVER, on your phone)
- [ ] The boda delivery appears under **My deliveries**.
- [ ] The card shows order number, customer name, zone, address, items, transport fee and any dispatcher note.
- [ ] The card does **not** show prices, order total, payment status or M-Pesa codes.
- [ ] **Call** opens the dialler. **Open in Maps** opens a map in a new tab.
- [ ] Tap **Start delivery**. The status changes to On route. Double-tapping sends only one request.
- [ ] Tap **Could not deliver**, pick a reason, add a note, submit. The delivery returns to Assigned.
- [ ] Tap **Start delivery** again. It works. A second failed attempt puts it under Problem.
- [ ] On a fresh boda delivery, tap **Mark delivered**. A confirmation shows the order number and customer name. Confirm.
- [ ] Open **History**. The delivery appears with the customer's first name and zone only, with no phone or address.
- [ ] Switch your phone to flight mode and tap an action: you see "No connection. Tap to try again" and the card stays.

## 7. Customer confirmation for parcels
- [ ] As the customer, open the parcel order after it is handed to the carrier.
- [ ] Tap **I have received my order** and confirm. The order becomes Delivered.
- [ ] It cannot be confirmed twice.
- [ ] As DISPATCHER, trying **Mark collected** afterwards changes nothing and stock is not reduced twice.

## 8. Dispatcher cancels while the driver has the page open
- [ ] Assign a boda delivery to the driver and keep the driver page open.
- [ ] As ADMIN, cancel that order (give a reason).
- [ ] On the driver's phone, tap **Start delivery**: you see "This delivery was changed by the dispatcher" and the card disappears after the refresh.

## 9. Finance check
- [ ] As ADMIN, open **Finance** and compare with step 0.
- [ ] Each verified payment is one income entry, linked to its order.
- [ ] The income amount equals the product subtotal only. **Transport fees are not included.**
- [ ] A rejected or reversed payment shows its entry as voided, not deleted.
- [ ] Re-verifying a reversed payment restores the same entry. There is never a duplicate.

## 10. What to look for at 360px and 390px
Use Chrome on your phone, or desktop DevTools device mode at 360 and 390 wide.
- [ ] No horizontal scrolling on any page: landing, sign in, catalogue, cart, checkout, orders, deliveries, driver.
- [ ] Buttons and links are at least 44px tall. Driver action buttons are full width and at least 48px.
- [ ] The driver bottom bar (My deliveries, History) does not cover the last card.
- [ ] No brown or dark strip at either side of the page.
- [ ] Money shows as KSh, dates as dd/mm/yyyy.
- [ ] Dialogs (Confirm delivery, Could not deliver) fit on screen and can be closed.
- [ ] Text is readable without zooming and nothing is cut off.

## 11. Customer home (shop-first) checklist
Test as a signed-in **CUSTOMER** account on a phone or Chrome DevTools device mode at **360px**, **390px**, **768px**, and **1440px** wide.

### Responsive layout & navigation
- [ ] **360px and 390px:** No horizontal scrolling anywhere on `/home`. Product grid shows **2 columns**. Category chips (when multiple categories exist) scroll horizontally inside the chip row without widening the page.
- [ ] **360px and 390px:** Fixed bottom tab bar (`Home`, `Shop`, `Orders`, `Account`) is visible with safe-area padding at the bottom.
- [ ] **360px and 390px:** When the cart has at least 1 item, the **mobile cart bar** sits cleanly **above** the bottom tab bar with item count, total in `KSh`, and `View cart`. Scrolling to the bottom reveals the footer without anything hidden behind either bar.
- [ ] **360px and 390px:** When the cart is empty, the mobile cart bar is **hidden**.
- [ ] **768px (tablet):** No horizontal scrolling. Product grid shows **3 columns**.
- [ ] **1440px (desktop):** Desktop sidebar is visible, bottom tab bar and mobile cart bar are **hidden**, and product grid shows **4 columns**. Top-bar cart badge shows the item count.

### Content, actions & states
- [ ] Greeting reads `Hello, <first name>` (preserving stored casing) with subtitle `Ziwani Poultry Farm, Meru, Kenya`.
- [ ] With **no orders:** `View orders`, the `Active orders` strip, and `Order again` are hidden; `How ordering works` appears collapsed.
- [ ] With **active orders:** Up to 2 bordered rows show order number, order/payment status (dot + text), `KSh` total, and `Report payment` (unpaid manual M-Pesa) or `View order`. With 2+ active orders, `View all orders` appears.
- [ ] Product cards show `4:3` lazy-loaded images (or a category-label fallback with no broken icon), **no text laid over photos**, price as `KSh <amount> per <unit>`, `Out of stock` only when unavailable, and aligned `Add to cart` buttons (`>= 44px` tall).
- [ ] Tapping `Add to cart` twice quickly sends only one update, briefly displays `Added`, and updates both the top-bar badge and mobile cart bar with the server total (never `NaN`, `undefined`, `[object Object]`, or `KSh 0`).
- [ ] No stock quantities, reservation counts, or cost prices appear anywhere on the page.
- [ ] `Where we deliver` starts collapsed on all widths; expanding it shows only active fee-bearing zones with `Boda to your door` or `Parcel to a stage` plus the farm pickup line.
- [ ] One-line footer shows working `tel:`, `mailto:`, and `Help and support` links (WhatsApp appears only when a valid farm phone is explicitly configured).

### Slow start, errors & installability
- [ ] Throttling network past **3 seconds** shows `Waking up the server, one moment`, retries once automatically, and clears the message when loaded.
- [ ] If a single section fails (e.g. catalogue), it shows its own error and `Try again` button while the other sections still render.
- [ ] Manifest (`/manifest.webmanifest`) loads with `Content-Type: application/manifest+json`, theme colour `#1F4D3A`, paper background `#F6F4EE`, and valid `192`/`512`/maskable icons (no broken icon in browser DevTools Application tab).
- [ ] Getting a `401` on an active session redirects once to `/login` with `Your session ended. Sign in again.` (no redirect loop). Failed login or intentional sign-out does **not** show that message.

## Record the result
Date: ____________  Tester: ____________  Build/commit: ____________

Failures (step number and what happened):

