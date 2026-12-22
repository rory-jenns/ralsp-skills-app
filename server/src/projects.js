const express = require('express')
const { pool, newId } = require('../db')
const { LEVEL_RANK, USER_COLS } = require('./config')
const { h, publicUser, canEdit, getRow, insertRow, updateRow, editable, inTransaction } = require('./helpers')
const { requireAuth } = require('./middleware')
const { updateRecord, deleteRecord } = require('./crud')
const { checkName } = require('./names')
const { PROJECT_SELECT, getProject, checkRequirements, replaceProjectSkills, LEVEL_LIST } = require('./projectSkills')

const router = express.Router()

// Projects, their required skills (project_skills), and matching people to a project by skill level.
// Every project response includes required_skills: [{ skill_id, min_level }].

router.get('/api/projects', h(async (req, res) => {
    const { rows } = await pool.query(`${PROJECT_SELECT} ORDER BY p.created_at, p.id`)
    res.json(rows)
}))

router.get('/api/projects/:id', h(async (req, res) => {
    const project = await getProject(req.params.id)
    if (!project) return res.status(404).json({ error: 'Project not found' })
    res.json(project)
}))

// Any signed-in user may create a project, and owns it. required_skills (optional) are saved in the same
// transaction, so a project is never left half-created.
router.post('/api/projects', requireAuth, h(async (req, res) => {
    const data = editable('projects', req.body)
    const checked = await checkName('projects', data.name)
    if (checked.error) return res.status(checked.status).json({ error: checked.error })
    const required = await checkRequirements(req.body.required_skills ?? [])
    if (required.error) return res.status(400).json({ error: required.error })
    const project = await inTransaction(async db => {
        const row = await insertRow('projects', { id: newId(), ...data, name: checked.name, owner_id: req.user.id }, db)
        await replaceProjectSkills(db, row.id, required.list)
        return getProject(row.id, db)
    })
    res.status(201).json(project)
}))

// Name, summary, team and status. Required skills have their own endpoints below.
router.put('/api/projects/:id', ...updateRecord('projects', 'Project', id => getProject(id)))
router.delete('/api/projects/:id', ...deleteRecord('projects', 'Project'))

// Loads a project the signed-in user may edit (owner or admin), or sends 404/403 and returns null
async function editableProject(req, res) {
    const project = await getRow('projects', req.params.id)
    if (!project) {
        res.status(404).json({ error: 'Project not found' })
        return null
    }
    if (!canEdit(req.user, 'projects', project)) {
        res.status(403).json({ error: 'Forbidden' })
        return null
    }
    return project
}
const touch = (db, projectId) => db.query('UPDATE projects SET updated_at = now() WHERE id = $1', [projectId])

// Transfer ownership: the owner or an admin hands the project to another user, who can then edit it.
// owner_id isn't in EDITABLE, so it can't be set through create or a plain update.
router.put('/api/projects/:id/owner', requireAuth, h(async (req, res) => {
    const project = await editableProject(req, res)
    if (!project) return
    const { user_id } = req.body
    if (!user_id || typeof user_id !== 'string') return res.status(400).json({ error: 'user_id required' })
    const { rowCount } = await pool.query('SELECT 1 FROM users WHERE id = $1', [user_id])
    if (!rowCount) return res.status(400).json({ error: 'User not found' })
    await updateRow('projects', project.id, { owner_id: user_id })
    res.json(await getProject(project.id))
}))

// ---------- required skills (project_skills) ----------

// A project's required skills, with skill names. Public, like the project itself.
router.get('/api/projects/:id/skills', h(async (req, res) => {
    const project = await getRow('projects', req.params.id)
    if (!project) return res.status(404).json({ error: 'Project not found' })
    const { rows } = await pool.query(
        `SELECT ps.skill_id, s.name, ps.level AS min_level
         FROM project_skills ps JOIN skills s ON s.id = ps.skill_id
         WHERE ps.project_id = $1 ORDER BY s.name, ps.skill_id`,
        [project.id]
    )
    res.json(rows)
}))

// Replaces all of a project's required skills at once: { required_skills: [{ skill_id, min_level }] }.
// An empty list removes them all. Returns the project.
router.put('/api/projects/:id/skills', requireAuth, h(async (req, res) => {
    const project = await editableProject(req, res)
    if (!project) return
    const required = await checkRequirements(req.body.required_skills)
    if (required.error) return res.status(400).json({ error: required.error })
    const updated = await inTransaction(async db => {
        await replaceProjectSkills(db, project.id, required.list)
        await touch(db, project.id)
        return getProject(project.id, db)
    })
    res.json(updated)
}))

// Adds one required skill: { skill_id, min_level }. 409 if the project already requires it.
router.post('/api/projects/:id/skills', requireAuth, h(async (req, res) => {
    const project = await editableProject(req, res)
    if (!project) return
    const required = await checkRequirements([req.body])
    if (required.error) return res.status(400).json({ error: required.error })
    const [r] = required.list
    const { rowCount } = await pool.query('SELECT 1 FROM project_skills WHERE project_id = $1 AND skill_id = $2', [project.id, r.skill_id])
    if (rowCount) return res.status(409).json({ error: 'The project already requires this skill' })
    await inTransaction(async db => {
        await db.query('INSERT INTO project_skills (id, project_id, skill_id, level) VALUES ($1, $2, $3, $4)',
            [newId(), project.id, r.skill_id, r.min_level])
        await touch(db, project.id)
    })
    res.status(201).json(r)
}))

// Changes the minimum level of one required skill: { min_level }
router.put('/api/projects/:id/skills/:skillId', requireAuth, h(async (req, res) => {
    const project = await editableProject(req, res)
    if (!project) return
    const { min_level } = req.body
    if (!LEVEL_RANK[min_level]) return res.status(400).json({ error: `min_level must be one of ${LEVEL_LIST}` })
    const rowCount = await inTransaction(async db => {
        const result = await db.query('UPDATE project_skills SET level = $1 WHERE project_id = $2 AND skill_id = $3',
            [min_level, project.id, req.params.skillId])
        if (result.rowCount) await touch(db, project.id)
        return result.rowCount
    })
    if (!rowCount) return res.status(404).json({ error: 'The project does not require this skill' })
    res.json({ skill_id: req.params.skillId, min_level })
}))

// Removes one required skill
router.delete('/api/projects/:id/skills/:skillId', requireAuth, h(async (req, res) => {
    const project = await editableProject(req, res)
    if (!project) return
    const rowCount = await inTransaction(async db => {
        const result = await db.query('DELETE FROM project_skills WHERE project_id = $1 AND skill_id = $2',
            [project.id, req.params.skillId])
        if (result.rowCount) await touch(db, project.id)
        return result.rowCount
    })
    if (!rowCount) return res.status(404).json({ error: 'The project does not require this skill' })
    res.json({ ok: true })
}))

// Matching: score each user against a project's required skills
router.post('/api/projects/:id/match', h(async (req, res) => {
    const project = await getProject(req.params.id)
    if (!project) return res.status(404).json({ error: 'Project not found' })

    const [skillsRes, usersRes, userSkillsRes] = await Promise.all([
        pool.query('SELECT id, name FROM skills'),
        pool.query(`SELECT ${USER_COLS} FROM users`),
        pool.query('SELECT user_id, skill_id, level FROM user_skills'),
    ])

    const skillName = Object.fromEntries(skillsRes.rows.map(s => [s.id, s.name]))
    const byUser = new Map()
    for (const us of userSkillsRes.rows) {
        if (!byUser.has(us.user_id)) byUser.set(us.user_id, [])
        byUser.get(us.user_id).push(us)
    }

    const matches = usersRes.rows.map(u => {
        const userSkills = byUser.get(u.id) || []
        let score = 0
        let matched = 0
        const matched_skills = []
        for (const need of project.required_skills || []) {
            const us = userSkills.find(s => s.skill_id === need.skill_id)
            if (!us) continue
            matched++
            matched_skills.push({
                skill_id: need.skill_id,
                skill_name: skillName[need.skill_id] || need.skill_id,
                min_level: need.min_level,
                user_level: us.level,
            })
            score += Math.max(0, (LEVEL_RANK[us.level] ?? 0) - (LEVEL_RANK[need.min_level] ?? 0) + 1)
        }
        return { user: publicUser(u), matched, score, matched_skills }
    })

    matches.sort((a, b) => b.score - a.score || b.matched - a.matched)
    res.json(matches.filter(m => m.score > 0))
}))

module.exports = router
