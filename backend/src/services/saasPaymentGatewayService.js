const crypto = require('crypto');

function getPaymentMode() {
  const raw = String(process.env.PAYMENT_MODE || process.env.SAAS_BILLING_MODE || '').trim().toLowerCase();
  return raw === 'live' ? 'live' : 'sandbox';
}

function getConfiguredProvider() {
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (keyId && keySecret && getPaymentMode() === 'live') {
    return 'RAZORPAY';
  }
  return 'SANDBOX';
}

function isSandboxPaymentsAllowed() {
  if (getPaymentMode() === 'live' || getConfiguredProvider() !== 'SANDBOX') {
    return false;
  }
  if (process.env.NODE_ENV === 'production') {
    return (
      String(process.env.ALLOW_SANDBOX_PAYMENTS || '').trim().toLowerCase() === 'true' ||
      String(process.env.ALLOW_SANDBOX_BILLING || '').trim().toLowerCase() === 'true'
    );
  }
  return (
    String(process.env.ALLOW_SANDBOX_PAYMENTS || '').trim().toLowerCase() !== 'false' &&
    String(process.env.ALLOW_SANDBOX_BILLING || '').trim().toLowerCase() !== 'false'
  );
}

function getRazorpaySecret() {
  if (getConfiguredProvider() === 'RAZORPAY') {
    const s = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!s) throw new Error('RAZORPAY_KEY_SECRET must be configured in live billing mode.');
    return s;
  }
  return String(process.env.RAZORPAY_KEY_SECRET || 'sandbox_razorpay_secret_key_for_dev').trim();
}

function getWebhookSecret() {
  if (getConfiguredProvider() === 'RAZORPAY') {
    const s = String(process.env.RAZORPAY_WEBHOOK_SECRET || process.env.SAAS_WEBHOOK_SECRET || '').trim();
    if (!s) throw new Error('RAZORPAY_WEBHOOK_SECRET must be configured in live billing mode.');
    return s;
  }
  return String(
    process.env.RAZORPAY_WEBHOOK_SECRET ||
      process.env.SAAS_WEBHOOK_SECRET ||
      'sandbox_webhook_secret_key_for_dev'
  ).trim();
}

function timingSafeHexEquals(aHex, bHex) {
  if (!aHex || !bHex) return false;
  const a = Buffer.from(String(aHex).trim(), 'utf8');
  const b = Buffer.from(String(bHex).trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Provider-independent order creation.
 * In SANDBOX mode, creates a deterministic mock order compatible with Razorpay Checkout shape.
 * In live RAZORPAY mode, calls Razorpay Orders REST API using Basic auth (keyId:keySecret).
 */
async function createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  const provider = getConfiguredProvider();
  const cleanPaise = Math.round(Number(amountPaise));
  if (!Number.isFinite(cleanPaise) || cleanPaise < 0) {
    const err = new Error('Invalid payment order amount.');
    err.statusCode = 400;
    throw err;
  }

  if (provider === 'RAZORPAY') {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: cleanPaise,
        currency,
        receipt: String(receipt).slice(0, 40),
        notes,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.id) {
      const err = new Error(data?.error?.description || 'Failed to create payment gateway order.');
      err.statusCode = 502;
      throw err;
    }
    return {
      provider: 'RAZORPAY',
      orderId: data.id,
      amountPaise: data.amount,
      currency: data.currency,
      publicKeyId: keyId,
    };
  }

  // SANDBOX mode (never charges real money)
  const orderId = `order_sbx_${crypto.randomBytes(8).toString('hex')}`;
  return {
    provider: 'SANDBOX',
    orderId,
    amountPaise: cleanPaise,
    currency,
    publicKeyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_sandbox_key',
  };
}

function computeOrderPaymentSignature(orderId, paymentId) {
  return crypto
    .createHmac('sha256', getRazorpaySecret())
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId || !signature) return false;
  const expected = computeOrderPaymentSignature(orderId, paymentId);
  return timingSafeHexEquals(signature, expected);
}

function computeWebhookSignature(rawBody) {
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ''), 'utf8');
  return crypto.createHmac('sha256', getWebhookSecret()).update(payload).digest('hex');
}

function verifyWebhookSignature({ rawBody, signature }) {
  if (!rawBody || !signature) return false;
  const expected = computeWebhookSignature(rawBody);
  return timingSafeHexEquals(signature, expected);
}

async function createRefund({ paymentId, amountPaise, reason = '' }) {
  const provider = getConfiguredProvider();
  if (provider === 'RAZORPAY') {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const resp = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(Number(amountPaise)),
        notes: { reason: String(reason || '').slice(0, 200) },
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.id) {
      const err = new Error(data?.error?.description || 'Failed to process gateway refund.');
      err.statusCode = 502;
      throw err;
    }
    return { refundId: data.id, status: 'PROCESSED', provider: 'RAZORPAY' };
  }

  return {
    refundId: `rfnd_sbx_${crypto.randomBytes(6).toString('hex')}`,
    status: 'PROCESSED',
    provider: 'SANDBOX',
  };
}

module.exports = {
  getPaymentMode,
  getConfiguredProvider,
  isSandboxPaymentsAllowed,
  createOrder,
  computeOrderPaymentSignature,
  verifyPaymentSignature,
  computeWebhookSignature,
  verifyWebhookSignature,
  createRefund,
};
