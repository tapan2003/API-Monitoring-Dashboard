const { test } = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createApp } = require('./server');

test('monitor lifecycle, HTTP outcomes and persisted history', async () => {
  const db = new Database(':memory:');
  let status = 200;
  const { app, schedule } = createApp(db, async () => new Response(null, { status }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await post('/api/monitors', { name: 'Bad', url: 'file:///secret', interval_seconds: 30 })).status, 400);
    const data = { name: 'Example', url: 'https://example.com/health', interval_seconds: 30 };
    const response = await post('/api/monitors', data);
    assert.equal(response.status, 201);
    const monitor = await response.json();
    assert.equal((await post('/api/monitors', data)).status, 409);
    const url = `/api/monitors/${monitor.id}`;
    assert.equal((await post(url + '/check')).status, 200);
    status = 503;
    assert.equal((await post(url + '/check')).status, 200);
    const history = await (await fetch(base + url + '/checks')).json();
    assert.equal(history.length, 2);
    assert.equal(history[0].success, 0);
    assert.equal(history[1].success, 1);
    const list = await (await fetch(base + '/api/monitors')).json();
    assert.equal(list[0].uptime, 50);
    schedule(); // The monitor is not yet due.
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM checks').get().n, 2);
    assert.equal((await fetch(base + url, { method: 'DELETE' })).status, 204);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM checks').get().n, 0);
    assert.equal((await fetch(base + url + '/checks')).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
