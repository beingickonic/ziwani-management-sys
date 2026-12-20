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

## Record the result
Date: ____________  Tester: ____________  Build/commit: ____________

Failures (step number and what happened):

