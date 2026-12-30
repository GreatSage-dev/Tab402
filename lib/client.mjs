import { signVoucher } from './tab402.mjs';

/**
 * Drop-in auto-paying HTTP 402 fetch wrapper for AI agents and web clients.
 * Automatically intercepts `402 Payment Required`, reads `X-TAB402-PRICE-STROOPS`,
 * signs a monotonic Ed25519 bar-tab voucher in <1ms, and retries seamlessly.
 */
export function createTab402Fetch({
  keypair,
  tabId,
  depositStroops,
  initialSpentStroops = 0n,
  initialNonce = 0,
  fetchImpl = globalThis.fetch,
}) {
  if (!keypair) throw new TypeError('keypair is required');
  if (!Number.isInteger(Number(tabId)) || Number(tabId) <= 0) {
    throw new RangeError('tabId must be a positive integer');
  }
  const cap = BigInt(depositStroops);
  let spent = BigInt(initialSpentStroops);
  let nonce = Number(initialNonce);
  let latestVoucher = null;

  async function paidFetch(input, init = {}) {
    // Probe or reuse cached price when caller passes knownPriceStroops
    const firstRes = await fetchImpl(input, init);
    if (firstRes.status !== 402) return firstRes;

    const priceHeader = firstRes.headers.get('x-tab402-price-stroops');
    if (!priceHeader) return firstRes;

    const price = BigInt(priceHeader);
    const nextSpent = spent + price;
    if (nextSpent > cap) {
      throw new Error(`Tab #${tabId} deposit cap exceeded (${nextSpent} > ${cap})`);
    }
    const nextNonce = nonce + 1;
    const voucher = signVoucher({
      keypair,
      tabId: Number(tabId),
      spentStroops: nextSpent,
      nonce: nextNonce,
    });

    const headers = new Headers(init.headers || {});
    headers.set('X-TAB402-VOUCHER', JSON.stringify(voucher));

    const paidRes = await fetchImpl(input, { ...init, headers });
    if (paidRes.ok) {
      spent = nextSpent;
      nonce = nextNonce;
      latestVoucher = voucher;
    }
    return paidRes;
  }

  paidFetch.getState = () => ({
    tabId: Number(tabId),
    depositStroops: cap.toString(),
    spentStroops: spent.toString(),
    remainingStroops: (cap - spent).toString(),
    nonce,
    latestVoucher,
  });

  return paidFetch;
}
