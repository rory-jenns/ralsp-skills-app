const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

beforeEach(async () => {
    await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust')")
})

const addSkill = (user, skill_id = 'py', level = 'beginner', token = user.token) =>
    api('POST', `/api/users/${user.id}/skills`, { token, body: { skill_id, level } })

describe('POST /api/users/:id/skills', () => {
    it('lets a user add a skill to themselves', async () => {
        const user = await makeUser()
        const res = await addSkill(user)
        assert.equal(res.status, 200)
        assert.equal(res.body.user_id, user.id)
        assert.equal(res.body.level, 'beginner')
    })

    it('lets an admin add a skill to anyone, and forbids other users', async () => {
        const user = await makeUser()
        const other = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await addSkill(user, 'py', 'expert', admin.token)).status, 200)
        assert.equal((await addSkill(user, 'rs', 'expert', other.token)).status, 403)
    })

    it('rejects a duplicate skill, an invalid level and an unknown skill', async () => {
        const user = await makeUser()
        await addSkill(user)
        assert.equal((await addSkill(user, 'py', 'expert')).status, 409)
        assert.equal((await addSkill(user, 'rs', 'guru')).status, 400)
        assert.equal((await addSkill(user, 'nope', 'expert')).status, 400)
    })
})

describe('GET /api/users/:id/skills and GET /api/user-skills', () => {
    it('list entries by user and by skill, without signing in', async () => {
        const a = await makeUser()
        const b = await makeUser()
        await addSkill(a, 'py')
        await addSkill(a, 'rs')
        await addSkill(b, 'py')

        const mine = await api('GET', `/api/users/${a.id}/skills`)
        assert.equal(mine.status, 200)
        assert.deepEqual(mine.body.map(s => s.skill_id).sort(), ['py', 'rs'])

        assert.equal((await api('GET', '/api/user-skills')).body.length, 3)
        assert.equal((await api('GET', '/api/user-skills?skill_id=py')).body.length, 2)
        assert.equal((await api('GET', `/api/user-skills?user_id=${b.id}&skill_id=rs`)).body.length, 0)
    })
})

describe('PUT /api/user-skills/:id', () => {
    it('lets the user change their level', async () => {
        const user = await makeUser()
        const entry = (await addSkill(user)).body
        const res = await api('PUT', `/api/user-skills/${entry.id}`, { token: user.token, body: { level: 'expert' } })
        assert.equal(res.status, 200)
        assert.equal(res.body.level, 'expert')
    })

    it('rejects an invalid level, forbids other users and returns 404 for an unknown entry', async () => {
        const user = await makeUser()
        const other = await makeUser()
        const entry = (await addSkill(user)).body
        assert.equal((await api('PUT', `/api/user-skills/${entry.id}`, { token: user.token, body: { level: 'guru' } })).status, 400)
        assert.equal((await api('PUT', `/api/user-skills/${entry.id}`, { token: other.token, body: { level: 'expert' } })).status, 403)
        assert.equal((await api('PUT', '/api/user-skills/nope', { token: user.token, body: { level: 'expert' } })).status, 404)
    })

    it('lets an admin change anyone’s level', async () => {
        const user = await makeUser()
        const admin = await makeAdmin()
        const entry = (await addSkill(user)).body
        assert.equal((await api('PUT', `/api/user-skills/${entry.id}`, { token: admin.token, body: { level: 'advanced' } })).status, 200)
    })
})

describe('DELETE /api/user-skills/:id', () => {
    it('lets the user remove an entry, and forbids other users', async () => {
        const user = await makeUser()
        const other = await makeUser()
        const entry = (await addSkill(user)).body
        assert.equal((await api('DELETE', `/api/user-skills/${entry.id}`, { token: other.token })).status, 403)
        assert.equal((await api('DELETE', `/api/user-skills/${entry.id}`, { token: user.token })).status, 200)
        assert.equal((await api('DELETE', `/api/user-skills/${entry.id}`, { token: user.token })).status, 404)
    })
})

describe('ignored skills', () => {
    const ignore = (user, skill_id, token = user.token) =>
        api('POST', `/api/users/${user.id}/ignored-skills`, { token, body: { skill_id } })
    const ignored = async user => (await api('GET', `/api/users/${user.id}/ignored-skills`)).body.sort()

    it('POST and GET /api/users/:id/ignored-skills: ignore skills, once each', async () => {
        const user = await makeUser()
        assert.equal((await ignore(user, 'py')).status, 201)
        assert.equal((await ignore(user, 'py')).status, 201)
        assert.equal((await ignore(user, 'rs')).status, 201)
        assert.deepEqual(await ignored(user), ['py', 'rs'])
    })

    it('POST requires skill_id, an existing skill, and self or admin', async () => {
        const user = await makeUser()
        const other = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await ignore(user, undefined)).status, 400)
        assert.equal((await ignore(user, 'nope')).status, 400)
        assert.equal((await ignore(user, 'py', other.token)).status, 403)
        assert.equal((await ignore(user, 'py', admin.token)).status, 201)
    })

    it('DELETE /api/users/:id/ignored-skills/:skillId un-ignores one skill', async () => {
        const user = await makeUser()
        const other = await makeUser()
        await ignore(user, 'py')
        await ignore(user, 'rs')
        assert.equal((await api('DELETE', `/api/users/${user.id}/ignored-skills/py`, { token: other.token })).status, 403)
        assert.equal((await api('DELETE', `/api/users/${user.id}/ignored-skills/py`, { token: user.token })).status, 200)
        assert.deepEqual(await ignored(user), ['rs'])
    })

    it('DELETE /api/users/:id/ignored-skills un-ignores all skills', async () => {
        const user = await makeUser()
        const other = await makeUser()
        await ignore(user, 'py')
        await ignore(user, 'rs')
        assert.equal((await api('DELETE', `/api/users/${user.id}/ignored-skills`, { token: other.token })).status, 403)
        const res = await api('DELETE', `/api/users/${user.id}/ignored-skills`, { token: user.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.restored, 2)
        assert.deepEqual(await ignored(user), [])
    })
})
