# What Breaks in Production: Duplicate Webhook Side Effects

## The symptom

A SaaS customer reports that an invoice-related action happened twice. The API caller says it sent one request, but the downstream integration received two events.

## The misleading assumption

The team assumed that a successful database write meant the request was safely delivered. It did not account for the gap between committing local state and receiving a response from the downstream system.

## The failure mechanism

1. The service accepts an event and commits local state.
2. It calls the downstream integration.
3. The downstream system accepts the event.
4. The network response is lost or the worker times out.
5. The worker retries because it cannot tell whether the downstream side effect happened.

The difficult part is not the retry loop. It is the ambiguous result between “accepted” and “response observed.”

## The lab fix

The lab uses an idempotency key at ingestion and a stable delivery identity across attempts. It bounds retries, records the last error, and moves permanently failing deliveries to a dead-letter state.

This does not magically make an arbitrary downstream system exactly-once. The production version would also require a delivery key understood by the receiver or a receiver-side idempotency record.

## Prevention checklist

- Require an idempotency key at the ingestion boundary.
- Reject the same key when the request fingerprint changes.
- Persist the delivery identity before attempting external work.
- Classify timeouts and response codes explicitly.
- Bound retries with backoff.
- Expose dead-lettered work for inspection and replay.
- Measure duplicate attempts, delivery latency, and terminal failures.
