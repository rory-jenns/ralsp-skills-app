# Skills Web App (Vite + React + TypeScript)

This is a lightweight starter scaffolded for Vite + React + TypeScript + Tailwind CSS, with ESLint, Prettier, and Vitest configured.

Quick start (PowerShell)

Open a PowerShell prompt in the project root and run:

```powershell
npm install
npm run dev
```

Build and preview:

```powershell
npm run build
npm run preview
```

Run lint, format and tests:

```powershell
npm run lint
npm run format
npm run test
npm run typecheck
```

Notes

- This project uses npm. If you prefer pnpm or yarn, adjust accordingly.
- Tailwind is configured via `tailwind.config.cjs` and `postcss.config.cjs`.

## Running the backend and frontend

Run with:

- Start the API server with `npm run dev:api`
- Start the frontend with `npm run dev`
- Or start both together with `npm run dev:all`

## Sign-in & admin setup

Sign-in is via GitHub only; an account is created the first time someone signs in. Users whose email is
listed in `ADMIN_EMAIL` (comma-separated) are made admins. To smoke-test an authenticated request, sign in
through the web app, copy `localStorage.token`, then run from the `server/` folder:

```bash
API_BASE=http://localhost:4000 node test-auth.js <token>
```

## Deployment

### Overview

This project uses a two-service deployment:

- **Frontend**: Deployed to Netlify (static hosting)
- **Backend**: Deployed to Render, Railway, or similar (Node.js hosting)

See [DEPLOYMENT.md](./DEPLOYMENT.md) for detailed deployment instructions.
