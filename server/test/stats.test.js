const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { api, query } = require('./helpers')

describe('GET /api/stats/skills', () => {
    // Team A (ann: Python expert, bob: Rust beginner) and team B (cat: Go). Projects:
    //   p1 (A) needs Python, Rust, Go   -> Go missing
    //   p2 (A) needs Go, SQL            -> Go and SQL missing
    //   p3 (B) needs Go, Python         -> Python missing (cat has Go)
    //   p4 (no team) needs Rust         -> Rust missing (no members)
    async function setup() {
        await query(`INSERT INTO users (id, name, email) VALUES ('ann', 'Ann', 'ann@test'), ('bob', 'Bob', 'bob@test'), ('cat', 'Cat', 'cat@test')`)
        await query(`INSERT INTO teams (id, name) VALUES ('A', 'Alpha'), ('B', 'Beta')`)
        await query(`INSERT INTO user_teams (user_id, team_id) VALUES ('ann', 'A'), ('bob', 'A'), ('cat', 'B')`)
        await query(`INSERT INTO skills (id, name) VALUES ('py', 'Python'), ('rs', 'Rust'), ('go', 'Go'), ('sql', 'SQL'), ('c', 'C')`)
        await query(`INSERT INTO user_skills (id, user_id, skill_id, level) VALUES
            ('u1', 'ann', 'py', 'expert'), ('u2', 'bob', 'rs', 'beginner'), ('u3', 'cat', 'go', 'advanced')`)
        await query(`INSERT INTO projects (id, name, owner_team_id) VALUES
            ('p1', 'One', 'A'), ('p2', 'Two', 'A'), ('p3', 'Three', 'B'), ('p4', 'Four', NULL)`)
        await query(`INSERT INTO project_skills (id, project_id, skill_id, level) VALUES
            ('a', 'p1', 'py', 'advanced'), ('b', 'p1', 'rs', 'expert'), ('c', 'p1', 'go', 'beginner'),
            ('d', 'p2', 'go', 'beginner'), ('e', 'p2', 'sql', 'beginner'),
            ('f', 'p3', 'go', 'beginner'), ('g', 'p3', 'py', 'beginner'),
            ('h', 'p4', 'rs', 'beginner')`)
    }

    // Levels: beginner 1 .. expert 4. Requested = SUM(l_p); missing = SUM(MAX(l_p - a_p, 0)), a_p = the team's best level
    //   p1 (A): Python adv 3 (ann expert 4 -> 0), Rust expert 4 (bob beginner 1 -> 3), Go beginner 1 (none -> 1)
    //   p2 (A): Go beginner 1 (-> 1), SQL beginner 1 (-> 1)
    //   p3 (B): Go beginner 1 (cat advanced -> 0), Python beginner 1 (-> 1)
    //   p4 (no team): Rust beginner 1 (-> 1)
    it('scores requested skills by required level, and missing ones by the gap to the team’s best level', async () => {
        await setup()
        const res = await api('GET', '/api/stats/skills')
        assert.equal(res.status, 200)
        assert.deepEqual(res.body.requested, [
            { skill_id: 'rs', name: 'Rust', score: 5, projects: 2 },
            { skill_id: 'py', name: 'Python', score: 4, projects: 2 },
            { skill_id: 'go', name: 'Go', score: 3, projects: 3 },
            { skill_id: 'sql', name: 'SQL', score: 1, projects: 1 },
        ])
        assert.deepEqual(res.body.missing, [
            { skill_id: 'rs', name: 'Rust', score: 4, projects: 2 },
            { skill_id: 'go', name: 'Go', score: 2, projects: 2 },
            { skill_id: 'py', name: 'Python', score: 1, projects: 1 },
            { skill_id: 'sql', name: 'SQL', score: 1, projects: 1 },
        ])
    })

    it('uses the best level in the team, and honours limit', async () => {
        await setup()
        // A second Team A member with Rust advanced: p1's Rust gap becomes 4 - 3 = 1
        await query("INSERT INTO users (id, name, email) VALUES ('dan', 'Dan', 'dan@test')")
        await query("INSERT INTO user_teams (user_id, team_id) VALUES ('dan', 'A')")
        await query("INSERT INTO user_skills (id, user_id, skill_id, level) VALUES ('u4', 'dan', 'rs', 'advanced')")
        const res = await api('GET', '/api/stats/skills?limit=1')
        assert.deepEqual(res.body.requested, [{ skill_id: 'rs', name: 'Rust', score: 5, projects: 2 }])
        assert.deepEqual(res.body.missing, [{ skill_id: 'go', name: 'Go', score: 2, projects: 2 }])
        const all = (await api('GET', '/api/stats/skills')).body.missing
        assert.deepEqual(all.find(r => r.skill_id === 'rs'), { skill_id: 'rs', name: 'Rust', score: 2, projects: 2 })
    })

    it('returns empty lists with no projects', async () => {
        assert.deepEqual((await api('GET', '/api/stats/skills')).body, { requested: [], missing: [] })
    })
})

// The formulas on their own, without the database
describe('calculations: skill scores', () => {
    const { requestedPoints, missingPoints, skillScores } = require('../src/lib/calculations')
    const req = (skill_id, required, available) => ({ skill_id, name: skill_id.toUpperCase(), required, available })

    it('scores one project: requested = l_p, missing = MAX(l_p - a_p, 0)', () => {
        assert.equal(requestedPoints(req('py', 3, 0)), 3)
        assert.equal(missingPoints(req('py', 3, 0)), 3)
        assert.equal(missingPoints(req('py', 3, 1)), 2)
        assert.equal(missingPoints(req('py', 3, 4)), 0)
    })

    it('sums per skill, counts contributing projects, sorts and limits', () => {
        const scores = skillScores([req('py', 4, 1), req('py', 1, 2), req('go', 2, 0), req('rs', 1, 1)])
        assert.deepEqual(scores.requested, [
            { skill_id: 'py', name: 'PY', score: 5, projects: 2 },
            { skill_id: 'go', name: 'GO', score: 2, projects: 1 },
            { skill_id: 'rs', name: 'RS', score: 1, projects: 1 },
        ])
        assert.deepEqual(scores.missing, [
            { skill_id: 'py', name: 'PY', score: 3, projects: 1 },
            { skill_id: 'go', name: 'GO', score: 2, projects: 1 },
        ])
        assert.deepEqual(skillScores([req('py', 4, 1), req('go', 2, 0)], 1).requested.map(s => s.skill_id), ['py'])
    })
})
