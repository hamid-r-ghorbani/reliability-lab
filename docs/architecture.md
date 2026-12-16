# Architecture

```mermaid
flowchart LR
  Client -->|Idempotency-Key + event| API[HTTP ingestion]
  API --> Store[(Delivery store)]
  Store --> Worker[Delivery worker]
  Worker -->|success| Delivered[Delivered]
  Worker -->|timeout / 5xx| Retry[Retry with backoff]
  Retry --> Worker
  Retry -->|max attempts| Dead[Dead letter]
```

## Boundaries

- The HTTP layer validates the request boundary and translates domain failures into status codes.
- `WebhookService` owns idempotency, attempt accounting, backoff, and terminal states.
- `InMemoryWebhookStore` is an intentionally small adapter for the lab. Production persistence belongs behind the same store concept.
- The delivery worker is simulated through `POST /webhooks/:id/attempt`; the lab does not call arbitrary external URLs.

## Invariants

1. One idempotency key maps to one delivery identity.
2. Reusing a key with a different request is rejected.
3. A failed attempt either schedules a bounded retry or enters `dead_letter`.
4. A terminal delivery cannot be changed by a later attempt.
