/**
 * A stand-in for Chapa's API, used only by the end-to-end tests: no real Chapa account can be used
 * there. Checkout "succeeds" at once: the checkout page is the shop's own return URL, and a later
 * verification reports the amount that was started, as Chapa does after a successful payment.
 */
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_CHAPA_PORT ?? 4199);
const started = new Map();

const send = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  if (url.pathname === '/health') return send(res, 200, { ok: true });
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
}).listen(port, () => console.log(`Fake Chapa on http://localhost:${port}`));
