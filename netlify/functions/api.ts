import { IncomingMessage, ServerResponse } from 'node:http';
import { PassThrough } from 'node:stream';
import { getDb } from '../../src/server/db/client.ts';
import { runMigrations } from '../../src/server/db/migrate.ts';
import { seedDemoData } from '../../src/server/db/seed.ts';
import { createExpressApp } from '../../src/server/app.ts';

let initialized = false;

export default async function handler(request: Request): Promise<Response> {
  const db = getDb();
  if (!initialized) {
    await runMigrations(db);
    await seedDemoData(db);
    initialized = true;
  }
  const app = createExpressApp(db);

  const url = new URL(request.url);
  const apiPath = url.pathname.replace(/^\/\.netlify\/functions\/api/, '/api') + url.search;
  const bodyText = ['GET', 'HEAD'].includes(request.method) ? undefined : await request.text();

  return new Promise<Response>((resolve) => {
    const reqStream = new PassThrough();
    const req = Object.assign(reqStream, {
      method: request.method,
      url: apiPath,
      headers: Object.fromEntries(request.headers.entries()),
      socket: { remoteAddress: request.headers.get('x-nf-client-connection-ip') || '127.0.0.1' },
    }) as unknown as IncomingMessage;

    const chunks: Buffer[] = [];
    const resHeaders: Record<string, string | string[]> = {};
    let statusCode = 200;

    const resStream = new PassThrough();
    const res = Object.assign(resStream, {
      statusCode: 200,
      setHeader(name: string, value: string | string[]) {
        resHeaders[name.toLowerCase()] = value;
      },
      getHeader(name: string) {
        return resHeaders[name.toLowerCase()];
      },
      removeHeader(name: string) {
        delete resHeaders[name.toLowerCase()];
      },
      writeHead(code: number, headers?: Record<string, string | string[]>) {
        statusCode = code;
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            resHeaders[k.toLowerCase()] = v;
          }
        }
        return res;
      },
    }) as unknown as ServerResponse;

    resStream.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    resStream.on('end', () => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(resHeaders)) {
        if (Array.isArray(v)) {
          v.forEach((item) => headers.append(k, item));
        } else {
          headers.set(k, String(v));
        }
      }
      resolve(
        new Response(Buffer.concat(chunks), {
          status: res.statusCode || statusCode,
          headers,
        })
      );
    });

    if (bodyText) {
      reqStream.end(bodyText);
    } else {
      reqStream.end();
    }

    app(req, res);
  });
}
