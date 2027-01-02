/**
 * Stand-ins for Chapa and Geez SMS, used only by the end-to-end tests: no real account can be used
 * there.
 * - Chapa (API v2): checkout "succeeds" at once: the checkout page is the shop's own return URL, and a
 *   later verification reports the amount that was started, as Chapa does after a successful payment.
 * - Geez SMS: messages are kept, and the tests read sign-up codes from GET /test/sms?phone=2519….
 */
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_CHAPA_PORT ?? 4199);
const started = new Map(); // by merchant reference
const byKey = new Map(); // Idempotency-Key -> merchant reference: the same key replays the first answer
/** Text messages received, newest last: { phone, msg }. */
const texts = [];
const SMS_TOKEN = 'e2e-only-token';

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  if (url.pathname === '/health') return send(res, 200, { ok: true });

  // Geez SMS: form-data send with the token in the body, balance with the token in a header.
  if (req.method === 'POST' && url.pathname === '/api/v1/sms/send') {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', async () => {
      const form = await new Request('http://local', { method: 'POST', headers: { 'content-type': req.headers['content-type'] ?? '' }, body: Buffer.concat(chunks) }).formData();
      if (form.get('token') !== SMS_TOKEN) return send(res, 401, { error: true, msg: 'Invalid token' });
      texts.push({ phone: String(form.get('phone')), msg: String(form.get('msg')) });
      send(res, 200, { error: false, msg: 'SMS sent successfully' });
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/v1/balance') {
    if (req.headers['x-geezsms-key'] !== SMS_TOKEN) return send(res, 401, { error: true, msg: 'Invalid token' });
    return send(res, 200, { error: false, data: { balance: 1250 } });
  }
  if (req.method === 'GET' && url.pathname === '/test/sms') {
    const phone = url.searchParams.get('phone');
    return send(res, 200, { messages: texts.filter((t) => t.phone === phone) });
  }

  const fail = (status, code, message) => send(res, status, { status: 'error', message, error: { code, details: null } });
  if (!req.headers.authorization?.startsWith('Bearer CHAPA_TEST_')) return fail(401, 'UNAUTHORIZED', 'Invalid API key or User does not exist');

  if (req.method === 'POST' && url.pathname === '/v2/payments/hosted') {
    const key = req.headers['idempotency-key'];
    if (!key) return fail(400, 'MISSING_REQUIRED_FIELD', 'Idempotency-Key header is required for payment operations');
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      if (!byKey.has(key)) {
        if (started.has(body.merchant_reference)) return fail(409, 'INVALID_STATE', 'Merchant reference has been used before');
        started.set(body.merchant_reference, { ...body, status: 'SUCCESS', chapa_reference: `CHFAKE${String(body.merchant_reference).slice(-6)}` });
        byKey.set(key, body.merchant_reference);
      }
      const tx = started.get(byKey.get(key));
      send(res, 200, { status: 'success', message: 'Payment initiated successfully', data: { checkout_url: tx.return_url } });
    });
    return;
  }
  const verify = /^\/v2\/payments\/([^/]+)\/verify$/.exec(url.pathname);
  if (req.method === 'GET' && verify) {
    const tx = started.get(decodeURIComponent(verify[1]));
    if (!tx) return fail(404, 'NOT_FOUND', 'Payment not found');
    return send(res, 200, { status: 'success', message: 'Payment verification result', data: { chapa_reference: tx.chapa_reference, merchant_reference: tx.merchant_reference, amount: tx.amount, currency: tx.currency, status: tx.status, payment_method: 'test' } });
  }
  const cancel = /^\/v2\/payments\/([^/]+)\/cancel$/.exec(url.pathname);
  if (req.method === 'PUT' && cancel) {
    const tx = started.get(decodeURIComponent(cancel[1]));
    if (!tx) return fail(404, 'NOT_FOUND', 'Payment not found');
    return fail(409, 'INVALID_STATE', 'Payment can no longer be cancelled');
  }
  fail(404, 'NOT_FOUND', 'Not found');
}).listen(port, () => console.log(`Fake Chapa and Geez SMS on http://localhost:${port}`));
