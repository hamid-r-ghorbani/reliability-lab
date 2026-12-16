import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { DeliveryNotFoundError, IdempotencyConflictError, InMemoryWebhookStore, WebhookService } from './domain.ts';

const service = new WebhookService(new InMemoryWebhookStore());

export function createApp() {
  return createServer(async (request, response) => {
    try {
      await route(request, response);
    } catch (error) {
      writeError(response, error);
    }
  });
}

if (process.argv[1]?.endsWith('server.ts')) {
  createApp().listen(Number(process.env.PORT ?? 3000), () => {
    console.log(`reliability-lab listening on ${process.env.PORT ?? 3000}`);
  });
}

async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/healthz') {
    return writeJson(response, 200, { ok: true });
  }

  if (request.method === 'POST' && url.pathname === '/webhooks') {
    const body = await readJson(request);
    const idempotencyKey = request.headers['idempotency-key'];
    if (typeof idempotencyKey !== 'string') {
      throw new Error('Idempotency-Key header is required.');
    }
    const result = service.enqueue({ ...body, idempotencyKey });
    return writeJson(response, result.replayed ? 200 : 202, result);
  }

  const deliveryMatch = url.pathname.match(/^\/webhooks\/([^/]+)$/);
  if (request.method === 'GET' && deliveryMatch) {
    return writeJson(response, 200, service.get(deliveryMatch[1]));
  }

  const attemptMatch = url.pathname.match(/^\/webhooks\/([^/]+)\/attempt$/);
  if (request.method === 'POST' && attemptMatch) {
    const body = await readJson(request);
    const delivered = body.result === 'delivered';
    const delivery = service.recordAttempt(attemptMatch[1], {
      delivered,
      error: delivered ? undefined : body.error,
    });
    return writeJson(response, 200, delivery);
  }

  writeJson(response, 404, { error: 'Not found.' });
}

async function readJson(request: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  if (!chunks.length) return {};
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Request body must be a JSON object.');
  }
  return value;
}

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function writeError(response: ServerResponse, error: unknown): void {
  const status = error instanceof IdempotencyConflictError ? 409
    : error instanceof DeliveryNotFoundError ? 404
    : error instanceof SyntaxError ? 400
    : 400;
  writeJson(response, status, { error: error instanceof Error ? error.message : 'Unexpected error.' });
}
