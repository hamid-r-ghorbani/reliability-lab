import { createHash, randomUUID } from 'node:crypto';

export type DeliveryStatus = 'queued' | 'retrying' | 'delivered' | 'dead_letter';

export type WebhookRequest = {
  idempotencyKey: string;
  targetUrl: string;
  eventType: string;
  payload: unknown;
};

export type Delivery = {
  id: string;
  fingerprint: string;
  idempotencyKey: string;
  targetUrl: string;
  eventType: string;
  payload: unknown;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: string;
  lastError?: string;
};

export type AttemptResult = {
  delivered: boolean;
  error?: string;
};

export class IdempotencyConflictError extends Error {
  constructor() {
    super('The idempotency key was already used with a different request.');
    this.name = 'IdempotencyConflictError';
  }
}

export class DeliveryNotFoundError extends Error {
  constructor() {
    super('Delivery was not found.');
    this.name = 'DeliveryNotFoundError';
  }
}

export class DeliveryTerminalError extends Error {
  constructor() {
    super('Delivery is already in a terminal state.');
    this.name = 'DeliveryTerminalError';
  }
}

export class InMemoryWebhookStore {
  deliveries = new Map<string, Delivery>();
  idempotencyKeys = new Map<string, string>();

  findByIdempotencyKey(key: string): Delivery | undefined {
    const id = this.idempotencyKeys.get(key);
    return id ? this.deliveries.get(id) : undefined;
  }

  findById(id: string): Delivery | undefined {
    return this.deliveries.get(id);
  }

  save(delivery: Delivery): void {
    this.deliveries.set(delivery.id, structuredClone(delivery));
    this.idempotencyKeys.set(delivery.idempotencyKey, delivery.id);
  }
}

export class WebhookService {
  readonly store: InMemoryWebhookStore;
  readonly clock: () => Date;
  readonly idGenerator: () => string;
  readonly maxAttempts: number;

  constructor(
    store: InMemoryWebhookStore,
    clock: () => Date = () => new Date(),
    idGenerator: () => string = randomUUID,
    maxAttempts = 3,
  ) {
    this.store = store;
    this.clock = clock;
    this.idGenerator = idGenerator;
    this.maxAttempts = maxAttempts;
  }

  enqueue(request: WebhookRequest): { delivery: Delivery; replayed: boolean } {
    validateRequest(request);
    const fingerprint = fingerprintFor(request);
    const existing = this.store.findByIdempotencyKey(request.idempotencyKey);

    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new IdempotencyConflictError();
      }
      return { delivery: structuredClone(existing), replayed: true };
    }

    const delivery: Delivery = {
      id: this.idGenerator(),
      fingerprint,
      idempotencyKey: request.idempotencyKey,
      targetUrl: request.targetUrl,
      eventType: request.eventType,
      payload: structuredClone(request.payload),
      status: 'queued',
      attempts: 0,
      nextAttemptAt: this.clock().toISOString(),
    };
    this.store.save(delivery);
    return { delivery: structuredClone(delivery), replayed: false };
  }

  recordAttempt(id: string, result: AttemptResult): Delivery {
    const delivery = this.store.findById(id);
    if (!delivery) {
      throw new DeliveryNotFoundError();
    }
    if (delivery.status === 'delivered' || delivery.status === 'dead_letter') {
      throw new DeliveryTerminalError();
    }

    delivery.attempts += 1;
    if (result.delivered) {
      delivery.status = 'delivered';
      delete delivery.lastError;
      delete delivery.nextAttemptAt;
    } else if (delivery.attempts >= this.maxAttempts) {
      delivery.status = 'dead_letter';
      delivery.lastError = result.error ?? 'Delivery failed.';
      delete delivery.nextAttemptAt;
    } else {
      delivery.status = 'retrying';
      delivery.lastError = result.error ?? 'Delivery failed.';
      delivery.nextAttemptAt = new Date(
        this.clock().getTime() + backoffMs(delivery.attempts),
      ).toISOString();
    }

    this.store.save(delivery);
    return structuredClone(delivery);
  }

  get(id: string): Delivery {
    const delivery = this.store.findById(id);
    if (!delivery) {
      throw new DeliveryNotFoundError();
    }
    return structuredClone(delivery);
  }
}

function validateRequest(request: WebhookRequest): void {
  if (!request.idempotencyKey.trim()) {
    throw new Error('Idempotency-Key is required.');
  }
  if (!request.eventType.trim()) {
    throw new Error('eventType is required.');
  }
  const target = new URL(request.targetUrl);
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new Error('targetUrl must use http or https.');
  }
}

function fingerprintFor(request: WebhookRequest): string {
  const canonical = JSON.stringify({
    eventType: request.eventType,
    payload: request.payload,
    targetUrl: request.targetUrl,
  });
  return createHash('sha256').update(canonical).digest('hex');
}

function backoffMs(attempt: number): number {
  return 1_000 * 2 ** (attempt - 1);
}
