const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

async function teamWith(...members) {
    await query("INSERT INTO teams (id, name) VALUES ('t1', 'Team')")
    for (const m of members) await query("INSERT INTO user_teams (user_id, team_id) VALUES ($1, 't1')", [m.id])
}

describe('GET /api/users', () => {
    it('lists users without emails', async () => {
        const user = await makeUser()
        await makeUser()
        const res = await api('GET', '/api/users', { token: user.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.length, 2)
        for (const u of res.body) assert.equal(u.email, undefined)
    })

    it('filters by team_id', async () => {
        const a = await makeUser()
        await makeUser()
        await teamWith(a)
        const res = await api('GET', '/api/users?team_id=t1', { token: a.token })
        assert.deepEqual(res.body.map(u => u.id), [a.id])
    })

    it('requires sign-in', async () => {
        assert.equal((await api('GET', '/api/users')).status, 401)
    })
})

describe('GET /api/users/:id', () => {
    it('returns a user without their email', async () => {
        const user = await makeUser({ name: 'Ada' })
        const res = await api('GET', `/api/users/${user.id}`, { token: user.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Ada')
        assert.equal(res.body.email, undefined)
    })

    it('returns 404 for an unknown user, and requires sign-in', async () => {
        const user = await makeUser()
        assert.equal((await api('GET', '/api/users/nope', { token: user.token })).status, 404)
        assert.equal((await api('GET', `/api/users/${user.id}`)).status, 401)
    })
})

describe('GET /api/admin/users', () => {
    it('lists users with emails for admins, optionally by team', async () => {
        const admin = await makeAdmin({ email: 'admin@example.com' })
        const user = await makeUser({ email: 'user@example.com' })
        await teamWith(user)
        const all = await api('GET', '/api/admin/users', { token: admin.token })
        assert.equal(all.status, 200)
        assert.deepEqual(all.body.map(u => u.email).sort(), ['admin@example.com', 'user@example.com'])
        const team = await api('GET', '/api/admin/users?team_id=t1', { token: admin.token })
        assert.deepEqual(team.body.map(u => u.id), [user.id])
    })

    it('forbids non-admins', async () => {
        const user = await makeUser()
        assert.equal((await api('GET', '/api/admin/users', { token: user.token })).status, 403)
        assert.equal((await api('GET', '/api/admin/users')).status, 401)
    })
})

describe('GET /api/admin/users/:id', () => {
    it('returns a user with email for admins', async () => {
        const admin = await makeAdmin()
        const user = await makeUser({ email: 'user@example.com' })
        const res = await api('GET', `/api/admin/users/${user.id}`, { token: admin.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.email, 'user@example.com')
        assert.equal((await api('GET', '/api/admin/users/nope', { token: admin.token })).status, 404)
    })

    it('forbids non-admins', async () => {
        const user = await makeUser()
        assert.equal((await api('GET', `/api/admin/users/${user.id}`, { token: user.token })).status, 403)
    })
})

describe('POST /api/users', () => {
    it('lets an admin create a user, returning no email', async () => {
        const admin = await makeAdmin()
        const res = await api('POST', '/api/users', { token: admin.token, body: { name: 'New', email: 'new@example.com', role: 'admin' } })
        assert.equal(res.status, 201)
        assert.equal(res.body.role, 'admin')
        assert.equal(res.body.email, undefined)
        const [row] = await query('SELECT email FROM users WHERE id = $1', [res.body.id])
        assert.equal(row.email, 'new@example.com')
    })

    it('treats any role other than admin as user', async () => {
        const admin = await makeAdmin()
        const res = await api('POST', '/api/users', { token: admin.token, body: { email: 'x@example.com', role: 'superuser' } })
        assert.equal(res.body.role, 'user')
    })

    it('requires an email, and rejects a duplicate one', async () => {
        const admin = await makeAdmin({ email: 'taken@example.com' })
        assert.equal((await api('POST', '/api/users', { token: admin.token, body: { name: 'No email' } })).status, 400)
        assert.equal((await api('POST', '/api/users', { token: admin.token, body: { email: 'taken@example.com' } })).status, 409)
    })

    it('forbids non-admins', async () => {
        const user = await makeUser()
        assert.equal((await api('POST', '/api/users', { token: user.token, body: { email: 'x@example.com' } })).status, 403)
    })
})

describe('PUT /api/users/:id', () => {
    it('lets a user rename themselves', async () => {
        const user = await makeUser()
        const res = await api('PUT', `/api/users/${user.id}`, { token: user.token, body: { name: 'Renamed' } })
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Renamed')
    })

    it('ignores email changes, even from admins', async () => {
        const user = await makeUser({ email: 'keep@example.com' })
        const admin = await makeAdmin()
        await api('PUT', `/api/users/${user.id}`, { token: user.token, body: { email: 'boss@example.com' } })
        await api('PUT', `/api/users/${user.id}`, { token: admin.token, body: { email: 'other@example.com' } })
        const [row] = await query('SELECT email FROM users WHERE id = $1', [user.id])
        assert.equal(row.email, 'keep@example.com')
    })

    it('only lets admins change roles', async () => {
        const user = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await api('PUT', `/api/users/${user.id}`, { token: user.token, body: { role: 'admin' } })).status, 403)
        const res = await api('PUT', `/api/users/${user.id}`, { token: admin.token, body: { role: 'admin' } })
        assert.equal(res.status, 200)
        assert.equal(res.body.role, 'admin')
    })

    it('forbids editing someone else', async () => {
        const user = await makeUser()
        const other = await makeUser()
        assert.equal((await api('PUT', `/api/users/${other.id}`, { token: user.token, body: { name: 'X' } })).status, 403)
    })

    it('returns 404 for an unknown user', async () => {
        const admin = await makeAdmin()
        assert.equal((await api('PUT', '/api/users/nope', { token: admin.token, body: { name: 'X' } })).status, 404)
    })
})

describe('DELETE /api/users/:id', () => {
    it('lets an admin delete a user', async () => {
        const admin = await makeAdmin()
        const user = await makeUser()
        assert.equal((await api('DELETE', `/api/users/${user.id}`, { token: admin.token })).status, 200)
        assert.equal((await query('SELECT * FROM users WHERE id = $1', [user.id])).length, 0)
        assert.equal((await api('DELETE', `/api/users/${user.id}`, { token: admin.token })).status, 404)
    })

    it('forbids non-admins, even deleting themselves', async () => {
        const user = await makeUser()
        assert.equal((await api('DELETE', `/api/users/${user.id}`, { token: user.token })).status, 403)
    })
})
