const jwt = require('jsonwebtoken')
const { pool } = require('../../db')
const { JWT_SECRET, USER_COLS, TOKEN_TTL } = require('./config')

// Wraps async handlers so errors reach the error handler (Express 4 doesn't do this itself)
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const signToken = user => jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: TOKEN_TTL }
)
// Keeps only the USER_COLS fields, so a RETURNING * row never sends other columns to the client
const PUBLIC_USER_FIELDS = USER_COLS.split(', ')
const publicUser = row => Object.fromEntries(PUBLIC_USER_FIELDS.filter(f => f in row).map(f => [f, row[f]]))
// Tables with an owner_id column. Their owner (or an admin) may edit a row; other tables are admin-only to edit.
const OWNED_TABLES = new Set(['teams', 'projects'])
const canEdit = (user, table, row) =>
    user.role === 'admin' || (OWNED_TABLES.has(table) && row.owner_id === user.id)
const likePattern = q => `%${String(q).replace(/[\\%_]/g, c => '\\' + c)}%`

async function listAll(table) {
    const { rows } = await pool.query(`SELECT * FROM ${table} ORDER BY created_at, id`)
    return rows
}

async function getRow(table, id) {
    const { rows } = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id])
    return rows[0] || null
}

// db is the pool by default, or a client inside a transaction
async function insertRow(table, data, db = pool) {
    const cols = Object.keys(data)
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`
    const { rows } = await db.query(sql, Object.values(data))
    return rows[0]
}

// Runs fn(client) in a transaction: committed if it resolves, rolled back if it throws
async function inTransaction(fn) {
    const client = await pool.connect()
    try {
        await client.query('BEGIN')
        const result = await fn(client)
        await client.query('COMMIT')
        return result
    } catch (err) {
        await client.query('ROLLBACK')
        throw err
    } finally {
        client.release()
    }
}

async function updateRow(table, id, changes) {
    const cols = Object.keys(changes)
    if (cols.length === 0) return getRow(table, id)
    const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ')
    const { rows } = await pool.query(
        `UPDATE ${table} SET ${sets}, updated_at = now() WHERE id = $1 RETURNING *`,
        [id, ...Object.values(changes)]
    )
    return rows[0] || null
}

// Only whitelisted fields from the request body reach the database.
const EDITABLE = {
    teams: ['name', 'description'],
    categories: ['name'],
    skills: ['name', 'category_id', 'tags'],
    // Required skills live in project_skills: set them through POST/PUT /api/projects/:id/skills, or on create
    projects: ['name', 'summary', 'owner_team_id', 'status'],
}

function editable(table, body) {
    const out = {}
    for (const f of EDITABLE[table]) {
        if (body[f] === undefined) continue
        let v = body[f]
        if (v === '' && f.endsWith('_id')) v = null
        if (f === 'tags') v = Array.isArray(v) ? v : []
        out[f] = v
    }
    return out
}

module.exports = { h, signToken, publicUser, OWNED_TABLES, canEdit, likePattern, listAll, getRow, insertRow, updateRow, EDITABLE, editable, inTransaction }
