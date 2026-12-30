import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleRequest } from './lib/server.mjs';

export { handleRequest };

export default async function handler(req, res) {
  try {
    return await handleRequest(req, res);
  } catch (err) {
    console.error('[tab402 vercel error]', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: err?.message || String(err) }));
  }
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirect) {
  const PORT = Number(process.env.PORT || 3040);
  http.createServer(handleRequest).listen(PORT, () => {
    console.log(`Tab402 running on http://localhost:${PORT} (dashboard: http://localhost:${PORT}/dashboard)`);
  });
}
