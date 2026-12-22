const express = require('express')
const { pool } = require('../../db')
const { USER_COLS } = require('../lib/config')
const { h, likePattern } = require('../lib/helpers')

const router = express.Router()

// Search across users, skills, projects, teams and categories

router.get('/api/search', h(async (req, res) => {
    const q = likePattern(req.query.q || '')
    const searches = {
        users: async () => (await pool.query(
            // Name only: matching on email would let anyone probe for addresses
            `SELECT ${USER_COLS} FROM users WHERE name ILIKE $1`, [q])).rows,
        skills: async () => (await pool.query(
            `SELECT s.* FROM skills s
             LEFT JOIN categories c ON c.id = s.category_id
             WHERE s.name ILIKE $1 OR c.name ILIKE $1
                OR EXISTS (SELECT 1 FROM unnest(s.tags) AS t WHERE t ILIKE $1)`, [q])).rows,
        projects: async () => (await pool.query(
            'SELECT * FROM projects WHERE name ILIKE $1 OR summary ILIKE $1', [q])).rows,
        teams: async () => (await pool.query(
            'SELECT * FROM teams WHERE name ILIKE $1 OR description ILIKE $1', [q])).rows,
        categories: async () => (await pool.query(
            'SELECT * FROM categories WHERE name ILIKE $1', [q])).rows,
    }

    const type = req.query.type || 'all'
    if (type !== 'all') return res.json(searches[type] ? await searches[type]() : [])

    const out = {}
    for (const [key, fn] of Object.entries(searches)) out[key] = await fn()
    res.json(out)
}))

module.exports = router
