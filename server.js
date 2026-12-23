const express = require('express');
const Database = require('better-sqlite3');
const path = require('node:path');

function createApp(database = new Database('monitor.db'), fetchEndpoint = fetch) {
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS monitors (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
      interval_seconds INTEGER NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS checks (
      id INTEGER PRIMARY KEY, monitor_id INTEGER NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
      checked_at INTEGER NOT NULL, status INTEGER, latency_ms INTEGER NOT NULL,
      success INTEGER NOT NULL, error TEXT
    );
    CREATE INDEX IF NOT EXISTS check_history ON checks(monitor_id, checked_at DESC);
  `);
  const app = express();
  app.use((req, res, next) => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(req.hostname)) return res.status(403).json({ error: 'Use the local dashboard address.' });
    next();
  });
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  const running = new Set();

  async function check(monitor) {
    if (running.has(monitor.id)) return;
    running.add(monitor.id);
    const start = performance.now();
    let status = null, success = 0, error = null;
    try {
      const response = await fetchEndpoint(monitor.url, {
        method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(5000)
      });
      status = response.status;
      success = status >= 200 && status < 400 ? 1 : 0;
      if (!success) error = `HTTP ${status}`;
      if (response.body) await response.body.cancel();
    } catch (failure) {
      error = failure.name === 'TimeoutError' ? 'Request timed out' : 'Connection failed';
    } finally {
      const latencyMs = Math.round(performance.now() - start);
      database.prepare(`INSERT INTO checks (monitor_id, checked_at, status, latency_ms, success, error)
        SELECT id, ?, ?, ?, ?, ? FROM monitors WHERE id = ?`).run(Date.now(), status, latencyMs, success, error, monitor.id);
      running.delete(monitor.id);
    }
  }

  const getMonitor = id => database.prepare('SELECT * FROM monitors WHERE id = ?').get(id);
  app.get('/api/monitors', (req, res) => {
    const monitors = database.prepare(`SELECT m.*, c.status, c.success, c.latency_ms, c.checked_at, c.error,
      (SELECT ROUND(100.0 * AVG(success), 1) FROM checks WHERE monitor_id=m.id AND checked_at >= ?) AS uptime,
      (SELECT COUNT(*) FROM checks WHERE monitor_id=m.id AND checked_at >= ?) AS check_count
      FROM monitors m LEFT JOIN checks c ON c.id = (SELECT id FROM checks WHERE monitor_id=m.id ORDER BY checked_at DESC, id DESC LIMIT 1)
      ORDER BY m.id DESC`).all(Date.now() - 86400000, Date.now() - 86400000);
    res.json(monitors);
  });
  app.post('/api/monitors', (req, res) => {
    const { name, url, interval_seconds } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof url !== 'string' || url.length > 2048 ||
        !Number.isInteger(interval_seconds) || interval_seconds < 30 || interval_seconds > 3600) {
      return res.status(400).json({ error: 'Enter a name, URL and interval from 30 to 3600 seconds.' });
    }
    let parsed;
    try { parsed = new URL(url); } catch { return res.status(400).json({ error: 'Enter a valid URL.' }); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
      return res.status(400).json({ error: 'Use an HTTP or HTTPS URL without credentials.' });
    }
    if (database.prepare('SELECT COUNT(*) AS count FROM monitors').get().count >= 25) {
      return res.status(400).json({ error: 'The local dashboard supports up to 25 monitors.' });
    }
    parsed.hash = '';
    try {
      const result = database.prepare('INSERT INTO monitors (name,url,interval_seconds,created_at) VALUES (?,?,?,?)')
        .run(name.trim(), parsed.href, interval_seconds, Date.now());
      res.status(201).json(getMonitor(result.lastInsertRowid));
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'This URL is already monitored.' });
      throw error;
    }
  });
  app.get('/api/monitors/:id/checks', (req, res) => {
    if (!getMonitor(req.params.id)) return res.status(404).json({ error: 'Monitor not found.' });
    res.json(database.prepare('SELECT * FROM checks WHERE monitor_id=? ORDER BY checked_at DESC,id DESC LIMIT 100').all(req.params.id));
  });
  app.post('/api/monitors/:id/check', async (req, res, next) => {
    const monitor = getMonitor(req.params.id);
    if (!monitor) return res.status(404).json({ error: 'Monitor not found.' });
    if (running.has(monitor.id)) return res.status(409).json({ error: 'Check already running.' });
    try {
      await check(monitor);
      res.json({ message: 'Check completed.' });
    } catch (error) { next(error); }
  });
  app.delete('/api/monitors/:id', (req, res) => {
    const result = database.prepare('DELETE FROM monitors WHERE id = ?').run(req.params.id);
    if (!result.changes) return res.status(404).json({ error: 'Monitor not found.' });
    res.status(204).end();
  });

  function schedule() {
    const due = database.prepare(`SELECT m.* FROM monitors m WHERE NOT EXISTS (
      SELECT 1 FROM checks c WHERE c.monitor_id=m.id AND c.checked_at >= ? - m.interval_seconds * 1000)`).all(Date.now());
    for (const monitor of due) check(monitor).catch(error => console.error('Check failed:', error.message));
    database.prepare('DELETE FROM checks WHERE checked_at < ?').run(Date.now() - 30 * 86400000);
  }
  return { app, check, schedule, database };
}

if (require.main === module) {
  const { app, schedule } = createApp();
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '127.0.0.1', () => console.log(`API Monitor: http://127.0.0.1:${port}`));
  schedule();
  setInterval(schedule, 5000);
}

module.exports = { createApp };
