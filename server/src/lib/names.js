const { pool } = require('../../db')

// Extra rules for the name column, per table. Team pages are addressed by name: /my-team/<slug>,
// where the slug is the name with spaces replaced by hyphens (see src/teamNames.ts, which mirrors this).
const NAME_RULES = {
    teams: {
        // Whitelist: ASCII letters and digits, single spaces, and a few common punctuation marks.
        // No slashes, backslashes, % or # (they break URLs), and nothing more exotic.
        allowed: /^[A-Za-z0-9 ,.\-_=+&'?!():]+$/,
        allowedText: "letters, numbers, spaces and , . - _ = + & ' ? ! ( ) :",
        maxLength: 80,
        // Slugs that clash with page routes: /my-team/create is the new-team form
        reserved: new Set(['create']),
        // Unique by slug, so "My Team" and "my-team" can't both exist (they'd share a URL)
        uniqueBy: 'slug',
    },
    skills: {
        // Stored as typed, but "Python" and "python" can't both exist
        uniqueBy: 'name',
    },
    categories: {
        // As for skills. Bulk skill creation also finds categories by name, so names must not clash.
        uniqueBy: 'name',
    },
}
const nameSlug = name => name.replace(/\s+/g, '-')

// Cleans and checks a name for a create or update.
// Returns { name } (the cleaned name) on success, or { status, error }.
async function checkName(table, raw, exceptId = null) {
    const rules = NAME_RULES[table]
    // Trim, and collapse runs of whitespace (including tabs and newlines) to one space
    const name = String(raw ?? '').trim().replace(/\s+/g, ' ')
    if (!name) return { status: 400, error: 'name is required' }
    if (!rules) return { name }

    if (rules.maxLength && name.length > rules.maxLength) {
        return { status: 400, error: `Name must be at most ${rules.maxLength} characters` }
    }
    if (rules.allowed) {
        if (!rules.allowed.test(name)) return { status: 400, error: `Name may only contain ${rules.allowedText}` }
        if (!/[A-Za-z0-9]/.test(name)) return { status: 400, error: 'Name must contain at least one letter or number' }
    }
    if (rules.reserved?.has(nameSlug(name).toLowerCase())) return { status: 400, error: `"${name}" is a reserved name` }

    if (rules.uniqueBy) {
        // Compare case-insensitively, with whitespace collapsed; by slug, spaces also match hyphens
        const sep = rules.uniqueBy === 'slug' ? '-' : ' '
        const key = name.replace(/ /g, sep).toLowerCase()
        const { rows } = await pool.query(
            `SELECT name FROM ${table}
             WHERE lower(regexp_replace(btrim(name), '\\s+', $3, 'g')) = $1 AND ($2::text IS NULL OR id <> $2)
             LIMIT 1`,
            [key, exceptId, sep]
        )
        if (rows.length) {
            const existing = rows[0].name
            const note = existing === name ? ''
                : existing.toLowerCase() === name.toLowerCase() ? ` (as "${existing}")`
                    : ` ("${existing}" has the same address)`
            return { status: 409, error: `A record named "${name}" already exists${note}` }
        }
    }
    return { name }
}

module.exports = { NAME_RULES, nameSlug, checkName }
