const { pool } = require('../../db')
const { h, inTransaction } = require('./helpers')
const { requireAdmin } = require('./middleware')
const { NAME_RULES, checkName } = require('./names')

// Shared work for the bulk-create endpoints (routes/bulk.js): finding existing records by name or email, checking
// names, and bulkCreate(), which checks every item before inserting them all in one transaction.

const BULK_MAX = 500

class BulkError extends Error {}
const fail = message => { throw new BulkError(message) }

// The key names are compared by, as in checkName: case-insensitive, whitespace collapsed, teams by slug
const nameSep = table => (NAME_RULES[table]?.uniqueBy === 'slug' ? '-' : ' ')
const nameKey = (table, name) => String(name ?? '').trim().replace(/\s+/g, nameSep(table)).toLowerCase()

async function findByName(table, name) {
    const { rows } = await pool.query(
        `SELECT * FROM ${table} WHERE lower(regexp_replace(btrim(name), '\\s+', $2, 'g')) = $1`,
        [nameKey(table, name), nameSep(table)]
    )
    return rows
}

// Cleans and checks a new record's name. seen (optional) catches the same name twice in one request.
async function bulkName(table, raw, seen) {
    const checked = await checkName(table, raw)
    if (checked.error) fail(checked.error)
    if (seen) {
        const key = nameKey(table, checked.name)
        if (seen.has(key)) fail(`"${checked.name}" appears more than once in this request`)
        seen.add(key)
    }
    return checked.name
}

// Finds one existing record by name
async function resolveName(table, label, name) {
    if (typeof name !== 'string' || !name.trim()) fail(`${label} name must be a non-empty string`)
    const rows = await findByName(table, name)
    if (!rows.length) fail(`${label} "${name}" not found`)
    if (rows.length > 1) fail(`${label} "${name}" matches more than one record`)
    return rows[0]
}

// Finds one existing user by email, case-insensitively. Users are created by signing in or POST /api/users.
async function resolveEmail(email) {
    if (typeof email !== 'string' || !email.trim()) fail('User email must be a non-empty string')
    const { rows } = await pool.query('SELECT id FROM users WHERE lower(email) = lower($1)', [email.trim()])
    if (!rows.length) fail(`No user with email "${email}"`)
    if (rows.length > 1) fail(`More than one user has email "${email}"`)
    return rows[0].id
}

const optionalText = (value, field) => {
    if (value === undefined || value === null) return null
    if (typeof value !== 'string') fail(`${field} must be a string`)
    return value
}

// key: the body field holding the array. prepare(item, ctx) checks one item and returns a function
// that inserts it with a transaction client and returns the created row.
function bulkCreate(key, prepare) {
    return requireAdmin(h(async (req, res) => {
        const items = req.body?.[key]
        if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: `${key} must be a non-empty array` })
        if (items.length > BULK_MAX) return res.status(400).json({ error: `At most ${BULK_MAX} ${key} per request` })

        // Check everything first. Nothing is written yet, so these reads can use the pool.
        const ctx = { user: req.user, seen: new Set() }
        const inserts = []
        const errors = []
        for (const [index, item] of items.entries()) {
            try {
                const isObject = item !== null && typeof item === 'object' && !Array.isArray(item)
                if (!isObject && !(key === 'categories' && typeof item === 'string')) fail('Each item must be an object')
                inserts.push(await prepare(item, ctx))
            } catch (err) {
                if (!(err instanceof BulkError)) throw err
                errors.push({ index, name: typeof item === 'string' ? item : item?.name ?? null, error: err.message })
            }
        }
        if (errors.length) {
            return res.status(400).json({ error: `${errors.length} of ${items.length} ${key} failed; nothing was created`, errors })
        }

        const created = await inTransaction(async db => {
            const rows = []
            for (const insert of inserts) rows.push(await insert(db))
            return rows
        })
        res.status(201).json({ created })
    }))
}

module.exports = { BulkError, fail, nameKey, findByName, bulkName, resolveName, resolveEmail, optionalText, bulkCreate }
