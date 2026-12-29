export default async function handler(req, res) {
  try {
    const { handleRequest } = await import('../lib/server.mjs');
    return await handleRequest(req, res);
  } catch (err) {
    console.error('[tab402 vercel error]', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: err?.message || String(err), stack: err?.stack?.split('\n').slice(0, 6) }));
  }
}
