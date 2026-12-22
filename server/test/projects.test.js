const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

async function createProject(owner, body = {}) {
    const res = await api('POST', '/api/projects', { token: owner.token, body: { name: 'Mission X', ...body } })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    return res.body
}

describe('GET /api/projects and GET /api/projects/:id', () => {
    it('list and get projects without signing in', async () => {
        const project = await createProject(await makeUser())
        const list = await api('GET', '/api/projects')
        assert.equal(list.status, 200)
        assert.deepEqual(list.body.map(p => p.id), [project.id])
        assert.equal((await api('GET', `/api/projects/${project.id}`)).body.name, 'Mission X')
        assert.equal((await api('GET', '/api/projects/nope')).status, 404)
    })
})

describe('POST /api/projects', () => {
    it('creates a project owned by its creator, with required skills', async () => {
        await query("INSERT INTO teams (id, name) VALUES ('t1', 'Team')")
        const user = await makeUser()
        const required = [{ skill_id: 's1', min_level: 'advanced' }]
        const project = await createProject(user, { summary: 'Sum', status: 'planning', owner_team_id: 't1', required_skills: required })
        assert.equal(project.owner_id, user.id)
        assert.equal(project.owner_team_id, 't1')
        assert.deepEqual(project.required_skills, required)
    })

    it('stores non-array required_skills as none', async () => {
        const project = await createProject(await makeUser(), { required_skills: 'lots' })
        assert.deepEqual(project.required_skills, [])
    })

    it('requires a name and sign-in, and rejects an unknown team', async () => {
        const user = await makeUser()
        assert.equal((await api('POST', '/api/projects', { token: user.token, body: {} })).status, 400)
        assert.equal((await api('POST', '/api/projects', { body: { name: 'X' } })).status, 401)
        assert.equal((await api('POST', '/api/projects', { token: user.token, body: { name: 'X', owner_team_id: 'nope' } })).status, 400)
    })
})

describe('PUT /api/projects/:id', () => {
    it('lets the owner and admins edit, and forbids others', async () => {
        const owner = await makeUser()
        const other = await makeUser()
        const admin = await makeAdmin()
        const project = await createProject(owner)
        const byOwner = await api('PUT', `/api/projects/${project.id}`, { token: owner.token, body: { status: 'active' } })
        assert.equal(byOwner.status, 200)
        assert.equal(byOwner.body.status, 'active')
        assert.equal((await api('PUT', `/api/projects/${project.id}`, { token: admin.token, body: { summary: 'S' } })).status, 200)
        assert.equal((await api('PUT', `/api/projects/${project.id}`, { token: other.token, body: { summary: 'S' } })).status, 403)
        assert.equal((await api('PUT', '/api/projects/nope', { token: admin.token, body: { summary: 'S' } })).status, 404)
    })
})

describe('DELETE /api/projects/:id', () => {
    it('lets the owner delete, and forbids others', async () => {
        const owner = await makeUser()
        const other = await makeUser()
        const project = await createProject(owner)
        assert.equal((await api('DELETE', `/api/projects/${project.id}`, { token: other.token })).status, 403)
        assert.equal((await api('DELETE', `/api/projects/${project.id}`, { token: owner.token })).status, 200)
        assert.equal((await api('GET', `/api/projects/${project.id}`)).status, 404)
    })
})

describe('POST /api/projects/:id/match', () => {
    it('scores users by how far they exceed each minimum level', async () => {
        const owner = await makeUser()
        const expert = await makeUser({ name: 'Expert' })
        const exact = await makeUser({ name: 'Exact' })
        const twoSkills = await makeUser({ name: 'Two skills' })
        const tooLow = await makeUser({ name: 'Too low' })
        await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust'), ('go', 'Go')")
        await query(`INSERT INTO user_skills (id, user_id, skill_id, level) VALUES
            ('a', $1, 'py', 'expert'),
            ('b', $2, 'py', 'advanced'),
            ('c', $3, 'py', 'advanced'), ('d', $3, 'rs', 'beginner'),
            ('e', $4, 'py', 'beginner'),
            ('f', $1, 'go', 'expert')`, [expert.id, exact.id, twoSkills.id, tooLow.id])
        const project = await createProject(owner, {
            required_skills: [{ skill_id: 'py', min_level: 'advanced' }, { skill_id: 'rs', min_level: 'beginner' }],
        })

        const res = await api('POST', `/api/projects/${project.id}/match`)
        assert.equal(res.status, 200)
        // Expert: 4-3+1 = 2. Two skills: (3-3+1) + (1-1+1) = 2, ranked by matched count. Exact: 1.
        // Too low: max(0, 1-3+1) = 0, so left out. The owner has no skills, so left out.
        assert.deepEqual(
            res.body.map(m => [m.user.name, m.score, m.matched]),
            [['Two skills', 2, 2], ['Expert', 2, 1], ['Exact', 1, 1]],
        )
        assert.equal(res.body[0].user.email, undefined)
        assert.deepEqual(res.body[1].matched_skills, [
            { skill_id: 'py', skill_name: 'Python', min_level: 'advanced', user_level: 'expert' },
        ])
    })

    it('returns no matches for a project without required skills, and 404 for an unknown project', async () => {
        const project = await createProject(await makeUser())
        assert.deepEqual((await api('POST', `/api/projects/${project.id}/match`)).body, [])
        assert.equal((await api('POST', '/api/projects/nope/match')).status, 404)
    })
})
