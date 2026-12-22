const { pool, newId } = require('../../db')
const { LEVEL_RANK } = require('./config')

// A project's required skills live in project_skills (one row per skill, unique per project). The API keeps
// returning them on each project as required_skills: [{ skill_id, min_level }]. The table's column is `level`;
// the API calls it min_level, since it is the minimum level the project needs.

// Selects projects with their required_skills. Add WHERE / ORDER BY clauses using the alias p.
const PROJECT_SELECT = `
    SELECT p.*, COALESCE((
        SELECT json_agg(json_build_object('skill_id', ps.skill_id, 'min_level', ps.level) ORDER BY ps.skill_id)
        FROM project_skills ps WHERE ps.project_id = p.id
    ), '[]'::json) AS required_skills
    FROM projects p`

async function getProject(id, db = pool) {
    const { rows } = await db.query(`${PROJECT_SELECT} WHERE p.id = $1`, [id])
    return rows[0] || null
}

const LEVEL_LIST = Object.keys(LEVEL_RANK).join(', ')

// Checks a list of required skills, [{ skill_id, min_level }]. Returns { list } (cleaned) or { error }.
async function checkRequirements(raw) {
    if (!Array.isArray(raw)) return { error: 'required_skills must be an array of { skill_id, min_level }' }
    const list = []
    for (const r of raw) {
        if (!r || typeof r !== 'object' || typeof r.skill_id !== 'string' || !r.skill_id) {
            return { error: 'Each required skill needs a skill_id' }
        }
        if (!LEVEL_RANK[r.min_level]) return { error: `min_level must be one of ${LEVEL_LIST}` }
        if (list.some(x => x.skill_id === r.skill_id)) return { error: `Skill ${r.skill_id} is listed more than once` }
        list.push({ skill_id: r.skill_id, min_level: r.min_level })
    }
    if (list.length) {
        const { rows } = await pool.query('SELECT id FROM skills WHERE id = ANY($1)', [list.map(r => r.skill_id)])
        const found = new Set(rows.map(r => r.id))
        const missing = list.filter(r => !found.has(r.skill_id)).map(r => r.skill_id)
        if (missing.length) return { error: `Skill not found: ${missing.join(', ')}` }
    }
    return { list }
}

// Replaces a project's required skills with `list` (already checked). Run it inside a transaction.
async function replaceProjectSkills(db, projectId, list) {
    await db.query('DELETE FROM project_skills WHERE project_id = $1', [projectId])
    for (const r of list) {
        await db.query(
            'INSERT INTO project_skills (id, project_id, skill_id, level) VALUES ($1, $2, $3, $4)',
            [newId(), projectId, r.skill_id, r.min_level]
        )
    }
}

// Marks a project as changed (its required skills live in another table, so updateRow doesn't do it)
const touchProject = (db, projectId) => db.query('UPDATE projects SET updated_at = now() WHERE id = $1', [projectId])

module.exports = { PROJECT_SELECT, getProject, checkRequirements, replaceProjectSkills, touchProject, LEVEL_LIST }
