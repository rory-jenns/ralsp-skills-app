# Skills Web App (Vite.js + Node Server)

## Running locally

Run with `docker compose up`

Details of developer settings are given in [developer_settings.md](./developer_settings.md)

## Sign-in & admin setup

Sign-in is via GitHub only; an account is created the first time someone signs in. Users whose email is
listed in the environment variable `ADMIN_EMAIL` (comma-separated list) are made admins.
