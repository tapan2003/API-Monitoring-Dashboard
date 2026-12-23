const $ = id => document.getElementById(id);
let selected = null;
let lastMonitorSnapshot = '';

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error((await response.json()).error || 'Request failed');
  return response.status === 204 ? null : response.json();
}

function cell(row, value) {
  const item = row.insertCell();
  item.textContent = value;
  return item;
}

function action(parent, label, handler, className = 'secondary') {
  const button = document.createElement('button');
  button.textContent = label;
  button.className = className;
  button.onclick = async () => {
    button.disabled = true;
    try { await handler(); $('message').textContent = ''; }
    catch (error) { $('message').textContent = error.message; }
    finally { button.disabled = false; }
  };
  parent.append(button);
}

async function refresh() {
  const monitors = await request('/api/monitors');
  const snapshot = JSON.stringify(monitors);
  if (snapshot === lastMonitorSnapshot) return;
  lastMonitorSnapshot = snapshot;
  $('total').textContent = monitors.length;
  $('up').textContent = monitors.filter(monitor => monitor.success === 1).length;
  $('down').textContent = monitors.filter(monitor => monitor.success === 0).length;
  $('empty').hidden = monitors.length > 0;
  $('monitors').replaceChildren();
  for (const monitor of monitors) {
    const row = $('monitors').insertRow();
    const endpoint = cell(row, '');
    for (const [value, className] of [[monitor.name, 'endpoint'], [monitor.url, 'url']]) {
      const line = document.createElement('span'); line.className = className; line.textContent = value; endpoint.append(line);
    }
    const status = cell(row, '');
    const badge = document.createElement('span');
    badge.textContent = monitor.success === 1 ? 'Up' : monitor.success === 0 ? 'Down' : 'Pending';
    badge.className = `badge ${monitor.success === 1 ? 'up' : monitor.success === 0 ? 'down' : 'pending'}`;
    status.append(badge);
    cell(row, monitor.uptime === null ? '—' : `${monitor.uptime}%`);
    cell(row, monitor.latency_ms === null ? '—' : `${monitor.latency_ms} ms`);
    cell(row, monitor.checked_at ? new Date(monitor.checked_at).toLocaleTimeString() : '—');
    const actions = cell(row, '');
    action(actions, 'Check', async () => { await request(`/api/monitors/${monitor.id}/check`, { method: 'POST' }); await refresh(); });
    action(actions, 'History', async () => { selected = monitor; await showHistory(); });
    action(actions, 'Remove', async () => {
      if (!confirm(`Remove ${monitor.name} and its check history?`)) return;
      await request(`/api/monitors/${monitor.id}`, { method: 'DELETE' });
      if (selected?.id === monitor.id) closeHistory();
      await refresh();
    }, 'danger');
  }
  if (selected) await showHistory();
}

async function showHistory() {
  const checks = await request(`/api/monitors/${selected.id}/checks`);
  $('history-title').textContent = `${selected.name} — recent checks`;
  $('history-panel').hidden = false;
  $('history').replaceChildren(); $('chart').replaceChildren();
  for (const check of checks) {
    const row = $('history').insertRow();
    cell(row, new Date(check.checked_at).toLocaleString());
    cell(row, check.status ?? '—'); cell(row, `${check.latency_ms} ms`);
    cell(row, check.success ? 'Success' : check.error || 'Failed');
  }
  const points = checks.slice(0, 30).reverse();
  const max = Math.max(1, ...points.map(point => point.latency_ms));
  $('chart-label').textContent = `Response time (ms), oldest to newest · peak ${points.length ? max : 0} ms`;
  for (const point of points) {
    const bar = document.createElement('div'); bar.className = `bar${point.success ? '' : ' failed'}`;
    bar.style.height = `${Math.max(3, 100 * point.latency_ms / max)}%`;
    bar.style.maxWidth = '44px';
    bar.title = `${new Date(point.checked_at).toLocaleTimeString()} · ${point.latency_ms} ms`;
    $('chart').append(bar);
  }
}

function closeHistory() { selected = null; $('history-panel').hidden = true; }
$('close-history').onclick = closeHistory;
$('refresh').onclick = () => refresh().catch(error => $('message').textContent = error.message);
$('add-form').onsubmit = async event => {
  event.preventDefault();
  try {
    await request('/api/monitors', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('name').value, url: $('url').value, interval_seconds: Number($('interval').value) }) });
    event.target.reset(); $('message').textContent = ''; await refresh();
  } catch (error) { $('message').textContent = error.message; }
};
refresh().catch(error => $('message').textContent = error.message);
setInterval(() => refresh().catch(error => $('message').textContent = error.message), 5000);
