const express = require('express')
const { h } = require('../lib/helpers')
const { loadRequirements, skillScores } = require('../lib/calculations')

const router = express.Router()

// Dashboard statistics. Public: they return only skill names and numbers, never people.
// The formulas live in calculations.js.

// GET /api/stats/skills?limit=6 -> { requested, missing }, each [{ skill_id, name, score, projects }]
router.get('/api/stats/skills', h(async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 6, 1), 100)
    res.json(skillScores(await loadRequirements(), limit))
}))

module.exports = router
