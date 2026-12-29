/**
 * Stand-ins for Chapa and Geez SMS, used only by the end-to-end tests: no real account can be used
 * there.
 * - Chapa: checkout "succeeds" at once: the checkout page is the shop's own return URL, and a later
 *   verification reports the amount that was started, as Chapa does after a successful payment.
 * - Geez SMS: messages are kept, and the tests read sign-up codes from GET /test/sms?phone=2519….
 */
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_CHAPA_PORT ?? 4199);
const started = new Map();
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

  if (!req.headers.authorization?.startsWith('Bearer CHASECK_TEST-')) return send(res, 401, { message: 'Invalid API key', status: 'failed', data: null });

  if (req.method === 'POST' && url.pathname === '/v1/transaction/initialize') {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      started.set(body.tx_ref, body);
      send(res, 200, { message: 'Hosted Link', status: 'success', data: { checkout_url: body.return_url } });
    });
    return;
  }
  const verify = /^\/v1\/transaction\/verify\/(.+)$/.exec(url.pathname);
  if (req.method === 'GET' && verify) {
    const tx = started.get(decodeURIComponent(verify[1]));
    if (!tx) return send(res, 404, { message: 'Payment not paid yet', status: 'failed', data: null });
    return send(res, 200, { message: 'Payment details', status: 'success', data: { status: 'success', amount: tx.amount, currency: tx.currency, tx_ref: tx.tx_ref, reference: `FAKE${tx.tx_ref.slice(-6)}`, method: 'test', mode: 'test' } });
  }
  send(res, 404, { message: 'Not found', status: 'failed', data: null });
}).listen(port, () => console.log(`Fake Chapa and Geez SMS on http://localhost:${port}`));
