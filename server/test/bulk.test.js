const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

const bulk = (admin, type, items) => api('POST', `/api/admin/bulk/${type}`, { token: admin.token, body: { [type]: items } })
const count = async table => (await query(`SELECT COUNT(*)::int AS n FROM ${table}`))[0].n

describe('bulk endpoints: access and input shape', () => {
    for (const type of ['categories', 'skills', 'teams', 'projects']) {
        it(`POST /api/admin/bulk/${type} is admin-only and needs a non-empty array`, async () => {
            const user = await makeUser()
            const admin = await makeAdmin()
            assert.equal((await api('POST', `/api/admin/bulk/${type}`, { body: { [type]: [] } })).status, 401)
            assert.equal((await bulk(user, type, [{ name: 'X' }])).status, 403)
            assert.equal((await bulk(admin, type, [])).status, 400)
            assert.equal((await bulk(admin, type, 'X')).status, 400)
            assert.equal((await bulk(admin, type, [42])).status, 400)
        })
    }

    it('rejects more than 500 items', async () => {
        const admin = await makeAdmin()
        const items = Array.from({ length: 501 }, (_, i) => `Category ${i}`)
        assert.equal((await bulk(admin, 'categories', items)).status, 400)
    })
})

describe('POST /api/admin/bulk/categories', () => {
    it('creates categories from strings or { name }', async () => {
        const admin = await makeAdmin()
        const res = await bulk(admin, 'categories', ['Programming', { name: ' Design ' }])
        assert.equal(res.status, 201)
        assert.deepEqual(res.body.created.map(c => c.name), ['Programming', 'Design'])
    })

    it('creates nothing if any name exists or repeats, and lists the errors by index', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        const res = await bulk(admin, 'categories', ['New', 'programming', 'Twice', 'TWICE', ''])
        assert.equal(res.status, 400)
        assert.deepEqual(res.body.errors.map(e => e.index), [1, 3, 4])
        assert.equal(await count('categories'), 1)
    })
})

describe('POST /api/admin/bulk/skills', () => {
    it('creates skills, finding categories by name', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Programming')")
        const res = await bulk(admin, 'skills', [
            { name: 'Python', category: 'programming', tags: ['backend'] },
            { name: 'Figma' },
        ])
        assert.equal(res.status, 201)
        assert.equal(res.body.created[0].category_id, 'c1')
        assert.deepEqual(res.body.created[0].tags, ['backend'])
        assert.equal(res.body.created[1].category_id, null)
    })

    it('creates nothing if any item fails', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Rust')")
        const res = await bulk(admin, 'skills', [
            { name: 'Go' },
            { name: 'Python', category: 'Nowhere' },
            { name: 'rust' },
            { name: 'C', tags: 'not-an-array' },
        ])
        assert.equal(res.status, 400)
        assert.deepEqual(res.body.errors.map(e => e.index), [1, 2, 3])
        assert.match(res.body.errors[0].error, /Category "Nowhere" not found/)
        assert.equal(await count('skills'), 1)
    })

    it('reports a category name that matches more than one category', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO categories (id, name) VALUES ('c1', 'Data'), ('c2', 'data')")
        const res = await bulk(admin, 'skills', [{ name: 'SQL', category: 'Data' }])
        assert.equal(res.status, 400)
        assert.match(res.body.errors[0].error, /more than one/)
    })
})

describe('POST /api/admin/bulk/teams', () => {
    it('creates teams with a lead and members found by email', async () => {
        const admin = await makeAdmin()
        const lead = await makeUser({ email: 'lead@example.com' })
        const a = await makeUser({ email: 'a@example.com' })
        const res = await bulk(admin, 'teams', [
            { name: 'Ground Segment', description: 'Ops', lead: 'LEAD@example.com', members: ['a@example.com', 'lead@example.com', 'A@example.com'] },
            { name: 'Flight' },
        ])
        assert.equal(res.status, 201)
        const [ground, flight] = res.body.created
        assert.equal(ground.owner_id, lead.id)
        assert.equal(ground.member_count, 2)
        assert.equal(flight.owner_id, admin.id)
        const members = await query('SELECT user_id FROM user_teams WHERE team_id = $1', [ground.id])
        assert.deepEqual(members.map(m => m.user_id).sort(), [a.id, lead.id].sort())
    })

    it('creates nothing if any item fails', async () => {
        const admin = await makeAdmin()
        await query("INSERT INTO teams (id, name) VALUES ('t1', 'Existing Team')")
        const res = await bulk(admin, 'teams', [
            { name: 'Fine' },
            { name: 'existing-team' },
            { name: 'Bad/Name' },
            { name: 'Lonely', lead: 'ghost@example.com' },
            { name: 'Crowd', members: ['ghost@example.com'] },
            { name: 'Fine ' },
        ])
        assert.equal(res.status, 400)
        assert.deepEqual(res.body.errors.map(e => e.index), [1, 2, 3, 4, 5])
        assert.equal(await count('teams'), 1)
        assert.equal(await count('user_teams'), 0)
    })
})

describe('POST /api/admin/bulk/projects', () => {
    async function seed() {
        await query("INSERT INTO teams (id, name) VALUES ('t1', 'Ground Segment')")
        await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust')")
    }

    it('creates projects with team, owner and required skills found by name', async () => {
        const admin = await makeAdmin()
        const owner = await makeUser({ email: 'owner@example.com' })
        await seed()
        const res = await bulk(admin, 'projects', [{
            name: 'Mission X', summary: 'S', status: 'planning', team: 'ground segment', owner: 'owner@example.com',
            required_skills: [{ skill: 'python', min_level: 'advanced' }, { skill: 'Rust', min_level: 'beginner' }],
        }, { name: 'Bare' }])
        assert.equal(res.status, 201)
        const [mission, bare] = res.body.created
        assert.equal(mission.owner_team_id, 't1')
        assert.equal(mission.owner_id, owner.id)
        assert.deepEqual(mission.required_skills, [
            { skill_id: 'py', min_level: 'advanced' },
            { skill_id: 'rs', min_level: 'beginner' },
        ])
        assert.equal(bare.owner_id, admin.id)
        assert.equal(bare.owner_team_id, null)
        assert.deepEqual(bare.required_skills, [])
    })

    it('creates nothing if any item fails', async () => {
        const admin = await makeAdmin()
        await seed()
        const res = await bulk(admin, 'projects', [
            { name: 'Fine' },
            { name: 'A', team: 'No Such Team' },
            { name: 'B', owner: 'ghost@example.com' },
            { name: 'C', required_skills: [{ skill: 'Python', min_level: 'guru' }] },
            { name: 'D', required_skills: [{ skill: 'Cobol', min_level: 'expert' }] },
            { name: 'E', required_skills: [{ skill: 'Python', min_level: 'expert' }, { skill: 'PYTHON', min_level: 'beginner' }] },
            { name: 'F', required_skills: 'Python' },
            { name: 'G', summary: 42 },
            { summary: 'No name' },
        ])
        assert.equal(res.status, 400)
        assert.deepEqual(res.body.errors.map(e => e.index), [1, 2, 3, 4, 5, 6, 7, 8])
        assert.equal(await count('projects'), 0)
    })
})

describe('POST /api/admin/bulk/user-skills', () => {
    const send = (token, items) => api('POST', '/api/admin/bulk/user-skills', { token, body: { user_skills: items } })

    it('gives users skills, found by email and skill name', async () => {
        const admin = await makeAdmin()
        const ann = await makeUser({ email: 'ann@example.com' })
        await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust')")
        const res = await send(admin.token, [
            { email: 'ANN@example.com', skill: 'python', level: 'expert' },
            { email: 'ann@example.com', skill: 'Rust', level: 'beginner' },
        ])
        assert.equal(res.status, 201)
        const rows = await query('SELECT skill_id, level FROM user_skills WHERE user_id = $1 ORDER BY skill_id', [ann.id])
        assert.deepEqual(rows, [{ skill_id: 'py', level: 'expert' }, { skill_id: 'rs', level: 'beginner' }])
    })

    it('creates nothing if any item fails', async () => {
        const admin = await makeAdmin()
        const ann = await makeUser({ email: 'ann@example.com' })
        await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust'), ('go', 'Go')")
        await query("INSERT INTO user_skills (id, user_id, skill_id, level) VALUES ('x', $1, 'go', 'expert')", [ann.id])
        const res = await send(admin.token, [
            { email: 'ann@example.com', skill: 'Python', level: 'expert' },
            { email: 'ghost@example.com', skill: 'Python', level: 'expert' },
            { email: 'ann@example.com', skill: 'Cobol', level: 'expert' },
            { email: 'ann@example.com', skill: 'Rust', level: 'guru' },
            { email: 'ann@example.com', skill: 'Go', level: 'beginner' },
            { email: 'ann@example.com', skill: 'PYTHON', level: 'beginner' },
        ])
        assert.equal(res.status, 400)
        assert.deepEqual(res.body.errors.map(e => e.index), [1, 2, 3, 4, 5])
        assert.equal(await count('user_skills'), 1)
    })

    it('is admin-only and needs a non-empty array', async () => {
        const user = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await send(undefined, [])).status, 401)
        assert.equal((await send(user.token, [{ email: 'a@b', skill: 'X', level: 'expert' }])).status, 403)
        assert.equal((await send(admin.token, [])).status, 400)
        assert.equal((await send(admin.token, ['x'])).status, 400)
    })
})

describe('bulk endpoints together', () => {
    it('seed a whole data set using only names and emails', async () => {
        const admin = await makeAdmin()
        await makeUser({ name: 'Ann', email: 'ann@example.com' })
        await makeUser({ name: 'Bob', email: 'bob@example.com' })
        assert.equal((await bulk(admin, 'categories', ['Programming'])).status, 201)
        assert.equal((await bulk(admin, 'skills', [{ name: 'Python', category: 'Programming' }])).status, 201)
        assert.equal((await bulk(admin, 'teams', [{ name: 'Core', lead: 'ann@example.com', members: ['ann@example.com', 'bob@example.com'] }])).status, 201)
        const projects = await bulk(admin, 'projects', [{ name: 'Mission', team: 'Core', required_skills: [{ skill: 'Python', min_level: 'beginner' }] }])
        assert.equal(projects.status, 201)

        // The seeded data works with the rest of the API
        const project = projects.body.created[0]
        const [ann] = await query("SELECT id FROM users WHERE email = 'ann@example.com'")
        await query("INSERT INTO user_skills (id, user_id, skill_id, level) SELECT 'x', $1, id, 'expert' FROM skills", [ann.id])
        const match = await api('POST', `/api/projects/${project.id}/match`)
        assert.deepEqual(match.body.map(m => m.user.name), ['Ann'])
    })
})
