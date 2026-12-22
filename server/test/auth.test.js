const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const { api, makeUser, query, github, TEST_ENV } = require('./helpers')

describe('requireAppAccess (on every /api route)', () => {
    it('rejects requests without the X-Requested-With header or the app origin', async () => {
        const res = await api('GET', '/api/teams', { headers: { 'X-Requested-With': '' } })
        assert.equal(res.status, 403)
    })

    it('accepts requests from the app origin', async () => {
        const res = await api('GET', '/api/teams', { headers: { 'X-Requested-With': '', Origin: TEST_ENV.FRONTEND_ORIGIN } })
        assert.equal(res.status, 200)
    })
})

describe('GET /api/auth/me', () => {
    it('returns the signed-in user without their email', async () => {
        const user = await makeUser({ name: 'Ada' })
        const res = await api('GET', '/api/auth/me', { token: user.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.id, user.id)
        assert.equal(res.body.name, 'Ada')
        assert.equal(res.body.email, undefined)
    })

    it('requires a token', async () => {
        assert.equal((await api('GET', '/api/auth/me')).status, 401)
    })

    it('rejects a token signed with another secret', async () => {
        const user = await makeUser()
        const token = jwt.sign({ id: user.id }, 'wrong-secret', { expiresIn: '1h' })
        assert.equal((await api('GET', '/api/auth/me', { token })).status, 401)
    })

    it('rejects a token without an expiry that was issued over 24h ago', async () => {
        const user = await makeUser()
        const iat = Math.floor(Date.now() / 1000) - 25 * 60 * 60
        const token = jwt.sign({ id: user.id, iat }, TEST_ENV.JWT_SECRET)
        assert.equal((await api('GET', '/api/auth/me', { token })).status, 401)
    })

    it('rejects a token for a user who no longer exists', async () => {
        const user = await makeUser()
        await query('DELETE FROM users WHERE id = $1', [user.id])
        assert.equal((await api('GET', '/api/auth/me', { token: user.token })).status, 401)
    })
})

describe('POST /api/auth/github', () => {
    const signIn = () => api('POST', '/api/auth/github', { body: { code: 'abc' } })

    it('requires a code', async () => {
        const res = await api('POST', '/api/auth/github', { body: {} })
        assert.equal(res.status, 400)
    })

    it('creates a new user and returns a working token', async () => {
        const res = await signIn()
        assert.equal(res.status, 200)
        assert.equal(res.body.user.name, 'Octo Cat')
        assert.equal(res.body.user.role, 'user')
        assert.equal(res.body.user.email, undefined)

        const [row] = await query('SELECT * FROM users')
        assert.equal(row.email, 'octo@example.com')
        assert.equal(row.github_id, '1001')

        const me = await api('GET', '/api/auth/me', { token: res.body.token })
        assert.equal(me.body.id, row.id)

        // The code is exchanged using the configured client id and secret
        const exchange = JSON.parse(github.calls[0].opts.body)
        assert.deepEqual(exchange, { client_id: 'test-client-id', client_secret: 'test-client-secret', code: 'abc' })
    })

    it('finds the same user on the next sign-in by GitHub id', async () => {
        const first = await signIn()
        github.emails.body = [{ email: 'changed@example.com', primary: true, verified: true }]
        const second = await signIn()
        assert.equal(second.body.user.id, first.body.user.id)
        assert.equal((await query('SELECT COUNT(*)::int AS n FROM users'))[0].n, 1)
    })

    it('links an existing user by verified email', async () => {
        const existing = await makeUser({ email: 'octo@example.com' })
        const res = await signIn()
        assert.equal(res.body.user.id, existing.id)
        const [row] = await query('SELECT github_id FROM users WHERE id = $1', [existing.id])
        assert.equal(row.github_id, '1001')
    })

    it('makes users in ADMIN_EMAIL admins, case-insensitively', async () => {
        github.emails.body = [{ email: 'second.boss@EXAMPLE.com', primary: true, verified: true }]
        const res = await signIn()
        assert.equal(res.body.user.role, 'admin')
    })

    it('promotes an existing user listed in ADMIN_EMAIL', async () => {
        const existing = await makeUser({ email: 'boss@example.com' })
        github.emails.body = [{ email: 'boss@example.com', primary: true, verified: true }]
        const res = await signIn()
        assert.equal(res.body.user.id, existing.id)
        assert.equal(res.body.user.role, 'admin')
    })

    it('reports a rejected code as a token_exchange failure', async () => {
        github.token = { status: 200, body: { error: 'bad_verification_code', error_description: 'The code is bad' } }
        const res = await signIn()
        assert.equal(res.status, 401)
        assert.equal(res.body.stage, 'token_exchange')
        assert.equal(res.body.detail, 'The code is bad')
    })

    it('reports a failed profile fetch', async () => {
        github.profile = { status: 500, body: { message: 'boom' } }
        const res = await signIn()
        assert.equal(res.status, 502)
        assert.equal(res.body.stage, 'profile_fetch')
    })

    it('reports a failed email fetch', async () => {
        github.emails = { status: 403, body: { message: 'Resource not accessible' } }
        const res = await signIn()
        assert.equal(res.status, 502)
        assert.equal(res.body.stage, 'email_fetch')
    })

    it('rejects an account with no verified primary email', async () => {
        github.emails.body = [{ email: 'octo@example.com', primary: true, verified: false }]
        const res = await signIn()
        assert.equal(res.status, 400)
        assert.equal(res.body.stage, 'email_check')
        assert.equal((await query('SELECT * FROM users')).length, 0)
    })

    it('reports when GitHub cannot be reached', async () => {
        github.networkError = true
        const res = await signIn()
        assert.equal(res.status, 502)
        assert.equal(res.body.stage, 'network')
        assert.match(res.body.detail, /github\.com: ENOTFOUND/)
    })
})

describe('errors', () => {
    it('returns 400 for invalid JSON', async () => {
        const res = await api('POST', '/api/auth/github', { rawBody: '{not json' })
        assert.equal(res.status, 400)
        assert.equal(res.body.error, 'Invalid JSON')
    })
})
