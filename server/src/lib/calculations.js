const { pool } = require('../../db')
const { LEVEL_RANK } = require('./config')

// Skill scores for the dashboard. The formulas are plain functions over "requirements" so they can be read, tested
// and called directly; loadRequirements() is the only part that touches the database.
//
// A requirement is one project requiring one skill:
//   { skill_id, name, required, available }
//   required  = l_p, the level the project requires (beginner 1 ... expert 4)
//   available = a_p, the highest level any member of the project's team has in the skill (0 if none). A project
//               with no team has no members. Members are user_teams; a lead who isn't also a member doesn't count.
// r_p (1 if project p requires the skill, else 0) is implicit: only requiring projects produce a requirement.

// Requested score contribution of one project: r_p * l_p
const requestedPoints = req => req.required

// Missing score contribution of one project: r_p * MAX(l_p - a_p, 0)
const missingPoints = req => Math.max(req.required - req.available, 0)

// Every (project, skill) requirement with its required and available levels, as above
async function loadRequirements(db = pool) {
    const { rows } = await db.query(
        `SELECT ps.skill_id, s.name, ps.level AS required_level,
                COALESCE((SELECT array_agg(us.level)
                          FROM user_teams ut JOIN user_skills us ON us.user_id = ut.user_id
                          WHERE ut.team_id = p.owner_team_id AND us.skill_id = ps.skill_id), '{}') AS member_levels
         FROM project_skills ps
         JOIN projects p ON p.id = ps.project_id
         JOIN skills s ON s.id = ps.skill_id`
    )
    return rows.map(r => ({
        skill_id: r.skill_id,
        name: r.name,
        required: LEVEL_RANK[r.required_level],
        available: Math.max(0, ...r.member_levels.map(level => LEVEL_RANK[level] ?? 0)),
    }))
}

// Per skill: SUM(points(req)) over its requirements, and how many projects add to it (points > 0).
// Returns the top `limit` by score, then projects, then name; scores of 0 are left out.
function rankSkills(requirements, points, limit) {
    const bySkill = new Map()
    for (const req of requirements) {
        const p = points(req)
        if (p <= 0) continue
        const entry = bySkill.get(req.skill_id) ?? { skill_id: req.skill_id, name: req.name, score: 0, projects: 0 }
        entry.score += p
        entry.projects += 1
        bySkill.set(req.skill_id, entry)
    }
    return [...bySkill.values()]
        .sort((a, b) => b.score - a.score || b.projects - a.projects || a.name.localeCompare(b.name))
        .slice(0, limit)
}

// Requested score = SUM(r_p * l_p); missing score = SUM(r_p * MAX(l_p - a_p, 0)); each over all projects, per skill
function skillScores(requirements, limit = Infinity) {
    return {
        requested: rankSkills(requirements, requestedPoints, limit),
        missing: rankSkills(requirements, missingPoints, limit),
    }
}

module.exports = { requestedPoints, missingPoints, loadRequirements, rankSkills, skillScores }
