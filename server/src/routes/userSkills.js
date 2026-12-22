const express = require('express')
const { pool, newId } = require('../../db')
const { LEVEL_RANK } = require('../lib/config')
const { h, insertRow } = require('../lib/helpers')
const { requireAuth } = require('../lib/middleware')

const router = express.Router()

// A user's skills with their levels, and the skills they have chosen to ignore

router.get('/api/users/:id/skills', h(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM user_skills WHERE user_id = $1', [req.params.id])
    res.json(rows)
}))

router.post('/api/users/:id/skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { skill_id, level } = req.body
    const entry = await insertRow('user_skills', { id: newId(), user_id: req.params.id, skill_id, level })
    res.json(entry)
}))

router.get('/api/user-skills', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT * FROM user_skills
         WHERE ($1::text IS NULL OR user_id = $1)
           AND ($2::text IS NULL OR skill_id = $2)`,
        [req.query.user_id || null, req.query.skill_id || null]
    )
    res.json(rows)
}))

router.delete('/api/user-skills/:id', requireAuth, h(async (req, res) => {
    const entry = (await pool.query('SELECT * FROM user_skills WHERE id = $1', [req.params.id])).rows[0]
    if (!entry) return res.status(404).json({ error: 'User skill entry not found' })
    if (req.user.role !== 'admin' && entry.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    await pool.query('DELETE FROM user_skills WHERE id = $1', [entry.id])
    res.json({ ok: true })
}))

router.put('/api/user-skills/:id', requireAuth, h(async (req, res) => {
    const { level } = req.body
    if (!LEVEL_RANK[level]) return res.status(400).json({ error: 'Invalid level' })

    const entry = (await pool.query('SELECT * FROM user_skills WHERE id = $1', [req.params.id])).rows[0]
    if (!entry) return res.status(404).json({ error: 'User skill entry not found' })
    if (req.user.role !== 'admin' && entry.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }

    const { rows } = await pool.query(
        'UPDATE user_skills SET level = $1 WHERE id = $2 RETURNING *',
        [level, entry.id]
    )
    res.json(rows[0])
}))

// Ignored skills

router.get('/api/users/:id/ignored-skills', h(async (req, res) => {
    const { rows } = await pool.query(
        'SELECT skill_id FROM user_ignored_skills WHERE user_id = $1',
        [req.params.id]
    )
    res.json(rows.map(r => r.skill_id))
}))

router.post('/api/users/:id/ignored-skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { skill_id } = req.body
    if (!skill_id) return res.status(400).json({ error: 'skill_id required' })
    await pool.query(
        'INSERT INTO user_ignored_skills (user_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.params.id, skill_id]
    )
    res.status(201).json({ user_id: req.params.id, skill_id })
}))

router.delete('/api/users/:id/ignored-skills/:skillId', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    await pool.query(
        'DELETE FROM user_ignored_skills WHERE user_id = $1 AND skill_id = $2',
        [req.params.id, req.params.skillId]
    )
    res.json({ ok: true })
}))

router.delete('/api/users/:id/ignored-skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { rowCount } = await pool.query(
        'DELETE FROM user_ignored_skills WHERE user_id = $1',
        [req.params.id]
    )
    res.json({ ok: true, restored: rowCount })
}))

module.exports = router
