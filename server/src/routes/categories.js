const express = require('express')
const { h, listAll } = require('../lib/helpers')
const { createRecord, deleteRecord } = require('../lib/crud')

const router = express.Router()

// Skill categories

router.get('/api/categories', h(async (req, res) => res.json(await listAll('categories'))))
// Any signed-in user may create a category. Renaming or deleting one is admin-only (categories aren't owned).
router.post('/api/categories', ...createRecord('categories'))
router.delete('/api/categories/:id', ...deleteRecord('categories', 'Category'))

module.exports = router
