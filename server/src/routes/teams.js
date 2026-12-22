const express = require('express')
const { pool } = require('../../db')
const { USER_COLS } = require('../lib/config')
const { h, canEdit, getRow } = require('../lib/helpers')
const { requireAuth } = require('../lib/middleware')
const { getOne, createRecord, updateRecord, deleteRecord } = require('../lib/crud')

const { PROJECT_SELECT } = require('../lib/projectSkills')
const { checkEmails, addMembersByEmail } = require('../lib/teamMembers')

const router = express.Router()

// Teams, team membership (user_teams) and the team page overview

router.get('/api/teams', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT t.*, (SELECT COUNT(*) FROM user_teams ut WHERE ut.team_id = t.id)::int AS member_count
         FROM teams t ORDER BY t.created_at, t.id`
    )
    res.json(rows)
}))
router.get('/api/teams/:id', getOne('teams', 'Team'))
router.post('/api/teams', ...createRecord('teams'))
router.put('/api/teams/:id', ...updateRecord('teams', 'Team'))
router.delete('/api/teams/:id', ...deleteRecord('teams', 'Team'))

// Team membership (user_teams)

router.get('/api/teams/:id/members', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT ${USER_COLS.split(', ').map(c => 'u.' + c).join(', ')}
         FROM users u JOIN user_teams ut ON ut.user_id = u.id
         WHERE ut.team_id = $1 ORDER BY u.created_at, u.id`,
        [req.params.id]
    )
    res.json(rows)
}))

router.get('/api/users/:id/teams', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT t.* FROM teams t JOIN user_teams ut ON ut.team_id = t.id
         WHERE ut.user_id = $1 ORDER BY t.created_at, t.id`,
        [req.params.id]
    )
    res.json(rows)
}))

// Members can be added or removed by an admin, the team's owner (lead), or the user themselves.
function membershipHandler(action) {
    return [requireAuth, h(async (req, res) => {
        const team = await getRow('teams', req.params.id)
        if (!team) return res.status(404).json({ error: 'Team not found' })
        const userId = action === 'add' ? req.body.user_id : req.params.userId
        if (!userId) return res.status(400).json({ error: 'user_id required' })
        if (userId !== req.user.id && !canEdit(req.user, 'teams', team)) {
            return res.status(403).json({ error: 'Forbidden' })
        }
        if (action === 'add') {
            await pool.query(
                'INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [userId, team.id]
            )
            return res.status(201).json({ user_id: userId, team_id: team.id })
        }
        const { rowCount } = await pool.query(
            'DELETE FROM user_teams WHERE user_id = $1 AND team_id = $2',
            [userId, team.id]
        )
        if (!rowCount) return res.status(404).json({ error: 'User is not a member of this team' })
        res.json({ ok: true })
    })]
}

// Team page data, for its members, its lead (the team's owner) and admins: members with their skills,
// the team's skills aggregated by level, and the projects the team owns.
// can_manage tells the client whether this user may edit the team and its membership.
router.get('/api/teams/:id/overview', requireAuth, h(async (req, res) => {
    const team = await getRow('teams', req.params.id)
    if (!team) return res.status(404).json({ error: 'Team not found' })
    const canManage = canEdit(req.user, 'teams', team)
    if (!canManage) {
        const { rowCount } = await pool.query(
            'SELECT 1 FROM user_teams WHERE team_id = $1 AND user_id = $2', [team.id, req.user.id])
        if (!rowCount) return res.status(403).json({ error: 'Only team members, the team lead or an admin can view this' })
    }

    const [membersRes, memberSkillsRes, skillsRes, projectsRes] = await Promise.all([
        pool.query(
            `SELECT ${USER_COLS.split(', ').map(c => 'u.' + c).join(', ')}
             FROM users u JOIN user_teams ut ON ut.user_id = u.id
             WHERE ut.team_id = $1 ORDER BY u.name, u.id`,
            [team.id]
        ),
        pool.query(
            `SELECT us.user_id, us.skill_id, s.name AS skill_name, us.level
             FROM user_skills us
             JOIN user_teams ut ON ut.user_id = us.user_id AND ut.team_id = $1
             JOIN skills s ON s.id = us.skill_id
             ORDER BY s.name`,
            [team.id]
        ),
        pool.query(
            `SELECT s.id AS skill_id, s.name, c.name AS category_name,
                    COUNT(*)::int AS members,
                    COUNT(*) FILTER (WHERE us.level = 'beginner')::int     AS beginner,
                    COUNT(*) FILTER (WHERE us.level = 'intermediate')::int AS intermediate,
                    COUNT(*) FILTER (WHERE us.level = 'advanced')::int     AS advanced,
                    COUNT(*) FILTER (WHERE us.level = 'expert')::int       AS expert
             FROM user_skills us
             JOIN user_teams ut ON ut.user_id = us.user_id AND ut.team_id = $1
             JOIN skills s ON s.id = us.skill_id
             LEFT JOIN categories c ON c.id = s.category_id
             GROUP BY s.id, s.name, c.name
             ORDER BY members DESC, s.name`,
            [team.id]
        ),
        pool.query(`${PROJECT_SELECT} WHERE p.owner_team_id = $1 ORDER BY p.created_at, p.id`, [team.id]),
    ])

    const skillsByUser = new Map()
    for (const r of memberSkillsRes.rows) {
        if (!skillsByUser.has(r.user_id)) skillsByUser.set(r.user_id, [])
        skillsByUser.get(r.user_id).push({ skill_id: r.skill_id, skill_name: r.skill_name, level: r.level })
    }

    // Names for every skill the projects require, including ones no member has
    const requiredIds = [...new Set(projectsRes.rows.flatMap(p => (p.required_skills || []).map(r => r.skill_id)))]
    const { rows: requiredSkills } = await pool.query('SELECT id, name FROM skills WHERE id = ANY($1)', [requiredIds])

    res.json({
        team,
        can_manage: canManage,
        members: membersRes.rows.map(u => ({ ...u, skills: skillsByUser.get(u.id) || [] })),
        skills: skillsRes.rows,
        projects: projectsRes.rows,
        skill_names: Object.fromEntries(requiredSkills.map(s => [s.id, s.name])),
    })
}))

router.post('/api/teams/:id/members', ...membershipHandler('add'))
router.delete('/api/teams/:id/members/:userId', ...membershipHandler('remove'))

// Add several members at once by email (the team's lead or an admin): { emails: ["a@x", ...] }
// -> { added: [{id, name}], already: [{id, name}], not_found: [email] }. Unknown emails don't fail the request.
router.post('/api/teams/:id/members/by-email', requireAuth, h(async (req, res) => {
    const team = await getRow('teams', req.params.id)
    if (!team) return res.status(404).json({ error: 'Team not found' })
    if (!canEdit(req.user, 'teams', team)) return res.status(403).json({ error: 'Forbidden' })
    const checked = checkEmails(req.body?.emails)
    if (checked.error) return res.status(400).json({ error: checked.error })
    res.json(await addMembersByEmail(team.id, checked.emails))
}))

module.exports = router
