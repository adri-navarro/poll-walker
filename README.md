# Poll Walker

A fast, lightweight, self-hostable web app for creating and sharing live polls. Built with React, Express, Server-Sent Events (SSE), and PostgreSQL via Bun's native SQL client — no account setup required.

## Features

- **Instant Poll Creation** — Add a question, optional description, and 2–12 answer options.
- **Rich Answer Options** — Attach optional links (auto-normalized `http`/`https` URLs) and extra notes to any option.
- **Single & Multiple Choice** — Support both single-selection and multi-selection polls.
- **Live Results via SSE** — Vote counts and percentages stream to all connected viewers in real time.
- **Vote Editing & Deduplication** — Prevents duplicate votes using HTTP-only voter cookies and optional per-poll hashed IP deduplication, while still letting voters edit their vote later.
- **Easy Sharing** — Generates short shareable URLs (`/poll/:id`) with one-click copy and native Web Share API support.
- **Recent Polls** — Browse the most recently created polls right from the home page.
- **Named, public votes** — Voters must enter a name (1–40 characters, unique per poll, case-insensitive). Names and the options each person chose are visible to everyone who can see the poll. The name cannot be changed when editing a vote; votes cast before this feature show as anonymous.
- **Privacy-minded** — IPs are never stored raw (HMAC-hashed per poll), inactive polls are deleted automatically, and Nginx logs are anonymised. See [Privacy](#privacy).
- **Light & Dark Mode** — Automatically follows your system theme with a manual toggle persisted in `localStorage`.

## Screenshots

### Create a Poll & Recent Polls
![Create Poll](docs/screenshots/create-poll.png)

### Voting View
![Poll Voting](docs/screenshots/poll-vote.png)

### Live Results (Light & Dark Mode)

| Light Mode | Dark Mode |
| :---: | :---: |
| ![Live Results - Light](docs/screenshots/poll-results.png) | ![Live Results - Dark](docs/screenshots/poll-results-dark.png) |

## Tech Stack

- **Frontend:** React 19, Vite 6
- **Backend:** Bun, Express 5, `cookie-parser`, Server-Sent Events (SSE)
- **Database:** PostgreSQL via Bun's built-in `SQL` client (`import { SQL } from 'bun'`)
- **Deployment:** Multi-stage Docker build + PostgreSQL + Nginx reverse proxy

## Getting Started

### Prerequisites

- **Local:** [Bun](https://bun.sh/) **1.x** and a running [PostgreSQL](https://www.postgresql.org/) database (e.g. via Docker)
- **Docker:** [Docker](https://www.docker.com/) and Docker Compose

### Option 1: Local Development

1. Configure `DATABASE_URL` (for example in `.env` copied from `.env.example`, or in your shell):
   ```bash
   cp .env.example .env
   ```

2. Install dependencies:
   ```bash
   bun install
   ```

3. Start both the Express API server and Vite dev server concurrently:
   ```bash
   bun run dev
   ```
   - **Frontend (Vite):** `http://localhost:5173` (proxies `/api` requests to the backend)
   - **Backend (Express):** `http://localhost:3001`

   You can also run them separately with `bun run dev:server` and `bun run dev:client`.

### Option 2: Local Production Build

Build the React frontend and serve everything from the Express server:

```bash
bun install
bun run build
bun start
```

The app will be available at `http://localhost:3001` (and on your LAN IP when `HOST=0.0.0.0`).

### Option 3: Docker Compose (Recommended for Self-Hosting)

The included `docker-compose.yml` runs Poll Walker with a PostgreSQL 17 database (persisted in a Docker volume) behind an Nginx reverse proxy (pre-configured for SSE streaming and gzip).

1. Create a `.env` file and set a strong `POSTGRES_PASSWORD` (Docker Compose requires it and will refuse to start without one):
   ```bash
   cp .env.example .env
   openssl rand -hex 24
   ```
   Paste the generated value into `POSTGRES_PASSWORD` in `.env` (using hex avoids special characters that would need URL-encoding in `DATABASE_URL`).

2. Build and start the containers:
   ```bash
   docker compose up -d --build
   ```

3. Open `http://localhost` (or `http://localhost:<HTTP_PORT>` if customized).

To stop the stack:
```bash
docker compose down
```

## Configuration

Configure the server using environment variables (or `.env` when using Docker Compose):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3001` | Port the Express server listens on. |
| `HOST` | `0.0.0.0` | Network interface to bind to. |
| `DATABASE_URL` | *(required / PG env vars)* | PostgreSQL connection string (e.g. `postgres://pollwalker:pollwalker@localhost:5432/pollwalker`). Automatically wired in Docker Compose. |
| `POSTGRES_DB` | `pollwalker` | *(Docker Compose)* PostgreSQL database name. |
| `POSTGRES_USER` | `pollwalker` | *(Docker Compose)* PostgreSQL username. |
| `POSTGRES_PASSWORD` | *(required)* | *(Docker Compose)* PostgreSQL password. Required in `.env` — generate a URL-safe one with `openssl rand -hex 24`. |
| `ENFORCE_IP_DEDUP` | `true` | Deduplicate votes by hashed client IP in addition to cookies. Set to `false` for shared office/event Wi-Fi. |
| `IP_HASH_SECRET` | *(auto-generated)* | Secret key for HMAC-hashing client IPs. If unset or empty, a random secret is generated once and persisted in PostgreSQL (`app_settings`). |
| `RETENTION_DAYS` | `365` | Polls with no activity (creation or votes) for this many days are deleted, along with their options and votes. Invalid or non-positive values fall back to `365`. |
| `PUBLIC_BASE_URL` | *(inferred from request)* | Public base URL used to build shareable poll links returned by the MCP server (e.g. `https://pollwalker.itsadri.dev`). |
| `MCP_CREATE_RATE_LIMIT` | `20` | Max polls a single IP can create via `/mcp` per 15-minute window. |
| `MCP_UPDATE_RATE_LIMIT` | `60` | Max poll edits a single IP can make via `/mcp` per 15-minute window. |
| `HTTP_PORT` | `80` | *(Docker Compose)* Host port exposed by Nginx. |

## Privacy

- **Hashed IPs** — Client IPs are never stored. Only a per-poll HMAC-SHA256 hash (keyed by `IP_HASH_SECRET`) is kept for vote deduplication, so hashes cannot be reversed or linked across polls without the secret.
- **Retention** — A poll is deleted (with its options, votes and voter records) once its last activity is older than `RETENTION_DAYS`. The cleanup runs at startup and then hourly.
- **Anonymised logs** — The bundled Nginx logs the last IPv4 octet (or the IPv6 interface bits) masked, request path without query string, and no referer. Nginx always overwrites `X-Forwarded-For` with the real peer address, so clients cannot spoof it. Docker logs rotate at 10 MB x 3 files per container.
- **Cookie** — A single HTTP-only voter cookie, marked `Secure` when the site is served over HTTPS through the bundled Nginx configuration.
- **Upgrading** — IP hashes stored by earlier versions (plain SHA-256) no longer match, so IP deduplication restarts for old polls; the voter cookie still works. Changing `IP_HASH_SECRET` or losing the data volume resets IP deduplication again.
- **Proxy chain** — The bundled Nginx must be the first and only hop. If you put another proxy or TLS terminator in front of it, configure `X-Forwarded-For` / `X-Forwarded-Proto` handling accordingly; otherwise all voters share one IP hash and the voter cookie will not be marked `Secure`.
- **Port 3001** — The server trusts exactly one proxy hop (`trust proxy` = 1), so do not expose port 3001 publicly; clients could spoof their IP via `X-Forwarded-For`.
- **Nginx error log** — Limited to `crit` so logs stay free of client IPs and query strings.

## Legal pages

The site ships Spanish/English legal pages (Aviso legal, Política de privacidad, Política de cookies, Términos de uso) as a starting point for a site published in Spain. They are **not legal advice**; have them reviewed by a lawyer.

- **Config:** `src/legal.config.ts` holds the domain, contact email and hosting provider; no placeholders remain and no personal owner details such as name, NIF/CIF or address are kept anywhere. Set `LAST_UPDATED` when texts change and keep `RETENTION_MONTHS` in sync with `RETENTION_DAYS`.
- **Routes:** `/aviso-legal`, `/privacidad`, `/cookies`, `/terminos` (linked from the footer and near the create/vote buttons).
- **No cookie banner:** the only storage is the first-party `pw_voter_id` cookie (set when voting, needed to prevent duplicate votes and edit votes) and the `theme`/`lang` preferences in `localStorage`. All are strictly necessary or user-chosen preferences, exempt from consent under LSSI art. 22.2. If you add analytics or any third-party script, you must add consent handling and update the texts.

## Public MCP Server

Poll Walker exposes a **public, stateless Streamable HTTP MCP endpoint** at `/mcp` (no authentication required) so any AI assistant or MCP client can create and inspect polls directly.

- **Endpoint:** `https://pollwalker.itsadri.dev/mcp` (or `http://localhost:3001/mcp` locally)
- **Transport:** MCP Streamable HTTP (`POST /mcp`, CORS enabled)
- **Tools:**
  - `create_poll` — Create a single-question or multi-question poll (1–10 questions, 2–12 options each) with optional links (`url`), extra notes (`details`), single/multiple choice, and description. Returns the public shareable poll URL and an `editToken` (stored hashed in PostgreSQL) required to edit the poll later.
  - `update_poll` — Edit an existing poll using its `editToken`. Update the title, description, or questions/options (passing existing question/option `id` values preserves existing votes; omitting `id` adds new ones; omitting an existing item removes it). Live viewers receive updates over SSE.
  - `get_poll` — Retrieve a poll and its live results by ID or URL.
  - `list_recent_polls` — List recently created public polls with their URLs and voter counts.

### Client Configuration Example

```json
{
  "mcpServers": {
    "poll-walker": {
      "url": "https://pollwalker.itsadri.dev/mcp"
    }
  }
}
```

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/mcp` | Public Streamable HTTP MCP endpoint (`create_poll`, `update_poll`, `get_poll`, `list_recent_polls`). |
| `GET` | `/api/health` | Health check (`{ "status": "ok" }`). |
| `GET` | `/api/polls` | List the 12 most recent polls. |
| `POST` | `/api/polls` | Create a new poll. |
| `GET` | `/api/polls/:id` | Fetch a poll's details, results, and current voter state. |
| `POST` | `/api/polls/:id/vote` | Submit a vote (`{ optionIds, name }`; `name` is required). |
| `PUT` | `/api/polls/:id/vote` | Update an existing vote. |
| `GET` | `/api/polls/:id/stream` | Subscribe to live poll result updates via SSE. |

## Project Structure

```text
poll-walker/
├── server/
│   ├── index.ts          # Express API, SSE broadcaster, and static file server
│   ├── mcp.ts            # Public Streamable HTTP MCP server (/mcp)
│   ├── validation.ts     # Shared poll & option URL validation helpers
│   └── db.ts             # PostgreSQL schema and query helpers (Bun.SQL)
├── src/
│   ├── App.jsx           # Routing, theme toggle, and layout shell
│   ├── api.js            # Frontend API & EventSource helpers
│   ├── index.css         # Light/dark theme styles
│   └── components/
│       ├── CreatePoll.jsx
│       ├── PollView.jsx
│       └── RecentPolls.jsx
├── nginx/
│   └── default.conf      # Reverse proxy config with SSE streaming support
├── docs/screenshots/     # App screenshots for documentation
├── Dockerfile
├── docker-compose.yml
└── .env.example
```
