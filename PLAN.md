# XTBCelebrated – Build Plan, Needs, Blockers & Workarounds

## Context
XTB (via MerchUp) wants a closed, English-only Shopify store (Grow plan) where employees redeem a single-use anniversary gift card for merch (≤10 products). It is mostly store configuration plus a Horizon theme reskin plus a few apps, not custom development. The riskiest parts are **gift cards/currency**, **access gating**, and **checkout limits on the Grow plan**. This plan lists what we need, the blockers, and the workaround for each, then the build order.

Decisions confirmed with you (2026-11-25):
- Orders **cannot go over** the voucher value and the **employee never pays** (brief §4, store Terms of service). An earlier "employee pays the difference" idea was dropped.
- **XTB distributes codes** from our CSV export. No employee list is needed, and cards are not assigned to customers.
- **No tax and no duties at checkout.** MerchUp handles VAT on its invoice to XTB; their accountant should confirm.

---

## 1. Blockers & workarounds (the core of this plan)

| # | Area | Blocker / risk | Workaround / decision |
|---|------|----------------|-----------------------|
| B1 | Single-use gift card | Shopify gift cards keep their remaining balance, and Flow has **no native "deactivate gift card" action**. Flow can't easily tell which gift card an order used. | Flow trigger **Order created** → condition: a transaction with `gateway = gift_card` → **Send Admin API request** `giftCardDeactivate(id)`. The gift card ID comes from the transaction `receiptJson` (`gift_card_id`). **Spike first.** Safety net: the voucher sheet's **Deactivate part-used vouchers** menu item (asks for confirmation first). Fallback if Flow can't deactivate: a bulk gift card app with a Flow "disable gift card" action (Datora advertises one). |
| B2 | Race window | Flow runs a few seconds after the order. Two checkouts opened at the same moment could both spend the remaining balance. | Accept the risk (very low). Document it. Flow also tags the order `voucher-used` for audit. |
| B3 | Refunds/cancellations | A refund back to a gift card that is now deactivated means the employee loses the value. | Support process: refund to the original method (if they paid part) and **issue a new voucher**. Add this to the training doc. |
| B4 | Bulk codes + full-code export | The Shopify admin can't bulk-create gift cards, and its CSV export only shows the **last 4 characters**. | **Decided: Google Sheet + Apps Script** (`tools/vouchers`). Its Vouchers menu creates batches through a Dev Dashboard app (client credentials, `giftCardCreate` with `expiresOn`) and writes each full code (`giftCardCode`, returned only at creation) into a row. It also refreshes status and balance. No app fee, no hosting, and XTB manages everything in the sheet. Matrixify was ruled out because it has no gift card sheet. Dedicated apps (BatchCard, Datora) cost a monthly fee. One batch per value per issue date, `expiresOn` = issue date + 1 year. |
| B5 | "XTB Coins" currency | Money-format relabelling changes Liquid output only. **Checkout, Shopify-hosted customer account pages, Shop Pay buttons and any JS `Intl` formatting still show `$`.** | Set store currency to USD. Set all 4 money formats (HTML/email, with/without currency) to `{{amount_no_decimals}} XTB Coins`. Audit Horizon JS for client-side currency formatting and patch it. Hide dynamic checkout / Shop Pay buttons on the storefront. The "How to order" page explains **1 XTB Coin = $1**. Checkout UI extensions are Plus-only, so we can't add a note inside checkout. Accept `$` there. |
| B6 | Markets / local currency | Turning on Shopify Payments can auto-enable local currencies. A German employee would then see EUR, which breaks the Coins = USD mapping. | Create one market covering all countries, **USD only, local currencies off**, no country-specific price adjustments. |
| B7 | Payment for the difference | Overage is not allowed, but any active card gateway lets checkout take a card for the difference. | The manual method "Your order is covered by your gift card" must stay **on**: with no active payment method, checkout keeps **Complete order** disabled even when a voucher covers the total (seen 2027-01-01). Hiding it with BoomGate did not work. The cart is the gate: `snippets/cart-voucher.liquid` + `assets/cart-voucher.js` lock checkout until the voucher covers the total, and the **Voucher limit** theme setting caps the cart at 200. **Known gap:** going straight to `/checkout`, or removing the voucher there, bypasses it, so the auto-cancel Flow stays on as the safety net. |
| B8 | Tax/duties | Tax added on top makes the voucher fall short. | Turn tax collection off in every region and turn duties/import taxes off (DDP is handled by MerchUp logistics). **Accountant sign-off.** |
| B9 | Branded login page | Brief: a fully branded login page with a centred form and the MerchUp footer. **New (passwordless) customer accounts are Shopify-hosted**: only logo/colours/background can be branded, no custom footer. | **Decided: no Locksmith.** A Liquid gate in `layout/theme.liquid` (`snippets/store-access.liquid` + `store-access-gate.liquid`) shows a branded sign-in page (red, cream, pill, MerchUp footer) to anyone without the `xtb-access` tag. The Shopify-hosted code screen is branded via the checkout & accounts editor. |
| B10 | Tagging timing | Flow tags the customer a few seconds after the account is created. | The gate shows "Verifying your account…" with auto-refresh when a signed-in customer has an allowed email domain but no tag yet. |
| B11 | Leak via channels/endpoints | Shop app, Google and `products.json` can expose the catalogue. | Remove the Shop/Google/Facebook sales channels, Online Store only. Turn on noindex for the theme. The Liquid gate covers HTML pages only: `/products.json`, `/products/<handle>.js`, the Section Rendering API and `/cart/add` are not gated, so a non-employee could still buy with a card. Mitigation: Flow on order created flags/cancels orders from customers without the tag. JSON endpoints are a low-risk leak: accept it (prices are in coins and there's nothing sensitive). |
| B12 | View-only XTB staff | Grow plan = **5 staff accounts**. | Use granular permissions (view orders, products, inventory). Agency people use collaborator accounts, which don't count against the limit. If XTB needs more than about 3 seats, flag it. |
| B13 | Login footer + "lands on listing" | After login, the return URL defaults to the account page. | Sign-in CTA uses `?return_url=/collections/all`. Homepage = product grid, so the root URL is the listing anyway. |
| B14 | Fonts | The card uses a geometric sans plus a hand-drawn display face ("CHEERS!"), which may not be in the Shopify font library. | Ask the client for the font files and licence. Self-host via `@font-face` in theme assets. Fallback: closest Shopify library fonts. |

---

## 2. Needs / inputs checklist (blocking items marked ⛔)
- ⛔ Logo set: SVG master, PNG ≥1000px, cream version, 512² favicon (brief §8).
- ⛔ Voucher amounts + quantities per batch (first batch = 50).
- ⛔ Product list, variants, prices in USD (= coins), mockups, descriptions (MerchUp).
- ⛔ Accountant OK on zero tax at checkout.
- Font files/licence; sparkle/hand-drawn accent SVGs.
- Shopify Payments onboarding details (MerchUp legal entity).
- XTB staff emails (later). MerchUp: InPost plugin, privacy policy, T&Cs, branded notification emails (out of our scope, §9).
- Collaborator access to the Grow store.

---

## 3. Build plan (in order)

**Phase 0 – Spikes (do first, ~½ day, on the real store or a dev store)**
1. B1: Flow → `giftCardDeactivate` with a real gift-card order. Confirm `receiptJson.gift_card_id` is available in Flow.
2. Check that the storefront shows coins and checkout shows `$`, and that an order over the voucher value cannot be paid with a card.
3. Liquid gate + new customer accounts: first sign-in, tag timing (B10), non-XTB email sees the denied screen.
4. ~~Compare gift card apps~~ → decided: Google Sheet voucher tool in `tools/vouchers` (Matrixify has no gift card support).

**Phase 1 – Store settings**
- Store name, English only, USD, money formats → Coins (all 4).
- Single market, USD only, no local currencies. Remove extra sales channels.
- Taxes off, duties off. No card payments. Keep the one manual method on (see B7).
- Shipping: zones for EU (CY, CZ, DE, ES, FR, PT, RO, SK) + non-EU (CL, AE, GB, ID, BZ) + Rest of World, all courier rates **$0**. Phone number required at checkout. InPost is added later by MerchUp (make sure its rates are also $0).
- Checkout & accounts editor branding (logo, #C20100 / #FEF7E0 / #070809).
- Staff: view-only permission template for XTB.

**Phase 2 – Access**
- Flow: *Customer created* → email ends with one of the 16 domains → add tag `xtb-access`.
- Theme: Liquid gate (done). Settings → Store access: tag, allowed domains, sign-in copy. Optional Flow: order created → customer lacks tag → tag order `unverified` + hold/cancel.

**Phase 3 – Vouchers**
- Create the Dev Dashboard app (`read_gift_cards`, `write_gift_cards`) and set up the voucher sheet (`tools/vouchers/README.md`). Vouchers → Create batch: 50 cards, expiry defaults to issue + 1y. Share the sheet with XTB voucher admins only.
- Flow: deactivate gift card after order (from the spike) + tag the order.
- Flow: low-stock alert at 20 units (native template).
- Training doc + session for XTB: Vouchers → Create batch → distribute codes from the sheet → Refresh status to see which are used; reissue after a refund.

**Phase 4 – Horizon theme** (`git clone https://github.com/Shopify/horizon.git`, push with Shopify CLI as an unpublished theme)
- Colour palette (`settings.color_palette` + `palette_*` button settings, rendered by `snippets/color-palette.liquid`): red bg / cream text, black pill accent. Buttons are cream on black, pill radius.
- Typography: self-hosted fonts in `assets/` + `@font-face` in the theme's CSS/`snippets` head.
- Header: logo (cream version), links = Products, How to order, Account. No search or currency/country selector.
- Homepage (`templates/index.json`) = brand hero (short "Thank you! Keep setting the High Bar." band + "we are xtb" pill) + product grid. Or redirect to `/collections/all`.
- Product/collection/cart: hide dynamic checkout buttons. Cart note text: "Enter your voucher code at checkout". Remove "taxes/shipping calculated" copy.
- Footer group (`sections/footer-group.json`): "This store is operated by [MerchUp](https://www.merchup.com)" with `target="_blank" rel="noopener"`, on every page including the access gate page.
- Pages: `templates/page.how-to-order.json` (steps + screenshot of the checkout gift card field + 1 coin = $1 note).
- `templates/gift_card.liquid` restyled.
- (Checked: Horizon JS money formatting follows `shop.money_format`, so no JS patch is needed for B5.)
- Hand-drawn sparkle SVG accents as a snippet.

**Phase 5 – QA & handover**: see Verification. Then publish the theme, add staff accounts, and hand over the training doc.

---

## 4. Verification (end-to-end)
1. Non-XTB email signs up → sees only the branded locked page. An xtb.pl email signs up → lands on the product listing within one refresh.
2. All storefront prices, cart and gift card page read "XX XTB Coins". No `$` anywhere except checkout and the account pages.
3. Order fully covered by the voucher → $0 shipping, $0 tax, order completes. Gift card shows **disabled** in admin within about 1 minute, and the remaining balance can't be reused in a second checkout.
4. Order over the voucher value → checkout cannot be completed (no way to pay the difference).
5. Checkout with a test address in each listed country → courier option at $0. In Poland, InPost appears once MerchUp connects it.
6. Expired-card test (create one with a past expiry) → rejected at checkout.
7. Low-stock email fires when a variant drops to 20. XTB staff account can view but not edit.
8. Mobile + desktop check of the locked page, listing, product, cart, How to order, and footer link opening in a new tab.
