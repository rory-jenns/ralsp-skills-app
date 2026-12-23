# Skills Web App (Vite.js + Node Server)

Deployed at http://ralsp-skills-master.staging-k8s.jasmin.ac.uk/

## Running locally

- Write the `.env` file and fill in appropriate values (copy `.env.template`)
- Run `docker compose up`
- Access the page at "http://localhost:8080/"

Details of developer settings are given in [developer_settings.md](./developer_settings.md)

This will deploy three containers defined by `docker-compose.yml`, a Vite JS frontend, a Node JS backend, and a PostgreSQL database.

## Sign-in & admin setup

Sign-in is via GitHub only; an account is created the first time someone signs in. Users whose email is listed in the environment variable `ADMIN_EMAIL` (comma-separated list) are made admins.

The GITHUB_CLIENT values require setting up an OAUTH App token with a github account. 
- [recommended] Either create one with your GitHub account 
    - Go to:
        - GitHub > Settings > Developer Settings > OAuth Apps > New OAuth App
    - Set
        - "Homepage URL" - http://localhost:8080
        - "Redirect URI" - http://localhost:8080/auth/github/callback
    - "Generate a new client secret"
    - Remaining values are unimportant
- [CEDA only] or ask for values from a developer (e.g. @rory-jenns)

GITHUB_CLIENT_ID
GITHUB_CLIENT_SECRET

## Database Bootstrapping

Details on how to bootstrap data in the database is in [server/db_bootstrap](server/db_bootstrap/README.md)

Or use the interface, but this can take longer.

Note: there is currently no way to create dummy users, as only GitHub accounts can be used to sign in via SSO.

## Testing

The GitHub workflow [.github/workflows/ci.yml](.github/workflows/ci.yml) will run the tests

The Backend tests can be ran by command:
```
docker compose -f compose-test.yml up --exit-code-from tests
```

## Deployment

Further required development settings are described in [developer_settings.md](./developer_settings.md), which are more relevant for full deployment.
