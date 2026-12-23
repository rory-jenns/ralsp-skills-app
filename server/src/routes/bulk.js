const express = require('express')
const { pool, newId } = require('../../db')
const { LEVEL_RANK } = require('../lib/config')
const { insertRow } = require('../lib/helpers')
const { getProject, replaceProjectSkills } = require('../lib/projectSkills')
const { fail, bulkName, resolveName, resolveEmail, optionalText, bulkCreate } = require('../lib/bulk')

const router = express.Router()

// For seeding data in bulk. Every reference is by name (categories, skills, teams) or by email (users),
// never by id. Each request is all-or-nothing: every item is checked first, and if any item fails nothing
// is created and the response lists the errors by index. Run them in order: categories, skills, teams,
// projects. Admin-only, since they look users up by email and categories are admin-only anyway.

// { categories: ["Programming", {"name": "Design"}] }
// Names must be new, ignoring case and whitespace (NAME_RULES.categories)
router.post('/api/admin/bulk/categories', ...bulkCreate('categories', async (item, ctx) => {
    const name = await bulkName('categories', typeof item === 'string' ? item : item.name, ctx.seen)
    return db => insertRow('categories', { id: newId(), name }, db)
}))

// { skills: [{ "name": "Python", "category": "Programming", "tags": ["backend"] }] }
// category and tags are optional
router.post('/api/admin/bulk/skills', ...bulkCreate('skills', async (item, ctx) => {
    const name = await bulkName('skills', item.name, ctx.seen)
    const category = item.category == null ? null : await resolveName('categories', 'Category', item.category)
    const tags = item.tags ?? []
    if (!Array.isArray(tags) || !tags.every(t => typeof t === 'string')) fail('tags must be an array of strings')
    return db => insertRow('skills', { id: newId(), name, category_id: category?.id ?? null, tags }, db)
}))

// { teams: [{ "name": "Ground Segment", "description": "…", "lead": "lead@example.com",
//             "members": ["a@example.com", "b@example.com"] }] }
// lead (the team's owner) defaults to the caller. The lead is not made a member unless listed in members.
router.post('/api/admin/bulk/teams', ...bulkCreate('teams', async (item, ctx) => {
    const name = await bulkName('teams', item.name, ctx.seen)
    const description = optionalText(item.description, 'description')
    const ownerId = item.lead == null ? ctx.user.id : await resolveEmail(item.lead)
    const members = item.members ?? []
    if (!Array.isArray(members)) fail('members must be an array of emails')
    const memberIds = new Set()
    for (const email of members) memberIds.add(await resolveEmail(email))
    return async db => {
        const team = await insertRow('teams', { id: newId(), name, description, owner_id: ownerId }, db)
        for (const userId of memberIds) {
            await db.query('INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2)', [userId, team.id])
        }
        return { ...team, member_count: memberIds.size }
    }
}))

// { projects: [{ "name": "Mission X", "summary": "…", "status": "planning", "team": "Ground Segment",
//                "owner": "lead@example.com",
//                "required_skills": [{ "skill": "Python", "min_level": "advanced" }] }] }
// Everything but name is optional. owner (who may edit the project) defaults to the caller.
router.post('/api/admin/bulk/projects', ...bulkCreate('projects', async (item, ctx) => {
    const name = await bulkName('projects', item.name)
    const summary = optionalText(item.summary, 'summary')
    const status = optionalText(item.status, 'status')
    const team = item.team == null ? null : await resolveName('teams', 'Team', item.team)
    const ownerId = item.owner == null ? ctx.user.id : await resolveEmail(item.owner)
    const wanted = item.required_skills ?? []
    if (!Array.isArray(wanted)) fail('required_skills must be an array')
    const required = []
    for (const r of wanted) {
        if (r === null || typeof r !== 'object') fail('Each required skill must be { skill, min_level }')
        if (!LEVEL_RANK[r.min_level]) fail(`min_level must be one of ${Object.keys(LEVEL_RANK).join(', ')}`)
        const skill = await resolveName('skills', 'Skill', r.skill)
        if (required.some(x => x.skill_id === skill.id)) fail(`Skill "${skill.name}" is listed more than once`)
        required.push({ skill_id: skill.id, min_level: r.min_level })
    }
    return async db => {
        const row = await insertRow('projects', {
            id: newId(), name, summary, status, owner_team_id: team?.id ?? null, owner_id: ownerId,
        }, db)
        await replaceProjectSkills(db, row.id, required)
        return getProject(row.id, db)
    }
}))

// { user_skills: [{ "email": "ann@example.com", "skill": "Python", "level": "advanced" }] }
// Each user may have each skill once, so a pair the user already has (or that repeats) is an error.
router.post('/api/admin/bulk/user-skills', ...bulkCreate('user_skills', async (item, ctx) => {
    const userId = await resolveEmail(item.email)
    const skill = await resolveName('skills', 'Skill', item.skill)
    if (!LEVEL_RANK[item.level]) fail(`level must be one of ${Object.keys(LEVEL_RANK).join(', ')}`)
    const key = `${userId} ${skill.id}`
    if (ctx.seen.has(key)) fail(`${item.email} has "${skill.name}" more than once in this request`)
    ctx.seen.add(key)
    const { rowCount } = await pool.query('SELECT 1 FROM user_skills WHERE user_id = $1 AND skill_id = $2', [userId, skill.id])
    if (rowCount) fail(`${item.email} already has "${skill.name}"`)
    return db => insertRow('user_skills', { id: newId(), user_id: userId, skill_id: skill.id, level: item.level }, db)
}))

module.exports = router
