// Shared setup for the API tests. Every test file requires this first.
//
// The tests run the real app against a real Postgres database, which they empty before each test,
// so they never use the dev database: they use TEST_DATABASE_URL if set, otherwise DATABASE_URL with
// "_test" added to the database name. The database is created if it doesn't exist, and the tests refuse
// to run unless its name ends in "_test".
const { before, after, beforeEach } = require('node:test')
const { Client } = require('pg')

// Fixed test settings. These must be set before ../db or ../src/config are loaded, since both read
// the environment when first required. .env is never loaded here.
const TEST_ENV = {
    JWT_SECRET: 'test-jwt-secret',
    FRONTEND_ORIGIN: 'http://app.test',
    ADMIN_EMAIL: 'boss@example.com, Second.Boss@example.com',
    GITHUB_CLIENT_ID: 'test-client-id',
    GITHUB_CLIENT_SECRET: 'test-client-secret',
    NODE_ENV: 'test',
}
Object.assign(process.env, TEST_ENV)

function testDatabaseUrl() {
    const raw = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL
    if (!raw) throw new Error('Set TEST_DATABASE_URL (or DATABASE_URL) to run the tests')
    const url = new URL(raw)
    if (!process.env.TEST_DATABASE_URL) url.pathname = `${url.pathname}_test`
    const name = url.pathname.slice(1)
    if (!/^\w+_test$/.test(name)) {
        throw new Error(`Refusing to run tests against database "${name}": its name must end in _test`)
    }
    return { url: url.toString(), name }
}

const testDb = testDatabaseUrl()
process.env.DATABASE_URL = testDb.url

// Creates the test database if it doesn't exist yet, by connecting to the server's postgres database
async function ensureDatabase() {
    const adminUrl = new URL(testDb.url)
    adminUrl.pathname = '/postgres'
    const client = new Client({ connectionString: adminUrl.toString() })
    await client.connect()
    try {
        const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [testDb.name])
        // The name was checked against /^\w+_test$/ above, so it is safe to interpolate
        if (!rowCount) await client.query(`CREATE DATABASE "${testDb.name}"`)
    } finally {
        await client.end()
    }
}

// ---------- GitHub stub ----------

// The app calls GitHub through globalThis.fetch. Requests to GitHub are answered from `github` below;
// everything else (the tests' own requests to the app) goes to the real fetch.
const realFetch = globalThis.fetch
const github = {}
function resetGithub() {
    Object.assign(github, {
        token: { status: 200, body: { access_token: 'gh-token' } },
        profile: { status: 200, body: { id: 1001, login: 'octo', name: 'Octo Cat' } },
        emails: { status: 200, body: [{ email: 'octo@example.com', primary: true, verified: true }] },
        networkError: false,
        calls: [],
    })
}
resetGithub()

globalThis.fetch = async (url, opts = {}) => {
    const href = String(url)
    const routes = {
        'https://github.com/login/oauth/access_token': 'token',
        'https://api.github.com/user': 'profile',
        'https://api.github.com/user/emails': 'emails',
    }
    const key = routes[href]
    if (!key) return realFetch(url, opts)
    github.calls.push({ url: href, opts })
    if (github.networkError) {
        const err = new TypeError('fetch failed')
        err.cause = { code: 'ENOTFOUND' }
        throw err
    }
    const { status, body } = github[key]
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// ---------- app, database and requests ----------

let server
let baseUrl
let pool

before(async () => {
    await ensureDatabase()
    const db = require('../db')
    pool = db.pool
    await db.initSchema()
    const app = require('../src/app')
    await new Promise(resolve => {
        server = app.listen(0, '127.0.0.1', resolve)
    })
    baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
    await new Promise(resolve => server?.close(resolve))
    await pool?.end()
})

const TABLES = 'users, teams, categories, skills, user_skills, projects, project_skills, user_ignored_skills, user_teams'
beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES} CASCADE`)
    resetGithub()
})

// Sends a request as the web app would (the X-Requested-With header passes requireAppAccess).
// Returns { status, body }, with body parsed as JSON when possible.
async function api(method, path, { token, body, headers = {}, rawBody } = {}) {
    const res = await realFetch(baseUrl + path, {
        method,
        headers: {
            'X-Requested-With': 'XMLHttpRequest',
            ...(body !== undefined || rawBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...headers,
        },
        body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
    const text = await res.text()
    let parsed = text
    try { parsed = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, body: parsed }
}

// Inserts a user straight into the database and signs a token for them, as sign-in would
let userCount = 0
async function makeUser({ name, email, role = 'user' } = {}) {
    const { newId } = require('../db')
    const { signToken } = require('../src/lib/helpers')
    userCount++
    const row = {
        id: newId(),
        name: name ?? `User ${userCount}`,
        email: email ?? `user${userCount}@example.com`,
        role,
    }
    await pool.query('INSERT INTO users (id, name, email, role) VALUES ($1, $2, $3, $4)',
        [row.id, row.name, row.email, row.role])
    return { ...row, token: signToken(row) }
}
const makeAdmin = (opts = {}) => makeUser({ name: 'Admin', ...opts, role: 'admin' })

// Direct database access for setting up data and checking results
const query = (sql, params) => pool.query(sql, params).then(r => r.rows)

module.exports = {
    api,
    makeUser,
    makeAdmin,
    query,
    github,
    TEST_ENV,
    get baseUrl() { return baseUrl },
}
