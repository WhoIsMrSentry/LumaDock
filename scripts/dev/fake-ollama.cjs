'use strict';
// A stand-in for Ollama in the tests and pictures: the same answers as version 0.40, without a model.
//   const server = await fakeOllama({ models: [{ name: 'gemma3:4b', can: ['completion', 'vision'] }], reply: ['Hel', 'lo'] })
const http = require('node:http');

async function fakeOllama(options = {}) {
  const now = { models: [{ name: 'gemma3:4b', can: ['completion', 'vision'], size: '4.3B', bytes: 3338801804 }], reply: ['Hello.'], gap: 5, old: false, hang: false, fail: '', pullFails: '', port: 0, ...options }, calls = [];
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const body = raw ? JSON.parse(raw) : null; calls.push({ path: req.url, body });
    const json = (data, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const line = data => { if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson' }); res.write(JSON.stringify(data) + '\n'); };
    if (req.url === '/api/version') return json({ version: '0.40.16' });
    if (req.url === '/api/tags') return json({ models: now.models.map(m => ({ name: m.name, model: m.name, size: m.bytes || 1e9, digest: 'd-' + m.name, details: { parameter_size: m.size || '1B', family: 'gemma3' }, ...(now.old ? {} : { capabilities: m.can || ['completion'] }) })) });
    const model = now.models.find(m => m.name === body?.model);
    if (req.url === '/api/show') return model ? json({ capabilities: model.can || ['completion'] }) : json({ error: `model '${body?.model}' not found` }, 404);
    if (req.url === '/api/chat') {
      if (now.fail) return json({ error: now.fail }, 500); if (!model) return json({ error: `model '${body?.model}' not found` }, 404);
      if (now.hang) return undefined;
      for (const content of now.reply) { line({ model: model.name, message: { role: 'assistant', content }, done: false }); await wait(now.gap); }
      line({ model: model.name, message: { role: 'assistant', content: '' }, done: true }); return res.end();
    }
    if (req.url === '/api/pull') {
      line({ status: 'pulling manifest' });
      if (now.pullFails) { line({ error: now.pullFails }); return res.end(); }
      for (let i = 1; i <= 10; i++) { if (res.destroyed) return undefined; line({ status: 'pulling aaa', digest: 'aaa', total: 1000, completed: i * 100 }); await wait(now.pullGap || 20); }
      if (res.destroyed) return undefined;
      now.models = [...now.models, { name: body.model, can: ['completion', 'vision'], size: '4.3B', bytes: 3338801804 }];
      line({ status: 'success' }); return res.end();
    }
    return json({ error: 'not here' }, 404);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(now.port, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, calls, set: next => Object.assign(now, next), close: () => new Promise(r => { server.closeAllConnections(); server.close(() => r()); }) };
}
module.exports = { fakeOllama };
