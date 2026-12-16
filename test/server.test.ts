import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/server.ts';

test('HTTP ingestion replays a duplicate request instead of creating work twice', async () => {
  const app = createApp();
  await new Promise<void>((resolve) => app.listen(0, resolve));
  const address = app.address();
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a port.');
  const url = `http://127.0.0.1:${address.port}/webhooks`;
  const init = {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': 'http-event-1' },
    body: JSON.stringify({
      targetUrl: 'https://example.test/webhooks',
      eventType: 'invoice.paid',
      payload: { invoiceId: 'inv-http-1' },
    }),
  };

  try {
    const first = await fetch(url, init);
    const second = await fetch(url, init);
    const firstBody = await first.json();
    const secondBody = await second.json();

    assert.equal(first.status, 202);
    assert.equal(second.status, 200);
    assert.equal(firstBody.delivery.id, secondBody.delivery.id);
    assert.equal(secondBody.replayed, true);
  } finally {
    await new Promise<void>((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
  }
});
