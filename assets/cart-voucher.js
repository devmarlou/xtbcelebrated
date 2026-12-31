import { Component } from '@theme/component';

const API_URL = '/api/2026-10/graphql.json';
const CARDS = 'appliedGiftCards { lastCharacters amountUsed { amount } balance { amount } }';
const CART_QUERY = `query ($id: ID!) { cart(id: $id) { ${CARDS} } }`;
const APPLY_MUTATION = `mutation ($id: ID!, $codes: [String!]!) {
  cartGiftCardCodesUpdate(cartId: $id, giftCardCodes: $codes) { cart { ${CARDS} } userErrors { message } }
}`;

/** @typedef {{ lastCharacters: string, amountUsed: { amount: string }, balance: { amount: string } }} GiftCard */
/** @typedef {'loading' | 'busy' | 'empty' | 'invalid' | 'short' | 'covered' | 'unavailable'} VoucherState */

/**
 * Runs a Storefront API operation on the current cart. Liquid and the Ajax API don't expose gift cards.
 * @param {string} query
 * @param {Record<string, unknown>} [variables]
 */
async function requestCart(query, variables) {
  const cart = await (await fetch(`${Theme.routes.cart_url}.js`, { cache: 'no-store' })).json();
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { id: `gid://shopify/Cart/${cart.token}`, ...variables } }),
  });
  if (!response.ok) throw new Error(`Voucher request failed: ${response.status}`);

  const { data, errors } = await response.json();
  if (errors?.length || !data) throw new Error(errors?.[0]?.message || 'Voucher request failed');
  return data;
}

/**
 * The applied voucher, shared by every voucher field on the page (cart drawer and cart page).
 */
const voucher = {
  /** @type {Set<CartVoucher>} */
  fields: new Set(),
  /** @type {GiftCard[]} */
  cards: [],
  /** @type {'loading' | 'busy' | 'ready' | 'invalid' | 'unavailable'} */
  status: 'loading',
  /** The cart total, in cents, that `cards` was loaded for. */
  total: -1,
  /** @type {VoucherState} */
  settledState: 'loading',
  request: 0,

  /**
   * @param {typeof voucher.status} status
   * @param {number} total
   * @param {() => Promise<GiftCard[]>} load
   * @param {typeof voucher.status} [emptyStatus] - The status when no voucher is applied.
   */
  async update(status, total, load, emptyStatus = 'ready') {
    const request = ++this.request;
    this.status = status;
    this.total = total;
    this.render();

    try {
      const cards = await load();
      if (request !== this.request) return;
      this.cards = cards;
      this.status = cards.length ? 'ready' : emptyStatus;
    } catch (error) {
      if (request !== this.request) return;
      console.error(error);
      this.cards = [];
      this.status = 'unavailable';
    }
    this.settledState = this.state;
    this.render();
  },

  /** @param {number} total */
  refresh(total) {
    return this.update('loading', total, async () => (await requestCart(CART_QUERY)).cart?.appliedGiftCards ?? []);
  },

  /**
   * @param {string[]} codes
   * @param {number} total
   */
  setCodes(codes, total) {
    return this.update(
      'busy',
      total,
      async () => {
        const { cart } = (await requestCart(APPLY_MUTATION, { codes })).cartGiftCardCodesUpdate;
        return cart?.appliedGiftCards ?? [];
      },
      codes.length ? 'invalid' : 'ready'
    );
  },

  /** @returns {VoucherState} */
  get state() {
    // Keep showing the applied voucher while it's checked against a new total.
    if (this.status === 'loading' && this.cards.length) return this.settledState;
    if (this.status !== 'ready') return this.status;
    if (!this.cards.length) return 'empty';

    const value = this.cards.reduce(
      (sum, { amountUsed, balance }) => sum + Math.max(Number(amountUsed.amount), Number(balance.amount)),
      0
    );
    return Math.round(value * 100) >= this.total ? 'covered' : 'short';
  },

  render() {
    for (const field of this.fields) field.render();
  },
};

/**
 * Voucher field that keeps the checkout button locked until the voucher covers the cart total.
 *
 * @typedef {Object} CartVoucherRefs
 * @property {HTMLElement} box
 * @property {HTMLInputElement} input
 * @property {HTMLElement} appliedText
 * @property {HTMLElement} message
 *
 * @extends {Component<CartVoucherRefs>}
 */
class CartVoucher extends Component {
  requiredRefs = ['box', 'input', 'appliedText', 'message'];

  // Cart re-renders restore the locked button from Liquid, and can change the total.
  #observer = new MutationObserver(() => this.#sync());

  connectedCallback() {
    super.connectedCallback();
    voucher.fields.add(this);
    window.addEventListener('pageshow', this.#onPageShow);

    if (this.parentElement) {
      this.#observer.observe(this.parentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled', 'data-cart-total'],
      });
    }
    this.#sync();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    voucher.fields.delete(this);
    window.removeEventListener('pageshow', this.#onPageShow);
    this.#observer.disconnect();
  }

  /** @param {PageTransitionEvent} event */
  #onPageShow = (event) => {
    // Back from checkout: the voucher may have been removed there.
    if (event.persisted) voucher.refresh(this.#total);
  };

  get #button() {
    const button = this.parentElement?.querySelector('[name="checkout"]');
    return button instanceof HTMLButtonElement ? button : null;
  }

  get #total() {
    return Number(this.#button?.dataset.cartTotal ?? 0);
  }

  #sync() {
    if (this.#button && this.#total !== voucher.total) voucher.refresh(this.#total);
    else this.render();
  }

  render() {
    const { box, appliedText, message } = this.refs;
    const { state, cards } = voucher;

    if (box.dataset.state !== state) box.dataset.state = state;

    const applied = (appliedText.dataset.template ?? '').replace(
      '[code]',
      cards.map((card) => card.lastCharacters.toUpperCase()).join(', ')
    );
    if (appliedText.textContent !== applied) appliedText.textContent = applied;

    const text = message.dataset[state] ?? '';
    if (message.textContent !== text) message.textContent = text;

    // If the voucher can't be checked, let the employee enter it at checkout instead.
    const button = this.#button;
    if (!button?.hasAttribute('data-voucher-gate')) return;
    const locked = voucher.status !== 'unavailable' && !(voucher.status === 'ready' && state === 'covered');
    if (button.disabled !== locked) button.disabled = locked;
  }

  /** @param {SubmitEvent} event */
  apply = async (event) => {
    event.preventDefault();
    event.stopPropagation();

    const { input } = this.refs;
    const code = input.value.replace(/[^a-z0-9]/gi, '');
    if (!code || voucher.status === 'busy') return;

    await voucher.setCodes([code], this.#total);
    if (voucher.cards.length) input.value = '';
    else input.focus();
  };

  remove = async () => {
    if (voucher.status === 'busy') return;
    await voucher.setCodes([], this.#total);
    this.refs.input.focus();
  };
}

if (!customElements.get('cart-voucher-component')) {
  customElements.define('cart-voucher-component', CartVoucher);
}
