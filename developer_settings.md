# Developer settings

Environment variables and development flags used by the app.

**Where values come from**
- **Docker** (`docker compose up`): Compose reads the repo-root `.env` and passes values into each
  container, as wired in `docker-compose.yml`. Some values are fixed in that file (noted below).
- **Local** (run each project separately: `npm run dev` in `server/` and in `client/`): the API loads `.env`
  from the directory it is started in (`server/`) through `dotenv`. Vite loads `VITE_*` variables from
  `.env` files in `client/`.
- `.env` is gitignored. Never commit secrets.

> `VITE_*` variables are compiled into the browser bundle, so anyone can read them. Never put a secret in one.

## API server (`server/`)

| Variable | Secret | Possible values | Purpose |
| --- | --- | --- | --- |
| `JWT_SECRET` | SECRET | Long random string. **Required**: the server exits at startup without it. | Signs and verifies the app's login tokens (HS256, valid 24h). Changing it signs everyone out. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `DATABASE_URL` | SECRET | Postgres connection URL, e.g. `postgres://user:pass@host:5432/db`. **Required.** | The database the API uses. Docker builds it from `POSTGRES_PASSWORD`: `postgres://skills:${POSTGRES_PASSWORD}@db:5432/skills`. |
| `PORT` |  | Port number. Default `4000`. | Port the API listens on. Docker sets `4000`. |
| `FRONTEND_ORIGIN` |  | Origin URL. Default `http://localhost:5173`. | The only origin CORS allows, also used by the "requests must come from the web app" check on `/api`. Docker sets `http://localhost:8080`. In production, set it to the deployed frontend's URL. |
| `GITHUB_CLIENT_ID` |  | GitHub OAuth App client ID. | Exchanges the GitHub sign-in code for a token. Without it (or the secret), sign-in fails with "GitHub login is not configured". Must match `VITE_GITHUB_CLIENT_ID`. |
| `GITHUB_CLIENT_SECRET` | SECRET | GitHub OAuth App client secret. | Used with `GITHUB_CLIENT_ID` for the token exchange. |
| `ADMIN_EMAIL` |  | Comma-separated email addresses, case-insensitive. Default: empty (no one). | Users who sign in with one of these verified GitHub emails become admins. Existing users are promoted on their next sign-in. It never demotes. |
| `NODE_ENV` |  | `production`, or anything else / unset. | In production, GitHub sign-in server errors return a plain "Server error". Otherwise the error details are returned to help debugging. |

## Database (Docker `db` service)

| Variable | Secret | Possible values | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | SECRET | String. | Password for the Postgres `skills` user. Used by the `db` container and inside the API's `DATABASE_URL`. Changing it after the `pg_data` volume exists has no effect on the existing database. |
| `POSTGRES_DB`, `POSTGRES_USER` |  | Fixed to `skills` in `docker-compose.yml`. | Database and user names. |

## Frontend (Vite, `src/`)

| Variable | Secret | Possible values | Purpose |
| --- | --- | --- | --- |
| `VITE_GITHUB_CLIENT_ID` |  | GitHub OAuth App client ID (public). **Required** for sign-in. | Sent to GitHub when the user clicks "Sign in with GitHub". Docker fills it from `GITHUB_CLIENT_ID`. |
| `VITE_API_URL` |  | Base URL of the API, e.g. `https://api.example.com`, or empty. Default: empty. | Prefix for all API calls. Leave it empty in development so calls go to `/api` on the same origin and the Vite proxy forwards them. Production builds warn in the console if it's unset. |
| `VITE_API_PAGE_ACCESS` |  | `all` \| `admin`. Default: `all` in development, `admin` in production builds. | Who sees the "API" nav link and the `/use_api` tester page. It only hides the page; the API itself is unchanged. |
| `API_PROXY_TARGET` |  | URL. Default `http://localhost:4000`. | Dev server only: where Vite forwards `/api` requests. Docker sets `http://api:4000`. |
| `VITE_USE_POLLING` |  | `true` \| anything else. Default: off. | Dev server only: watch files by polling every 300 ms. Needed in Docker on macOS, where bind mounts don't pass file-change events. Docker sets `true`. |

Vite also provides `import.meta.env.DEV` (true under `npm run dev`) and `import.meta.env.MODE`
(`development` or `production`). These are not set by hand. They decide the `VITE_API_PAGE_ACCESS` default and the `VITE_API_URL` warning.

## Scripts

| Variable / argument | Secret | Possible values | Purpose |
| --- | --- | --- | --- |
| `API_TOKEN` (`server/db_bootstrap/seed.js`) | SECRET | An admin's login token (`localStorage.token` while signed in as an admin). Required unless `--dry-run`. | Authorises the seed script's bulk requests. |
| `API_URL` (`server/db_bootstrap/seed.js`) |  | App URL. Default `http://localhost:8080`; use `http://localhost:4000` for an API run without Docker. | Where the seed script sends requests. |
| first argument (`server/migrate-json-to-pg.js`) |  | Path to a lowdb `db.json`. Default `server/db.json`. | One-time import from the old JSON store into Postgres. Uses `DATABASE_URL`. Note: it still writes columns the current schema has removed. |

## API tests (`server/`, `npm test`)

| Variable | Secret | Possible values | Purpose |
| --- | --- | --- | --- |
| `TEST_DATABASE_URL` | SECRET | Postgres connection URL whose database name ends in `_test`. Default: `DATABASE_URL` with `_test` added to the database name. | The database the tests use. It is created if missing and **emptied before every test**, so it must never be a real database. The tests refuse any name not ending in `_test`. |

The tests set their own `JWT_SECRET`, `FRONTEND_ORIGIN`, `ADMIN_EMAIL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`
and `NODE_ENV`, and do not read `.env`. They never contact GitHub.

## Settings in code

These are not environment variables. Change them in the source.

| Setting | Where | Purpose |
| --- | --- | --- |
| `TOKEN_TTL` (`'24h'`) | `server/src/lib/config.js` | How long a login lasts. |
| `NAME_RULES` | `server/src/lib/names.js`, mirrored in `src/teamNames.ts` | Team-name whitelist, 80-character limit, reserved names (`create`) and uniqueness. Skill and category names must be unique ignoring case. Keep the server and frontend copies in sync. |
| `OWNED_TABLES` (`teams`, `projects`) | `server/src/lib/helpers.js` | Tables whose creator owns rows and can edit them. Other tables are admin-only to edit. |
| `EDITABLE` | `server/src/lib/helpers.js` | Which request-body fields each table accepts. |
