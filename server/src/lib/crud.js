const { pool, newId } = require('../../db')
const { h, OWNED_TABLES, canEdit, getRow, insertRow, updateRow, editable } = require('./helpers')
const { requireAuth } = require('./middleware')
const { checkName } = require('./names')

// Generic route handlers for simple tables

function getOne(table, label) {
    return h(async (req, res) => {
        const row = await getRow(table, req.params.id)
        if (!row) return res.status(404).json({ error: `${label} not found` })
        res.json(row)
    })
}

// Any signed-in user may create. Rows in OWNED_TABLES are owned by their creator.
function createRecord(table) {
    return [requireAuth, h(async (req, res) => {
        const data = editable(table, req.body)
        const checked = await checkName(table, data.name)
        if (checked.error) return res.status(checked.status).json({ error: checked.error })
        data.name = checked.name
        const owner = OWNED_TABLES.has(table) ? { owner_id: req.user.id } : {}
        const row = await insertRow(table, { id: newId(), ...owner, ...data })
        res.status(201).json(row)
    })]
}

// load (optional) builds the response from the row's id, for tables whose API shape adds more than the row
function updateRecord(table, label, load) {
    return [requireAuth, h(async (req, res) => {
        const row = await getRow(table, req.params.id)
        if (!row) return res.status(404).json({ error: `${label} not found` })
        if (!canEdit(req.user, table, row)) return res.status(403).json({ error: 'Forbidden' })
        const changes = editable(table, req.body)
        if (changes.name !== undefined) {
            const checked = await checkName(table, changes.name, row.id)
            if (checked.error) return res.status(checked.status).json({ error: checked.error })
            changes.name = checked.name
        }
        const updated = await updateRow(table, row.id, changes)
        res.json(load ? await load(row.id) : updated)
    })]
}

function deleteRecord(table, label) {
    return [requireAuth, h(async (req, res) => {
        const row = await getRow(table, req.params.id)
        if (!row) return res.status(404).json({ error: `${label} not found` })
        if (!canEdit(req.user, table, row)) return res.status(403).json({ error: 'Forbidden' })
        await pool.query(`DELETE FROM ${table} WHERE id = $1`, [row.id])
        res.json({ ok: true })
    })]
}

module.exports = { getOne, createRecord, updateRecord, deleteRecord }
