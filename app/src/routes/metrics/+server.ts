import type { RequestHandler } from './$types';
import { metriken_text } from '#lib/server/metriken';

/** Zahlen über Hus für Prometheus (docs/monitoring.md). Verlangt einen Schlüssel (hooks.server.ts). */
export const GET: RequestHandler = () => new Response(metriken_text(), { headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' } });
