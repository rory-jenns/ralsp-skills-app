const { describe, it, beforeEach } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, query } = require('./helpers')

describe('GET /api/search', () => {
    beforeEach(async () => {
        await makeUser({ name: 'Orbit Olga', email: 'olga@example.com' })
        await makeUser({ name: 'Bob', email: 'orbit-fan@example.com' })
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Orbital Mechanics'), ('c2', 'Design')")
        await query(`INSERT INTO skills (id, name, category_id, tags) VALUES
            ('s1', 'Trajectory', 'c1', '{}'), ('s2', 'Figma', 'c2', '{orbit}'), ('s3', 'Rust', NULL, '{}')`)
        await query("INSERT INTO teams (id, name, description) VALUES ('t1', 'Orbit Team', NULL), ('t2', 'Ops', 'Orbit control')")
        await query("INSERT INTO projects (id, name, summary) VALUES ('p1', 'Lander', 'Leaves orbit'), ('p2', '100% done', NULL)")
    })

    it('searches everything by default, without signing in', async () => {
        const res = await api('GET', '/api/search?q=orbit')
        assert.equal(res.status, 200)
        assert.deepEqual(res.body.users.map(u => u.name), ['Orbit Olga'])
        // Skills match by name, category name or tag
        assert.deepEqual(res.body.skills.map(s => s.id).sort(), ['s1', 's2'])
        assert.deepEqual(res.body.projects.map(p => p.id), ['p1'])
        assert.deepEqual(res.body.teams.map(t => t.id).sort(), ['t1', 't2'])
        assert.deepEqual(res.body.categories.map(c => c.id), ['c1'])
    })

    it('matches users on name only, never email, and returns no emails', async () => {
        const res = await api('GET', '/api/search?q=example.com&type=users')
        assert.deepEqual(res.body, [])
        const byName = await api('GET', '/api/search?q=olga&type=users')
        assert.equal(byName.body.length, 1)
        assert.equal(byName.body[0].email, undefined)
    })

    it('searches one type, and returns [] for an unknown type', async () => {
        assert.deepEqual((await api('GET', '/api/search?q=rust&type=skills')).body.map(s => s.id), ['s3'])
        assert.deepEqual((await api('GET', '/api/search?q=rust&type=widgets')).body, [])
    })

    it('treats LIKE wildcards literally', async () => {
        assert.deepEqual((await api('GET', '/api/search?q=%25&type=projects')).body.map(p => p.id), ['p2'])
    })

    it('matches everything when q is empty', async () => {
        const res = await api('GET', '/api/search?type=teams')
        assert.equal(res.body.length, 2)
    })
})
