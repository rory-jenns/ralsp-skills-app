const express = require('express')
const { h, listAll } = require('./helpers')
const { requireAdmin } = require('./middleware')
const { createRecord, deleteRecord } = require('./crud')

const router = express.Router()

// Skill categories

router.get('/api/categories', h(async (req, res) => res.json(await listAll('categories'))))
router.post('/api/categories', ...requireAdmin(createRecord('categories')))
router.delete('/api/categories/:id', ...deleteRecord('categories', 'Category'))

module.exports = router
