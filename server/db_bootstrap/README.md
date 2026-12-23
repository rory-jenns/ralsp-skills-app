# Database bootstrap (seed data)

CSV files to seed a new database, and `seed.js`, which sends them through the admin bulk endpoints
(`POST /api/admin/bulk/...`). Everything refers to other rows by name, or by email for users: no ids.

## TL;DR

```sh
cd server
npm install   # once: the script uses csv-parse
# 1. Sign in to the app as an admin and copy your token: 
# localStorage.token in the browser console
# Find in: web page -> inspect -> Storage -> Local Storage -> http://localhost:8080 -> token
# 2. Seed categories and skills (these need no users)
API_TOKEN=<token> node db_bootstrap/seed.js --only categories,skills
# 3. Later: replace EMAIL_01@DOMAIN…EMAIL_25@DOMAIN in the other CSVs with real users' emails, then
API_TOKEN=<token> node db_bootstrap/seed.js
```

Re-running is safe: rows that already exist are skipped. Add `--dry-run` to check the files without sending
anything.

## Running it

From `server/`, with the app running and an admin's login token (`localStorage.token` in the browser while
signed in as an admin):

```sh
node db_bootstrap/seed.js --dry-run                                  # check the files; sends nothing
API_TOKEN=<token> node db_bootstrap/seed.js --only categories,skills # seed categories and skills
API_TOKEN=<token> node db_bootstrap/seed.js                          # seed everything
```

`API_URL` defaults to `http://localhost:8080`, the Docker dev server. Running the API without Docker, use
`API_URL=http://localhost:4000`. It needs Node 18.3 or later, and the server's packages (`npm install` in
`server/`; it uses `csv-parse`, a dev dependency).

Datasets are sent in this order, since each needs the ones before it: `categories`, `skills`, `teams`
(with `team_members.csv`), `projects` (with `project_skills.csv`), `user-skills`.

- **Safe to run again.** Rows that already exist are skipped, matched as the API does: names ignore case and
  extra spaces, team names also treat spaces and hyphens alike, and emails ignore case. Members of a team
  that already exists, and required skills of a project that already exists, are not added.
- **All or nothing per dataset.** If the API rejects any row, none of that dataset is created, the errors are
  printed with their CSV line numbers, and the run stops.
- **Users must exist first.** Users are created by signing in with GitHub (or by an admin, `POST /api/users`).

## Placeholder emails

`teams.csv`, `team_members.csv`, `projects.csv` and `user_skills.csv` use placeholder users,
`EMAIL_01@DOMAIN` to `EMAIL_25@DOMAIN`. Replace them with real users' emails before sending those files.
The script refuses to send any dataset that still contains a placeholder. Until then, seed only
categories and skills with `--only categories,skills`.

## File formats

Every file has a header row. Columns can be in any order, and extra columns are ignored. Empty optional
cells are left out. Use standard CSV quoting for values containing commas or quotes.

| File | Columns (**required**) | Notes |
| --- | --- | --- |
| `categories.csv` | **name** | Names must be unique, ignoring case and spacing. |
| `skills.csv` | **name**, category, tags | `category` is a category name. `tags` are separated by `;`. Names must be unique, ignoring case and spacing. |
| `teams.csv` | **name**, description, lead | `lead` is an email (the team's owner); default is the admin running the script. Team name rules apply: letters, numbers, spaces and `, . - _ = + & ' ? ! ( ) :`, at most 80 characters. |
| `team_members.csv` | **team**, **email** | One row per member. The team must be in `teams.csv`. The lead is a member only if listed here. |
| `projects.csv` | **name**, summary, status, team, owner | `team` is a team name, `owner` an email (default: the admin running the script). `status` is usually `planning`, `active`, `backlog` or `completed`. Names must be unique within this file. |
| `project_skills.csv` | **project**, **skill**, **min_level** | One row per required skill. The project must be in `projects.csv`. |
| `user_skills.csv` | **email**, **skill**, **level** | Each user may have each skill once. |

Levels are `beginner`, `intermediate`, `advanced` or `expert`.

## The data here

Fictional space-lab data: 11 categories, 67 skills, 6 teams (28 memberships across 25 users),
8 projects (29 required skills) and 173 user skills.
