# Reliable Webhook Delivery Lab

Production-minded TypeScript and Node.js lab for reliable webhook delivery, idempotency, retries, exponential backoff, and dead-letter handling.

This project makes failure modes in SaaS integrations easy to reproduce, inspect, and test. It focuses on the boundary between an API accepting work and a downstream system actually observing it.

![Node.js](https://img.shields.io/badge/Node.js-24%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-native%20type%20stripping-3178C6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-6%20passing-2ea44f)

## Why this exists

An HTTP timeout does not prove that a downstream service rejected a request. Retrying without an idempotency strategy can turn an availability problem into a duplicate side effect.

This lab demonstrates how to make that behavior explicit with:

- idempotency keys and request fingerprints;
- stable delivery identities across retry attempts;
- bounded retries with exponential backoff;
- terminal dead-letter states for repeatedly failing work;
- protection against mutating delivered or dead-lettered work.

This is a portfolio lab, not a production-ready delivery platform. It intentionally keeps storage in memory so the reliability rules are easy to inspect and test. The next production adapter would persist deliveries and idempotency keys in PostgreSQL and move attempts through a durable queue.

## What this demonstrates

The project demonstrates a backend engineer who thinks about correctness before happy-path throughput:

- idempotency prevents the same request from creating multiple deliveries;
- a reused key with a different payload is rejected rather than silently changing meaning;
- failed attempts retain an error and receive exponential backoff;
- repeated failures become dead-lettered instead of retrying forever;
- terminal deliveries cannot be mutated accidentally.

The implementation is intentionally small: the HTTP boundary, domain service, and in-memory store are separate so the reliability rules can later be adapted to PostgreSQL, a durable queue, and a real delivery worker.

## Architecture

The delivery path makes the reliability controls explicit: ingestion records the request, the idempotency store prevents duplicate work, the delivery worker performs attempts, and retry or dead-letter handling preserves failure state.

![Webhook reliability architecture](docs/architecture-visual.png)

## Run locally

Requires Node 24+.

```powershell
npm test
npm start
```

The server listens on `http://localhost:3000`.

## API surface

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/healthz` | Check service health. |
| `POST` | `/webhooks` | Enqueue a webhook using an `Idempotency-Key` header. |
| `GET` | `/webhooks/:id` | Inspect delivery state and retry metadata. |
| `POST` | `/webhooks/:id/attempt` | Simulate a worker success or failure. |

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

## Related documentation

- [Architecture and invariants](docs/architecture.md)
- [Duplicate webhook side effects case study](docs/what-breaks-in-production.md)
