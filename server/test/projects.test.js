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
    it('creates a project owned by its creator, with its required skills in project_skills', async () => {
        await query("INSERT INTO teams (id, name) VALUES ('t1', 'Team')")
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python'), ('s2', 'Rust')")
        const user = await makeUser()
        const required = [{ skill_id: 's1', min_level: 'advanced' }, { skill_id: 's2', min_level: 'beginner' }]
        const project = await createProject(user, { summary: 'Sum', status: 'planning', owner_team_id: 't1', required_skills: required })
        assert.equal(project.owner_id, user.id)
        assert.equal(project.owner_team_id, 't1')
        assert.deepEqual(project.required_skills, required)
        const rows = await query('SELECT skill_id, level FROM project_skills WHERE project_id = $1 ORDER BY skill_id', [project.id])
        assert.deepEqual(rows, [{ skill_id: 's1', level: 'advanced' }, { skill_id: 's2', level: 'beginner' }])
    })

    it('creates a project without required skills', async () => {
        const project = await createProject(await makeUser())
        assert.deepEqual(project.required_skills, [])
    })

    it('rejects bad required skills and then creates nothing', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python')")
        const user = await makeUser()
        for (const required_skills of [
            'lots',
            [{ skill_id: 'nope', min_level: 'advanced' }],
            [{ skill_id: 's1', min_level: 'guru' }],
            [{ skill_id: 's1', min_level: 'expert' }, { skill_id: 's1', min_level: 'beginner' }],
            [{ min_level: 'expert' }],
        ]) {
            const res = await api('POST', '/api/projects', { token: user.token, body: { name: 'X', required_skills } })
            assert.equal(res.status, 400, JSON.stringify(required_skills))
        }
        assert.equal((await query('SELECT * FROM projects')).length, 0)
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

describe('PUT /api/projects/:id', () => {
    it('returns the project with its required skills, and ignores required_skills in the body', async () => {
        await query("INSERT INTO skills (id, name) VALUES ('s1', 'Python'), ('s2', 'Rust')")
        const owner = await makeUser()
        const project = await createProject(owner, { required_skills: [{ skill_id: 's1', min_level: 'expert' }] })
        const res = await api('PUT', `/api/projects/${project.id}`, {
            token: owner.token, body: { name: 'Renamed', required_skills: [{ skill_id: 's2', min_level: 'beginner' }] },
        })
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Renamed')
        assert.deepEqual(res.body.required_skills, [{ skill_id: 's1', min_level: 'expert' }])
    })
})

describe('PUT /api/projects/:id team', () => {
    it('sets, changes and clears the one team working on a project', async () => {
        await query("INSERT INTO teams (id, name) VALUES ('t1', 'Alpha'), ('t2', 'Beta')")
        const owner = await makeUser()
        const project = await createProject(owner)
        for (const owner_team_id of ['t1', 't2', null]) {
            const res = await api('PUT', `/api/projects/${project.id}`, { token: owner.token, body: { owner_team_id } })
            assert.equal(res.status, 200)
            assert.equal(res.body.owner_team_id, owner_team_id)
        }
        const bad = await api('PUT', `/api/projects/${project.id}`, { token: owner.token, body: { owner_team_id: 'nope' } })
        assert.equal(bad.status, 400)
    })
})

describe('project required skills endpoints', () => {
    // A project owned by `owner` requiring Python (advanced), plus Rust and Go to add
    async function setup() {
        await query("INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust'), ('go', 'Go')")
        const owner = await makeUser()
        const project = await createProject(owner, { required_skills: [{ skill_id: 'py', min_level: 'advanced' }] })
        return { owner, project, other: await makeUser(), admin: await makeAdmin() }
    }
    const skillsOf = async project => (await api('GET', `/api/projects/${project.id}`)).body.required_skills

    it('GET /api/projects/:id/skills lists them with names, without signing in', async () => {
        const { project } = await setup()
        const res = await api('GET', `/api/projects/${project.id}/skills`)
        assert.equal(res.status, 200)
        assert.deepEqual(res.body, [{ skill_id: 'py', name: 'Python', min_level: 'advanced' }])
        assert.equal((await api('GET', '/api/projects/nope/skills')).status, 404)
    })

    it('PUT /api/projects/:id/skills replaces the whole list', async () => {
        const { owner, project } = await setup()
        const required_skills = [{ skill_id: 'rs', min_level: 'beginner' }, { skill_id: 'go', min_level: 'expert' }]
        const res = await api('PUT', `/api/projects/${project.id}/skills`, { token: owner.token, body: { required_skills } })
        assert.equal(res.status, 200)
        assert.deepEqual(res.body.required_skills, [{ skill_id: 'go', min_level: 'expert' }, { skill_id: 'rs', min_level: 'beginner' }])
        assert.notEqual(res.body.updated_at, project.updated_at)
        const cleared = await api('PUT', `/api/projects/${project.id}/skills`, { token: owner.token, body: { required_skills: [] } })
        assert.deepEqual(cleared.body.required_skills, [])
    })

    it('PUT /api/projects/:id/skills checks the list, keeping the old one if it is bad', async () => {
        const { owner, project } = await setup()
        for (const required_skills of [undefined, 'py', [{ skill_id: 'nope', min_level: 'expert' }], [{ skill_id: 'rs', min_level: 'guru' }]]) {
            const res = await api('PUT', `/api/projects/${project.id}/skills`, { token: owner.token, body: { required_skills } })
            assert.equal(res.status, 400, JSON.stringify(required_skills))
        }
        assert.deepEqual(await skillsOf(project), [{ skill_id: 'py', min_level: 'advanced' }])
    })

    it('POST /api/projects/:id/skills adds one skill, and rejects one already required', async () => {
        const { owner, project } = await setup()
        const res = await api('POST', `/api/projects/${project.id}/skills`, { token: owner.token, body: { skill_id: 'rs', min_level: 'intermediate' } })
        assert.equal(res.status, 201)
        assert.deepEqual(res.body, { skill_id: 'rs', min_level: 'intermediate' })
        assert.equal((await api('POST', `/api/projects/${project.id}/skills`, { token: owner.token, body: { skill_id: 'py', min_level: 'expert' } })).status, 409)
        assert.equal((await api('POST', `/api/projects/${project.id}/skills`, { token: owner.token, body: { skill_id: 'nope', min_level: 'expert' } })).status, 400)
        assert.equal((await api('POST', `/api/projects/${project.id}/skills`, { token: owner.token, body: { skill_id: 'go' } })).status, 400)
        assert.deepEqual(await skillsOf(project), [{ skill_id: 'py', min_level: 'advanced' }, { skill_id: 'rs', min_level: 'intermediate' }])
    })

    it('PUT /api/projects/:id/skills/:skillId changes one level', async () => {
        const { owner, project } = await setup()
        const res = await api('PUT', `/api/projects/${project.id}/skills/py`, { token: owner.token, body: { min_level: 'expert' } })
        assert.equal(res.status, 200)
        assert.deepEqual(await skillsOf(project), [{ skill_id: 'py', min_level: 'expert' }])
        assert.equal((await api('PUT', `/api/projects/${project.id}/skills/py`, { token: owner.token, body: { min_level: 'guru' } })).status, 400)
        assert.equal((await api('PUT', `/api/projects/${project.id}/skills/rs`, { token: owner.token, body: { min_level: 'expert' } })).status, 404)
    })

    it('DELETE /api/projects/:id/skills/:skillId removes one skill', async () => {
        const { owner, project } = await setup()
        assert.equal((await api('DELETE', `/api/projects/${project.id}/skills/py`, { token: owner.token })).status, 200)
        assert.deepEqual(await skillsOf(project), [])
        assert.equal((await api('DELETE', `/api/projects/${project.id}/skills/py`, { token: owner.token })).status, 404)
    })

    it('lets only the owner or an admin change them', async () => {
        const { project, other, admin } = await setup()
        const calls = [
            ['PUT', `/api/projects/${project.id}/skills`, { required_skills: [] }],
            ['POST', `/api/projects/${project.id}/skills`, { skill_id: 'rs', min_level: 'beginner' }],
            ['PUT', `/api/projects/${project.id}/skills/py`, { min_level: 'expert' }],
            ['DELETE', `/api/projects/${project.id}/skills/py`, undefined],
        ]
        for (const [method, path, body] of calls) {
            assert.equal((await api(method, path, { body })).status, 401, `${method} ${path} signed out`)
            assert.equal((await api(method, path, { token: other.token, body })).status, 403, `${method} ${path} other user`)
            assert.equal((await api(method, '/api/projects/nope/skills' + path.split('/skills')[1], { token: admin.token, body })).status, 404)
        }
        assert.equal((await api('PUT', `/api/projects/${project.id}/skills/py`, { token: admin.token, body: { min_level: 'beginner' } })).status, 200)
    })

    it('are removed with the project, and when a skill is deleted', async () => {
        const { owner, project, admin } = await setup()
        await api('POST', `/api/projects/${project.id}/skills`, { token: owner.token, body: { skill_id: 'rs', min_level: 'beginner' } })
        await api('DELETE', '/api/skills/rs', { token: admin.token })
        assert.deepEqual(await skillsOf(project), [{ skill_id: 'py', min_level: 'advanced' }])
        await api('DELETE', `/api/projects/${project.id}`, { token: owner.token })
        assert.equal((await query('SELECT * FROM project_skills')).length, 0)
    })
})

describe('PUT /api/projects/:id/owner', () => {
    const transfer = (project, token, body) => api('PUT', `/api/projects/${project.id}/owner`, { token, body })

    it('lets the owner hand the project to another user, who can then edit it', async () => {
        const owner = await makeUser()
        const next = await makeUser()
        const project = await createProject(owner)
        const res = await transfer(project, owner.token, { user_id: next.id })
        assert.equal(res.status, 200)
        assert.equal(res.body.owner_id, next.id)
        assert.equal((await api('PUT', `/api/projects/${project.id}`, { token: owner.token, body: { summary: 'S' } })).status, 403)
        assert.equal((await api('PUT', `/api/projects/${project.id}`, { token: next.token, body: { summary: 'S' } })).status, 200)
    })

    it('lets an admin transfer any project, and forbids other users', async () => {
        const project = await createProject(await makeUser())
        const other = await makeUser()
        const admin = await makeAdmin()
        assert.equal((await transfer(project, other.token, { user_id: other.id })).status, 403)
        assert.equal((await transfer(project, admin.token, { user_id: other.id })).body.owner_id, other.id)
    })

    it('requires sign-in, a user_id and a user that exists, and returns 404 for an unknown project', async () => {
        const owner = await makeUser()
        const project = await createProject(owner)
        assert.equal((await transfer(project, undefined, { user_id: owner.id })).status, 401)
        assert.equal((await transfer(project, owner.token, {})).status, 400)
        assert.equal((await transfer(project, owner.token, { user_id: 'ghost' })).status, 400)
        assert.equal((await transfer({ id: 'nope' }, owner.token, { user_id: owner.id })).status, 404)
    })

    it('cannot be bypassed by sending owner_id to create or update', async () => {
        const owner = await makeUser()
        const other = await makeUser()
        const project = await createProject(owner, { owner_id: other.id })
        assert.equal(project.owner_id, owner.id)
        const res = await api('PUT', `/api/projects/${project.id}`, { token: owner.token, body: { owner_id: other.id } })
        assert.equal(res.body.owner_id, owner.id)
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
