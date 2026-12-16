import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InMemoryWebhookStore, IdempotencyConflictError, WebhookService } from '../src/domain.ts';

function serviceAt(start = '2026-12-05T00:00:00.000Z') {
  let now = new Date(start);
  return {
    service: new WebhookService(
      new InMemoryWebhookStore(),
      () => now,
      () => 'delivery-1',
    ),
    advance(ms: number) { now = new Date(now.getTime() + ms); },
  };
}

const request = {
  idempotencyKey: 'evt-123',
  targetUrl: 'https://example.test/webhooks',
  eventType: 'invoice.paid',
  payload: { invoiceId: 'inv-1' },
};

test('replays the same delivery for a duplicate idempotency key', () => {
  const { service } = serviceAt();
  const first = service.enqueue(request);
  const second = service.enqueue(request);

  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
  assert.equal(second.delivery.id, first.delivery.id);
  assert.equal(service.store.deliveries.size, 1);
});

test('rejects reusing an idempotency key for a different request', () => {
  const { service } = serviceAt();
  service.enqueue(request);

  assert.throws(
    () => service.enqueue({ ...request, payload: { invoiceId: 'inv-2' } }),
    IdempotencyConflictError,
  );
});

test('moves a failed attempt into retrying with exponential backoff', () => {
  const { service } = serviceAt();
  const created = service.enqueue(request).delivery;

  const failed = service.recordAttempt(created.id, { delivered: false, error: 'timeout' });

  assert.equal(failed.status, 'retrying');
  assert.equal(failed.attempts, 1);
  assert.equal(failed.lastError, 'timeout');
  assert.equal(failed.nextAttemptAt, '2026-12-05T00:00:01.000Z');
});

test('marks a delivery delivered after a later successful attempt', () => {
  const { service } = serviceAt();
  const created = service.enqueue(request).delivery;
  service.recordAttempt(created.id, { delivered: false, error: 'temporary failure' });

  const delivered = service.recordAttempt(created.id, { delivered: true });

  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.attempts, 2);
  assert.equal('nextAttemptAt' in delivered, false);
});

test('dead-letters a delivery after the maximum attempts', () => {
  const { service } = serviceAt();
  const created = service.enqueue(request).delivery;

  service.recordAttempt(created.id, { delivered: false, error: 'first failure' });
  service.recordAttempt(created.id, { delivered: false, error: 'second failure' });
  const deadLettered = service.recordAttempt(created.id, { delivered: false, error: 'third failure' });

  assert.equal(deadLettered.status, 'dead_letter');
  assert.equal(deadLettered.attempts, 3);
  assert.equal('nextAttemptAt' in deadLettered, false);
});
