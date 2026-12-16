# Reliability Lab

A small TypeScript/Node service for studying the failure modes of SaaS webhook delivery.

This is a portfolio lab, not a production-ready delivery platform. It intentionally keeps storage in memory so the reliability rules are easy to inspect and test. The next production adapter would persist deliveries and idempotency keys in PostgreSQL and move attempts through a durable queue.

## Hiring signal

The project demonstrates a backend engineer who thinks about correctness before happy-path throughput:

- idempotency prevents the same request from creating multiple deliveries;
- a reused key with a different payload is rejected rather than silently changing meaning;
- failed attempts retain an error and receive exponential backoff;
- repeated failures become dead-lettered instead of retrying forever;
- terminal deliveries cannot be mutated accidentally.

## Run

Requires Node 24+.

```powershell
npm test
npm start
```

The server listens on `http://localhost:3000`.

## Lab flow

Create a delivery:

```powershell
Invoke-RestMethod http://localhost:3000/webhooks -Method Post `
  -Headers @{ 'Idempotency-Key' = 'invoice-1' } `
  -ContentType 'application/json' `
  -Body '{"targetUrl":"https://example.test/webhooks","eventType":"invoice.paid","payload":{"invoiceId":"inv-1"}}'
```

Simulate a failed attempt, then a successful retry by replacing `<id>`:

```powershell
Invoke-RestMethod http://localhost:3000/webhooks/<id>/attempt -Method Post `
  -ContentType 'application/json' `
  -Body '{"result":"failed","error":"timeout"}'

Invoke-RestMethod http://localhost:3000/webhooks/<id>/attempt -Method Post `
  -ContentType 'application/json' `
  -Body '{"result":"delivered"}'
```

## Failure modes to discuss

1. The client times out after the server commits the event. Retrying with the same idempotency key must return the existing delivery.
2. A worker fails after the external system accepts the event. Retries can still duplicate side effects, so a real adapter needs an outbound delivery key or receiver-side idempotency.
3. A delivery fails repeatedly. The system must preserve the last error and stop retrying after a bounded number of attempts.

## Next production adapter

- PostgreSQL for deliveries and idempotency records;
- a durable queue for attempts;
- an outbox or transaction boundary between business state and enqueueing;
- structured logs, metrics, and traces;
- a real HTTP delivery adapter with timeout and response classification.
