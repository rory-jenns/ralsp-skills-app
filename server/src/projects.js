const express = require('express')
const { pool } = require('../db')
const { LEVEL_RANK, USER_COLS } = require('./config')
const { h, publicUser, listAll, getRow } = require('./helpers')
const { getOne, createRecord, updateRecord, deleteRecord } = require('./crud')

const router = express.Router()

// Projects, and matching people to a project by skill level

router.get('/api/projects', h(async (req, res) => res.json(await listAll('projects'))))
router.get('/api/projects/:id', getOne('projects', 'Project'))
router.post('/api/projects', ...createRecord('projects'))
router.put('/api/projects/:id', ...updateRecord('projects', 'Project'))
router.delete('/api/projects/:id', ...deleteRecord('projects', 'Project'))

// Matching: score each user against a project's required skills
router.post('/api/projects/:id/match', h(async (req, res) => {
    const project = await getRow('projects', req.params.id)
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
