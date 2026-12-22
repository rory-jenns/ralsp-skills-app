const express = require('express')
const { pool } = require('../../db')
const { h, likePattern } = require('../lib/helpers')
const { getOne, createRecord, updateRecord, deleteRecord } = require('../lib/crud')

const router = express.Router()

// Skills

router.get('/api/skills', h(async (req, res) => {
    const where = []
    const params = []
    if (req.query.category_id) {
        params.push(req.query.category_id)
        where.push(`category_id = $${params.length}`)
    }
    if (req.query.q) {
        params.push(likePattern(req.query.q))
        const n = params.length
        where.push(`(name ILIKE $${n} OR EXISTS (SELECT 1 FROM unnest(tags) AS t WHERE t ILIKE $${n}))`)
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const { rows } = await pool.query(`SELECT * FROM skills ${whereSql} ORDER BY created_at, id`, params)
    res.json(rows)
}))

router.get('/api/skills/:id', getOne('skills', 'Skill'))
router.post('/api/skills', ...createRecord('skills'))
router.put('/api/skills/:id', ...updateRecord('skills', 'Skill'))
router.delete('/api/skills/:id', ...deleteRecord('skills', 'Skill'))

module.exports = router
