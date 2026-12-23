const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

describe('GET /api/categories', () => {
    it('lists categories without signing in', async () => {
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        const res = await api('GET', '/api/categories')
        assert.equal(res.status, 200)
        assert.deepEqual(res.body.map(c => c.name), ['Programming'])
    })
})

describe('POST /api/categories', () => {
    it('lets an admin create a category', async () => {
        const admin = await makeAdmin()
        const res = await api('POST', '/api/categories', { token: admin.token, body: { name: ' Design ' } })
        assert.equal(res.status, 201)
        assert.equal(res.body.name, 'Design')
    })

    it('requires a name', async () => {
        const admin = await makeAdmin()
        assert.equal((await api('POST', '/api/categories', { token: admin.token, body: {} })).status, 400)
    })

    it('lets any signed-in user create a category', async () => {
        const user = await makeUser()
        const res = await api('POST', '/api/categories', { token: user.token, body: { name: 'Data science' } })
        assert.equal(res.status, 201)
        assert.equal(res.body.name, 'Data science')
    })

    it('requires sign-in', async () => {
        assert.equal((await api('POST', '/api/categories', { body: { name: 'X' } })).status, 401)
    })

    it('rejects a name that differs only in case or spacing', async () => {
        const user = await makeUser()
        await api('POST', '/api/categories', { token: user.token, body: { name: 'Data Science' } })
        const res = await api('POST', '/api/categories', { token: user.token, body: { name: ' data   SCIENCE ' } })
        assert.equal(res.status, 409)
        assert.equal((await query('SELECT * FROM categories')).length, 1)
    })
})

describe('DELETE /api/categories/:id', () => {
    it('lets an admin delete a category, leaving its skills uncategorised', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        await query("INSERT INTO skills (id, name, category_id) VALUES ('s1', 'Python', 'c1')")
        assert.equal((await api('DELETE', '/api/categories/c1', { token: admin.token })).status, 200)
        const [skill] = await query("SELECT category_id FROM skills WHERE id = 's1'")
        assert.equal(skill.category_id, null)
    })

    it('forbids non-admins, and returns 404 for an unknown category', async () => {
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        const user = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await api('DELETE', '/api/categories/c1', { token: user.token })).status, 403)
        assert.equal((await api('DELETE', '/api/categories/nope', { token: admin.token })).status, 404)
    })
})

describe('GET /api/skills', () => {
    async function seed() {
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming'), ('c2', 'Design')")
        await query(`INSERT INTO skills (id, name, category_id, tags) VALUES
            ('s1', 'Python', 'c1', '{backend}'), ('s2', 'Figma', 'c2', '{ui}'), ('s3', 'snake_case', NULL, '{}')`)
    }

    it('lists all skills without signing in', async () => {
        await seed()
        const res = await api('GET', '/api/skills')
        assert.equal(res.status, 200)
        assert.equal(res.body.length, 3)
    })

    it('filters by category_id', async () => {
        await seed()
        const res = await api('GET', '/api/skills?category_id=c2')
        assert.deepEqual(res.body.map(s => s.id), ['s2'])
    })

    it('searches names and tags with q, case-insensitively', async () => {
        await seed()
        assert.deepEqual((await api('GET', '/api/skills?q=PYT')).body.map(s => s.id), ['s1'])
        assert.deepEqual((await api('GET', '/api/skills?q=backend')).body.map(s => s.id), ['s1'])
    })

    it('treats LIKE wildcards in q literally', async () => {
        await seed()
        assert.deepEqual((await api('GET', '/api/skills?q=_')).body.map(s => s.id), ['s3'])
        assert.deepEqual((await api('GET', '/api/skills?q=%25')).body, [])
    })
})

describe('GET /api/skills/:id', () => {
    it('returns a skill, or 404', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python')")
        assert.equal((await api('GET', '/api/skills/s1')).body.name, 'Python')
        assert.equal((await api('GET', '/api/skills/nope')).status, 404)
    })
})

describe('POST /api/skills', () => {
    it('lets any signed-in user create a skill', async () => {
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        const user = await makeUser()
        const res = await api('POST', '/api/skills', { token: user.token, body: { name: 'Python', category_id: 'c1', tags: ['backend'] } })
        assert.equal(res.status, 201)
        assert.equal(res.body.category_id, 'c1')
        assert.deepEqual(res.body.tags, ['backend'])
    })

    it('stores an empty category_id as none, and non-array tags as none', async () => {
        const user = await makeUser()
        const res = await api('POST', '/api/skills', { token: user.token, body: { name: 'Go', category_id: '', tags: 'x' } })
        assert.equal(res.body.category_id, null)
        assert.deepEqual(res.body.tags, [])
    })

    it('rejects a name that differs only in case or spacing', async () => {
        const user = await makeUser()
        await api('POST', '/api/skills', { token: user.token, body: { name: 'Machine Learning' } })
        const res = await api('POST', '/api/skills', { token: user.token, body: { name: ' machine   LEARNING ' } })
        assert.equal(res.status, 409)
    })

    it('rejects an unknown category, and requires sign-in', async () => {
        const user = await makeUser()
        assert.equal((await api('POST', '/api/skills', { token: user.token, body: { name: 'X', category_id: 'nope' } })).status, 400)
        assert.equal((await api('POST', '/api/skills', { body: { name: 'X' } })).status, 401)
    })
})

describe('PUT /api/skills/:id', () => {
    it('lets an admin update a skill', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python')")
        const admin = await makeAdmin()
        const res = await api('PUT', '/api/skills/s1', { token: admin.token, body: { name: 'Python 3', tags: ['lang'] } })
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Python 3')
        assert.deepEqual(res.body.tags, ['lang'])
    })

    it('rejects renaming to an existing skill’s name', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python'), ('s2', 'Rust')")
        const admin = await makeAdmin()
        assert.equal((await api('PUT', '/api/skills/s2', { token: admin.token, body: { name: 'python' } })).status, 409)
    })

    it('forbids non-admins, even the user who created it', async () => {
        const user = await makeUser()
        const created = await api('POST', '/api/skills', { token: user.token, body: { name: 'Python' } })
        assert.equal((await api('PUT', `/api/skills/${created.body.id}`, { token: user.token, body: { name: 'X' } })).status, 403)
    })
})

describe('DELETE /api/skills/:id', () => {
    it('lets an admin delete a skill', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python')")
        const admin = await makeAdmin()
        assert.equal((await api('DELETE', '/api/skills/s1', { token: admin.token })).status, 200)
        assert.equal((await api('DELETE', '/api/skills/s1', { token: admin.token })).status, 404)
    })

    it('forbids non-admins', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python')")
        const user = await makeUser()
        assert.equal((await api('DELETE', '/api/skills/s1', { token: user.token })).status, 403)
    })
})
