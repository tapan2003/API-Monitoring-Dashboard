# API Monitoring Dashboard

A small local tool for monitoring HTTP endpoints. Add a URL and check interval to track availability, response time and recent failures.

![Dashboard showing successful and failed local checks](screenshot.png)

## Features

- Scheduled and manual HTTP checks, with a five-second request timeout.
- SQLite storage for monitors and 30 days of history.
- Last response status, latency, and percentage of successful checks over the past 24 hours.
- Recent latency chart and individual check history.
- Input validation and duplicate URL detection.

## Run

Requires Node.js 20 or newer.

```bash
npm install
npm test
npm start
```

Open `http://127.0.0.1:3000`. Add your API or a public HTTP endpoint. The scheduler checks due endpoints every five seconds. The application runs locally and can monitor endpoints accessible from that machine. The 24-hour uptime value is based on recorded checks, so gaps while the application is stopped are not counted. HTTP 2xx and 3xx responses are treated as successful, with redirects disabled. The response time includes request setup and receiving the response headers.

## Stack

Node.js, Express, SQLite (`better-sqlite3`), HTML, CSS and JavaScript. The integration test exercises validation, duplicate detection, successful and failed checks, uptime calculation and deletion.
