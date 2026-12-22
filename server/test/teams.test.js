const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, makeUser, makeAdmin, query } = require('./helpers')

// Creates a team through the API as `owner` and returns it
async function createTeam(owner, name = 'Ground Segment', description = 'Ops software') {
    const res = await api('POST', '/api/teams', { token: owner.token, body: { name, description } })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    return res.body
}
const addMember = (teamId, userId) =>
    query('INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2)', [userId, teamId])

describe('GET /api/teams', () => {
    it('lists teams with member_count, without signing in', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        await addMember(team.id, lead.id)
        const res = await api('GET', '/api/teams')
        assert.equal(res.status, 200)
        assert.equal(res.body.length, 1)
        assert.equal(res.body[0].member_count, 1)
    })
})

describe('GET /api/teams/:id', () => {
    it('returns a team', async () => {
        const team = await createTeam(await makeUser())
        const res = await api('GET', `/api/teams/${team.id}`)
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Ground Segment')
    })

    it('returns 404 for an unknown team', async () => {
        assert.equal((await api('GET', '/api/teams/nope')).status, 404)
    })
})

describe('POST /api/teams', () => {
    it('requires sign-in', async () => {
        assert.equal((await api('POST', '/api/teams', { body: { name: 'X' } })).status, 401)
    })

    it('makes the creator the owner (lead), without making them a member', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        assert.equal(team.owner_id, lead.id)
        assert.equal((await query('SELECT * FROM user_teams')).length, 0)
    })

    it('trims the name and collapses whitespace', async () => {
        const team = await createTeam(await makeUser(), '  Flight   Software ')
        assert.equal(team.name, 'Flight Software')
    })

    it('ignores fields that are not editable', async () => {
        const user = await makeUser()
        const res = await api('POST', '/api/teams', { token: user.token, body: { name: 'T', owner_id: 'someone', id: 'fixed' } })
        assert.equal(res.status, 201)
        assert.equal(res.body.owner_id, user.id)
        assert.notEqual(res.body.id, 'fixed')
    })

    for (const [name, why] of [
        ['', 'empty'],
        ['   ', 'blank'],
        ['A/B', 'a slash'],
        ['50%', 'a percent sign'],
        ['---', 'no letter or number'],
        ['x'.repeat(81), 'over 80 characters'],
        ['Create', 'the reserved name'],
    ]) {
        it(`rejects a name that is ${why}`, async () => {
            const user = await makeUser()
            const res = await api('POST', '/api/teams', { token: user.token, body: { name } })
            assert.equal(res.status, 400)
        })
    }

    it('rejects a name with the same slug as an existing team', async () => {
        const user = await makeUser()
        await createTeam(user, 'My Team')
        for (const name of ['my team', 'MY-TEAM', 'My  Team']) {
            const res = await api('POST', '/api/teams', { token: user.token, body: { name } })
            assert.equal(res.status, 409, name)
        }
    })
})

describe('PUT /api/teams/:id', () => {
    it('lets the owner rename the team', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        const res = await api('PUT', `/api/teams/${team.id}`, { token: lead.token, body: { name: 'Renamed', description: 'New' } })
        assert.equal(res.status, 200)
        assert.equal(res.body.name, 'Renamed')
        assert.equal(res.body.description, 'New')
    })

    it('lets an admin edit any team', async () => {
        const team = await createTeam(await makeUser())
        const admin = await makeAdmin()
        const res = await api('PUT', `/api/teams/${team.id}`, { token: admin.token, body: { description: 'By admin' } })
        assert.equal(res.status, 200)
    })

    it('forbids other users', async () => {
        const team = await createTeam(await makeUser())
        const other = await makeUser()
        const res = await api('PUT', `/api/teams/${team.id}`, { token: other.token, body: { name: 'Mine now' } })
        assert.equal(res.status, 403)
    })

    it('allows keeping the same name with different case, but not another team’s name', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead, 'Alpha')
        await createTeam(lead, 'Beta')
        assert.equal((await api('PUT', `/api/teams/${team.id}`, { token: lead.token, body: { name: 'ALPHA' } })).status, 200)
        assert.equal((await api('PUT', `/api/teams/${team.id}`, { token: lead.token, body: { name: 'beta' } })).status, 409)
    })

    it('returns 404 for an unknown team', async () => {
        const user = await makeUser()
        assert.equal((await api('PUT', '/api/teams/nope', { token: user.token, body: { name: 'X' } })).status, 404)
    })
})

describe('DELETE /api/teams/:id', () => {
    it('lets the owner delete the team', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        assert.equal((await api('DELETE', `/api/teams/${team.id}`, { token: lead.token })).status, 200)
        assert.equal((await api('GET', `/api/teams/${team.id}`)).status, 404)
    })

    it('removes its memberships but keeps its projects, with no team', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        await query('INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2)', [lead.id, team.id])
        await query("INSERT INTO projects (id, name, owner_team_id) VALUES ('p1', 'Mission', $1)", [team.id])
        assert.equal((await api('DELETE', `/api/teams/${team.id}`, { token: lead.token })).status, 200)
        assert.equal((await query('SELECT * FROM user_teams')).length, 0)
        assert.deepEqual(await query('SELECT id, owner_team_id FROM projects'), [{ id: 'p1', owner_team_id: null }])
    })

    it('forbids other users', async () => {
        const team = await createTeam(await makeUser())
        const other = await makeUser()
        assert.equal((await api('DELETE', `/api/teams/${team.id}`, { token: other.token })).status, 403)
    })

    it('lets an admin delete any team', async () => {
        const team = await createTeam(await makeUser())
        const admin = await makeAdmin()
        assert.equal((await api('DELETE', `/api/teams/${team.id}`, { token: admin.token })).status, 200)
    })
})

describe('GET /api/teams/:id/members and GET /api/users/:id/teams', () => {
    it('list a team’s members and a user’s teams, without emails', async () => {
        const lead = await makeUser()
        const member = await makeUser({ name: 'Member' })
        const team = await createTeam(lead)
        await addMember(team.id, member.id)

        const members = await api('GET', `/api/teams/${team.id}/members`)
        assert.equal(members.status, 200)
        assert.deepEqual(members.body.map(u => u.id), [member.id])
        assert.equal(members.body[0].email, undefined)

        const teams = await api('GET', `/api/users/${member.id}/teams`)
        assert.equal(teams.status, 200)
        assert.deepEqual(teams.body.map(t => t.id), [team.id])
    })
})

describe('POST /api/teams/:id/members', () => {
    it('lets a user add themselves', async () => {
        const team = await createTeam(await makeUser())
        const user = await makeUser()
        const res = await api('POST', `/api/teams/${team.id}/members`, { token: user.token, body: { user_id: user.id } })
        assert.equal(res.status, 201)
        assert.deepEqual(res.body, { user_id: user.id, team_id: team.id })
    })

    it('lets the owner add anyone, and adding twice is harmless', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        const user = await makeUser()
        for (let i = 0; i < 2; i++) {
            const res = await api('POST', `/api/teams/${team.id}/members`, { token: lead.token, body: { user_id: user.id } })
            assert.equal(res.status, 201)
        }
        assert.equal((await query('SELECT * FROM user_teams')).length, 1)
    })

    it('forbids adding someone else to a team you do not own', async () => {
        const team = await createTeam(await makeUser())
        const user = await makeUser()
        const other = await makeUser()
        const res = await api('POST', `/api/teams/${team.id}/members`, { token: user.token, body: { user_id: other.id } })
        assert.equal(res.status, 403)
    })

    it('requires user_id, and a user that exists', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        assert.equal((await api('POST', `/api/teams/${team.id}/members`, { token: lead.token, body: {} })).status, 400)
        assert.equal((await api('POST', `/api/teams/${team.id}/members`, { token: lead.token, body: { user_id: 'ghost' } })).status, 400)
    })

    it('returns 404 for an unknown team', async () => {
        const user = await makeUser()
        assert.equal((await api('POST', '/api/teams/nope/members', { token: user.token, body: { user_id: user.id } })).status, 404)
    })
})

describe('DELETE /api/teams/:id/members/:userId', () => {
    it('lets a user leave, and the owner remove anyone', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        const a = await makeUser()
        const b = await makeUser()
        await addMember(team.id, a.id)
        await addMember(team.id, b.id)
        assert.equal((await api('DELETE', `/api/teams/${team.id}/members/${a.id}`, { token: a.token })).status, 200)
        assert.equal((await api('DELETE', `/api/teams/${team.id}/members/${b.id}`, { token: lead.token })).status, 200)
        assert.equal((await query('SELECT * FROM user_teams')).length, 0)
    })

    it('forbids removing someone else from a team you do not own', async () => {
        const team = await createTeam(await makeUser())
        const a = await makeUser()
        const b = await makeUser()
        await addMember(team.id, b.id)
        assert.equal((await api('DELETE', `/api/teams/${team.id}/members/${b.id}`, { token: a.token })).status, 403)
    })

    it('returns 404 when the user is not a member', async () => {
        const lead = await makeUser()
        const team = await createTeam(lead)
        assert.equal((await api('DELETE', `/api/teams/${team.id}/members/${lead.id}`, { token: lead.token })).status, 404)
    })
})

describe('GET /api/teams/:id/overview', () => {
    // A team with two members and skills, and a project needing a skill no member has
    async function setup() {
        const lead = await makeUser({ name: 'Lead' })
        const team = await createTeam(lead)
        const ann = await makeUser({ name: 'Ann' })
        const bob = await makeUser({ name: 'Bob' })
        await addMember(team.id, ann.id)
        await addMember(team.id, bob.id)
        await query("INSERT INTO categories (id, name) VALUES ('cat1', 'Programming')")
        await query(`INSERT INTO skills (id, name, category_id) VALUES
            ('py', 'Python', 'cat1'), ('rs', 'Rust', NULL), ('go', 'Go', NULL)`)
        await query(`INSERT INTO user_skills (id, user_id, skill_id, level) VALUES
            ('us1', $1, 'py', 'expert'), ('us2', $2, 'py', 'beginner'), ('us3', $2, 'rs', 'advanced')`, [ann.id, bob.id])
        await query("INSERT INTO projects (id, name, owner_team_id) VALUES ('p1', 'Mission', $1)", [team.id])
        await query("INSERT INTO project_skills (id, project_id, skill_id, level) VALUES ('ps1', 'p1', 'go', 'advanced')")
        return { lead, team, ann, bob }
    }

    it('gives members their skills, aggregated team skills and projects', async () => {
        const { team, ann } = await setup()
        const res = await api('GET', `/api/teams/${team.id}/overview`, { token: ann.token })
        assert.equal(res.status, 200)
        assert.equal(res.body.can_manage, false)
        assert.deepEqual(res.body.members.map(m => m.name), ['Ann', 'Bob'])
        assert.equal(res.body.members[0].email, undefined)
        assert.deepEqual(res.body.members[1].skills.map(s => s.skill_name), ['Python', 'Rust'])

        const python = res.body.skills.find(s => s.name === 'Python')
        assert.deepEqual(
            { members: python.members, beginner: python.beginner, expert: python.expert, category: python.category_name },
            { members: 2, beginner: 1, expert: 1, category: 'Programming' },
        )
        assert.equal(res.body.skills[0].name, 'Python') // most members first
        assert.deepEqual(res.body.projects.map(p => p.id), ['p1'])
        assert.deepEqual(res.body.projects[0].required_skills, [{ skill_id: 'go', min_level: 'advanced' }])
        assert.deepEqual(res.body.skill_names, { go: 'Go' })
    })

    it('lets the lead and admins manage', async () => {
        const { team, lead } = await setup()
        const admin = await makeAdmin()
        assert.equal((await api('GET', `/api/teams/${team.id}/overview`, { token: lead.token })).body.can_manage, true)
        assert.equal((await api('GET', `/api/teams/${team.id}/overview`, { token: admin.token })).body.can_manage, true)
    })

    it('forbids users outside the team, and requires sign-in', async () => {
        const { team } = await setup()
        const outsider = await makeUser()
        assert.equal((await api('GET', `/api/teams/${team.id}/overview`, { token: outsider.token })).status, 403)
        assert.equal((await api('GET', `/api/teams/${team.id}/overview`)).status, 401)
    })

    it('returns 404 for an unknown team', async () => {
        const user = await makeUser()
        assert.equal((await api('GET', '/api/teams/nope/overview', { token: user.token })).status, 404)
    })
})

describe('POST /api/teams/:id/members/by-email', () => {
    async function setup() {
        const lead = await makeUser()
        const team = await createTeam(lead)
        const ann = await makeUser({ name: 'Ann', email: 'Ann@Example.com' })
        const bob = await makeUser({ name: 'Bob', email: 'bob@example.com' })
        return { lead, team, ann, bob }
    }
    const byEmail = (team, token, emails) => api('POST', `/api/teams/${team.id}/members/by-email`, { token, body: { emails } })
    const memberIds = async team => (await query('SELECT user_id FROM user_teams WHERE team_id = $1 ORDER BY user_id', [team.id])).map(r => r.user_id)

    it('adds the users with those emails (ignoring case), and reports existing members and unknown emails', async () => {
        const { lead, team, ann, bob } = await setup()
        await addMember(team.id, bob.id)
        const res = await byEmail(team, lead.token, [' ann@example.COM ', 'bob@example.com', 'nobody@example.com', 'ANN@example.com'])
        assert.equal(res.status, 200)
        assert.deepEqual(res.body, {
            added: [{ id: ann.id, name: 'Ann' }],
            already: [{ id: bob.id, name: 'Bob' }],
            not_found: ['nobody@example.com'],
        })
        assert.deepEqual(await memberIds(team), [ann.id, bob.id].sort())
        assert.ok(!JSON.stringify(res.body).includes('Ann@Example.com'), 'stored emails are not returned')
    })

    it('lets an admin use it, but not other users, even for themselves', async () => {
        const { team, ann } = await setup()
        const admin = await makeAdmin()
        assert.equal((await byEmail(team, ann.token, ['ann@example.com'])).status, 403)
        assert.equal((await byEmail(team, undefined, ['ann@example.com'])).status, 401)
        assert.equal((await byEmail(team, admin.token, ['ann@example.com'])).status, 200)
        assert.equal((await byEmail({ id: 'nope' }, admin.token, ['ann@example.com'])).status, 404)
    })

    it('rejects a bad list', async () => {
        const { lead, team } = await setup()
        for (const emails of [undefined, [], 'ann@example.com', [''], [42], Array.from({ length: 201 }, (_, i) => `u${i}@x`)]) {
            assert.equal((await byEmail(team, lead.token, emails)).status, 400, JSON.stringify(emails)?.slice(0, 40))
        }
        assert.deepEqual(await memberIds(team), [])
    })
})
