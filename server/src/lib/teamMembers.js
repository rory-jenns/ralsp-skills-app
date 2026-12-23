const { inTransaction } = require('./helpers')

// Adding team members by email, for a team's lead or an admin (routes/teams.js checks who may call it).
// Emails are matched case-insensitively against users' stored emails; nothing is created for unknown ones.
// Note: what comes back tells the caller which emails belong to an account. Only a team's lead or an admin can
// call it, but anyone can create a team and become its lead, so keep the batch limit modest.

const MAX_EMAILS = 200

// Checks the request's list: an array of 1..MAX_EMAILS strings. Returns { emails } (trimmed, de-duplicated
// ignoring case, in first-seen order) or { error }.
function checkEmails(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return { error: 'emails must be a non-empty array' }
    if (raw.length > MAX_EMAILS) return { error: `At most ${MAX_EMAILS} emails per request` }
    const seen = new Set()
    const emails = []
    for (const value of raw) {
        if (typeof value !== 'string' || !value.trim()) return { error: 'Each email must be a non-empty string' }
        const email = value.trim()
        if (seen.has(email.toLowerCase())) continue
        seen.add(email.toLowerCase())
        emails.push(email)
    }
    return { emails }
}

// Adds the users with these emails to the team in one transaction.
// Returns { added: [{ id, name }], already: [{ id, name }], not_found: [email] }. No user's stored email is returned.
async function addMembersByEmail(teamId, emails) {
    return inTransaction(async db => {
        const { rows: users } = await db.query(
            `SELECT u.id, u.name, lower(u.email) AS key,
                    EXISTS (SELECT 1 FROM user_teams ut WHERE ut.user_id = u.id AND ut.team_id = $2) AS is_member
             FROM users u WHERE lower(u.email) = ANY($1::text[])`,
            [emails.map(e => e.toLowerCase()), teamId]
        )
        const byKey = new Map(users.map(u => [u.key, u]))
        const added = []
        const already = []
        const notFound = []
        const done = new Set() // one user can't be added twice, even if two emails somehow match them
        for (const email of emails) {
            const user = byKey.get(email.toLowerCase())
            if (!user) {
                notFound.push(email)
                continue
            }
            if (done.has(user.id)) continue
            done.add(user.id)
            if (user.is_member) {
                already.push({ id: user.id, name: user.name })
                continue
            }
            await db.query('INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, teamId])
            added.push({ id: user.id, name: user.name })
        }
        return { added, already, not_found: notFound }
    })
}

module.exports = { MAX_EMAILS, checkEmails, addMembersByEmail }
