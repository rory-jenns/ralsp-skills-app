const express = require('express')
const { pool, newId } = require('../../db')
const { USER_COLS, ADMIN_USER_COLS } = require('../lib/config')
const { h, publicUser, insertRow, updateRow } = require('../lib/helpers')
const { requireAuth, requireAdmin } = require('../lib/middleware')

const router = express.Router()

// Users. Emails are admin-only, under /api/admin/users

// Lists users with the given columns, optionally only members of one team (?team_id=)
function listUsers(cols) {
    return h(async (req, res) => {
        const { rows } = await pool.query(
            `SELECT ${cols} FROM users
             WHERE ($1::text IS NULL OR EXISTS (SELECT 1 FROM user_teams ut WHERE ut.user_id = users.id AND ut.team_id = $1))
             ORDER BY created_at, id`,
            [req.query.team_id || null]
        )
        res.json(rows)
    })
}

function getUser(cols) {
    return h(async (req, res) => {
        const { rows } = await pool.query(`SELECT ${cols} FROM users WHERE id = $1`, [req.params.id])
        if (!rows[0]) return res.status(404).json({ error: 'User not found' })
        res.json(rows[0])
    })
}

// Signed-in users see the public columns; admins can also see emails under /api/admin/
router.get('/api/users', requireAuth, listUsers(USER_COLS))
router.get('/api/users/:id', requireAuth, getUser(USER_COLS))
router.get('/api/admin/users', ...requireAdmin(listUsers(ADMIN_USER_COLS)))
router.get('/api/admin/users/:id', ...requireAdmin(getUser(ADMIN_USER_COLS)))

router.post('/api/users', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' })
    const { name, email, role } = req.body
    if (!email) return res.status(400).json({ error: 'email required' })
    const user = await insertRow('users', {
        id: newId(),
        name: name ?? null,
        email,
        role: role === 'admin' ? 'admin' : 'user',
    })
    res.status(201).json(publicUser(user))
}))

router.put('/api/users/:id', requireAuth, h(async (req, res) => {
    const isSelf = req.user.id === req.params.id
    if (!isSelf && req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' })

    const { name, email, role } = req.body
    if (role !== undefined && req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admins can change roles' })
    }

    const changes = {}
    if (name !== undefined) changes.name = name
    if (role !== undefined) changes.role = role === 'admin' ? 'admin' : 'user'
    // Do NOT let users change their email. Security reasons -> admin is checked by email only.
    // if (email !== undefined) changes.email = email

    const user = await updateRow('users', req.params.id, changes)
    if (!user) return res.status(404).json({ error: 'User not found' })
    res.json(publicUser(user))
}))

router.delete('/api/users/:id', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' })
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [req.params.id])
    if (!rowCount) return res.status(404).json({ error: 'User not found' })
    res.json({ ok: true })
}))

module.exports = router
