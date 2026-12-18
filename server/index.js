require('dotenv').config()
const express = require('express')
const cors = require('cors')
const jwt = require('jsonwebtoken')
const { pool, initSchema, newId } = require('./db')

const JWT_SECRET = process.env.JWT_SECRET
if (!JWT_SECRET) {
    console.error('JWT_SECRET is not set')
    process.exit(1)
}

const PORT = process.env.PORT || 4000
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:5173'
// Users who sign in with one of these emails are made admins. Comma-separated, case-insensitive.
const ADMIN_EMAILS = new Set(
    (process.env.ADMIN_EMAIL || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
)
const isAdminEmail = email => ADMIN_EMAILS.has(String(email || '').toLowerCase())
const LEVEL_RANK = { beginner: 1, intermediate: 2, advanced: 3, expert: 4 }

// Columns that are safe to send to clients.
const USER_COLS = 'id, name, role, created_at, updated_at'
// Admin-only view of a user (GET /api/admin/users): adds the email address
const ADMIN_USER_COLS = `${USER_COLS}, email`

const app = express()
app.use(cors({ origin: FRONTEND_ORIGIN }))
app.use(express.json())

// Same origin check as before. This is not authentication: any client can set these headers.
function requireAppAccess(req, res, next) {
    const origin = (req.get('origin') || req.get('referer') || '')
    if (origin && origin.includes(FRONTEND_ORIGIN)) return next()
    if ((req.get('x-requested-with') || '').toLowerCase() === 'xmlhttprequest') return next()
    return res.status(403).json({ error: 'Forbidden: API accessible only via the web app' })
}
app.use('/api', requireAppAccess)

// ---------- helpers ----------

// Wraps async handlers so errors reach the error handler (Express 4 doesn't do this itself)
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

const TOKEN_TTL = '24h'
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

async function insertRow(table, data) {
    const cols = Object.keys(data)
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`
    const { rows } = await pool.query(sql, Object.values(data))
    return rows[0]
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
    projects: ['name', 'summary', 'owner_team_id', 'status', 'required_skills'],
}

function editable(table, body) {
    const out = {}
    for (const f of EDITABLE[table]) {
        if (body[f] === undefined) continue
        let v = body[f]
        if (v === '' && f.endsWith('_id')) v = null
        if (f === 'tags') v = Array.isArray(v) ? v : []
        if (f === 'required_skills') v = JSON.stringify(Array.isArray(v) ? v : [])
        out[f] = v
    }
    return out
}

async function requireAuth(req, res, next) {
    const [scheme, token] = (req.headers.authorization || '').split(' ')
    if (scheme !== 'Bearer' || !token) return res.status(401).json({ error: 'Missing token' })
    let payload
    try {
        // maxAge also rejects older tokens that were issued without an exp claim
        payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], maxAge: TOKEN_TTL })
    } catch {
        return res.status(401).json({ error: 'Invalid token' })
    }
    try {
        const { rows } = await pool.query(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [payload.id])
        if (!rows[0]) return res.status(401).json({ error: 'Invalid token user' })
        req.user = rows[0]
        next()
    } catch (err) {
        next(err)
    }
}

function getOne(table, label) {
    return h(async (req, res) => {
        const row = await getRow(table, req.params.id)
        if (!row) return res.status(404).json({ error: `${label} not found` })
        res.json(row)
    })
}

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

function updateRecord(table, label) {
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
        res.json(await updateRow(table, row.id, changes))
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

// Restricts a route to admins. Wraps a single handler or a handler chain from the helpers above:
//   app.post('/api/categories', ...requireAdmin(createRecord('categories')))
//   app.get('/api/teams/:id', requireAdmin(getOne('teams', 'Team')))
// requireAuth always runs first; a requireAuth already in the chain is dropped so it doesn't run twice.
function requireAdmin(handlers) {
    const rest = [handlers].flat().filter(fn => fn !== requireAuth)
    const adminOnly = (req, res, next) => {
        if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' })
        next()
    }
    return [requireAuth, adminOnly, ...rest]
}

// ---------- auth ----------

// GitHub SSO is the only way to sign in. Email/password login and registration have been removed.

app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(req.user)
})

// ---------- GitHub SSO ----------

const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET

app.post('/api/auth/github', h(async (req, res) => {
    const { code } = req.body
    if (!code) return res.status(400).json({ error: 'code required' })
    if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
        const missing = [!GITHUB_CLIENT_ID && 'GITHUB_CLIENT_ID', !GITHUB_CLIENT_SECRET && 'GITHUB_CLIENT_SECRET'].filter(Boolean)
        return res.status(500).json({
            error: 'GitHub login is not configured',
            stage: 'config',
            detail: `Missing on the API server: ${missing.join(', ')}`,
        })
    }

    // Node's fetch throws a bare "fetch failed" on network errors; the real reason is in err.cause
    const fetch = async (url, opts) => {
        try {
            return await globalThis.fetch(url, { ...opts, signal: AbortSignal.timeout(10000) })
        } catch (err) {
            const cause = err.cause?.code || err.cause?.message || err.name || err.message
            const e = new Error(`Could not reach ${new URL(url).host}: ${cause}`)
            e.githubNetwork = true
            throw e
        }
    }

    try {
        return await githubSignIn(req, res, code, fetch)
    } catch (err) {
        if (err.githubNetwork) {
            console.warn('GitHub request failed:', err.message)
            return res.status(502).json({ error: 'Could not contact GitHub', stage: 'network', detail: err.message })
        }
        if (PG_ERRORS[err.code] || process.env.NODE_ENV === 'production') throw err
        // Development only: surface the exception instead of a bare "Server error"
        console.error('GitHub sign-in error:', err)
        return res.status(500).json({ error: 'GitHub sign-in error', stage: 'server', detail: err.message })
    }
}))

async function githubSignIn(req, res, code, fetch) {
    // 1. Exchange the one-time code for a GitHub access token
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
            client_id: GITHUB_CLIENT_ID,
            client_secret: GITHUB_CLIENT_SECRET,
            code,
        }),
    })
    const tokenBody = await tokenRes.json().catch(() => ({}))
    // GitHub reports a bad code, redirect_uri or client secret as HTTP 200 with an `error` field
    if (!tokenRes.ok || !tokenBody.access_token) {
        const detail = tokenBody.error_description || tokenBody.error || `HTTP ${tokenRes.status}`
        console.warn('GitHub token exchange failed:', tokenRes.status, tokenBody.error, tokenBody.error_description)
        return res.status(401).json({
            error: 'GitHub login failed',
            stage: 'token_exchange',
            github_error: tokenBody.error || null,
            detail,
        })
    }
    const { access_token } = tokenBody

    const ghHeaders = {
        Authorization: `Bearer ${access_token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': '26-ralsp-skills', // GitHub requires a User-Agent
    }

    // Calls the GitHub API and keeps the status, so failures can be reported back
    const ghGet = async url => {
        const r = await fetch(url, { headers: ghHeaders })
        return { ok: r.ok, status: r.status, body: await r.json().catch(() => ({})) }
    }
    const ghFailure = (res, stage, r) => {
        console.warn(`GitHub ${stage} failed:`, r.status, r.body?.message)
        return res.status(502).json({
            error: `GitHub ${stage.replace('_', ' ')} failed`,
            stage,
            github_status: r.status,
            detail: r.body?.message || `HTTP ${r.status}`,
        })
    }

    // 2. Fetch the GitHub profile and emails
    const [profileRes, emailsRes] = await Promise.all([
        ghGet('https://api.github.com/user'),
        ghGet('https://api.github.com/user/emails'),
    ])
    if (!profileRes.ok || !profileRes.body.id) return ghFailure(res, 'profile_fetch', profileRes)
    // A 403/404 here usually means the user:email scope wasn't granted
    if (!emailsRes.ok || !Array.isArray(emailsRes.body)) return ghFailure(res, 'email_fetch', emailsRes)
    const profile = profileRes.body
    const emails = emailsRes.body

    const email = emails.find(e => e.primary && e.verified)?.email
    if (!email) {
        return res.status(400).json({
            error: 'GitHub account has no verified email',
            stage: 'email_check',
            detail: emails.length
                ? 'Your primary GitHub email is not verified. Verify it at github.com/settings/emails.'
                : 'GitHub returned no email addresses for this account.',
        })
    }

    const githubId = String(profile.id)

    // 3. Find the user by GitHub id, then by email (links an existing account), else create one
    let user = (await pool.query('SELECT * FROM users WHERE github_id = $1', [githubId])).rows[0]

    if (!user) {
        const byEmail = (await pool.query('SELECT * FROM users WHERE email = $1', [email])).rows[0]
        if (byEmail) {
            user = await updateRow('users', byEmail.id, { github_id: githubId })
        } else {
            user = await insertRow('users', {
                id: newId(),
                name: profile.name || profile.login,
                email,
                role: isAdminEmail(email) ? 'admin' : 'user',
                github_id: githubId,
            })
        }
    }

    // Promote existing users whose email is listed in ADMIN_EMAIL. Never demotes.
    if (user.role !== 'admin' && isAdminEmail(user.email)) {
        user = await updateRow('users', user.id, { role: 'admin' })
    }

    // 4. Issue the app's JWT
    res.json({ token: signToken(user), user: publicUser(user) })
}



// ---------- teams ----------

app.get('/api/teams', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT t.*, (SELECT COUNT(*) FROM user_teams ut WHERE ut.team_id = t.id)::int AS member_count
         FROM teams t ORDER BY t.created_at, t.id`
    )
    res.json(rows)
}))
app.get('/api/teams/:id', getOne('teams', 'Team'))
app.post('/api/teams', ...createRecord('teams'))
app.put('/api/teams/:id', ...updateRecord('teams', 'Team'))
app.delete('/api/teams/:id', ...deleteRecord('teams', 'Team'))

// ---------- team membership (user_teams) ----------

app.get('/api/teams/:id/members', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT ${USER_COLS.split(', ').map(c => 'u.' + c).join(', ')}
         FROM users u JOIN user_teams ut ON ut.user_id = u.id
         WHERE ut.team_id = $1 ORDER BY u.created_at, u.id`,
        [req.params.id]
    )
    res.json(rows)
}))

app.get('/api/users/:id/teams', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT t.* FROM teams t JOIN user_teams ut ON ut.team_id = t.id
         WHERE ut.user_id = $1 ORDER BY t.created_at, t.id`,
        [req.params.id]
    )
    res.json(rows)
}))

// Members can be added or removed by an admin, the team's owner (lead), or the user themselves.
function membershipHandler(action) {
    return [requireAuth, h(async (req, res) => {
        const team = await getRow('teams', req.params.id)
        if (!team) return res.status(404).json({ error: 'Team not found' })
        const userId = action === 'add' ? req.body.user_id : req.params.userId
        if (!userId) return res.status(400).json({ error: 'user_id required' })
        if (userId !== req.user.id && !canEdit(req.user, 'teams', team)) {
            return res.status(403).json({ error: 'Forbidden' })
        }
        if (action === 'add') {
            await pool.query(
                'INSERT INTO user_teams (user_id, team_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
                [userId, team.id]
            )
            return res.status(201).json({ user_id: userId, team_id: team.id })
        }
        const { rowCount } = await pool.query(
            'DELETE FROM user_teams WHERE user_id = $1 AND team_id = $2',
            [userId, team.id]
        )
        if (!rowCount) return res.status(404).json({ error: 'User is not a member of this team' })
        res.json({ ok: true })
    })]
}

// Team page data, for its members, its lead (the team's owner) and admins: members with their skills,
// the team's skills aggregated by level, and the projects the team owns.
// can_manage tells the client whether this user may edit the team and its membership.
app.get('/api/teams/:id/overview', requireAuth, h(async (req, res) => {
    const team = await getRow('teams', req.params.id)
    if (!team) return res.status(404).json({ error: 'Team not found' })
    const canManage = canEdit(req.user, 'teams', team)
    if (!canManage) {
        const { rowCount } = await pool.query(
            'SELECT 1 FROM user_teams WHERE team_id = $1 AND user_id = $2', [team.id, req.user.id])
        if (!rowCount) return res.status(403).json({ error: 'Only team members, the team lead or an admin can view this' })
    }

    const [membersRes, memberSkillsRes, skillsRes, projectsRes] = await Promise.all([
        pool.query(
            `SELECT ${USER_COLS.split(', ').map(c => 'u.' + c).join(', ')}
             FROM users u JOIN user_teams ut ON ut.user_id = u.id
             WHERE ut.team_id = $1 ORDER BY u.name, u.id`,
            [team.id]
        ),
        pool.query(
            `SELECT us.user_id, us.skill_id, s.name AS skill_name, us.level
             FROM user_skills us
             JOIN user_teams ut ON ut.user_id = us.user_id AND ut.team_id = $1
             JOIN skills s ON s.id = us.skill_id
             ORDER BY s.name`,
            [team.id]
        ),
        pool.query(
            `SELECT s.id AS skill_id, s.name, c.name AS category_name,
                    COUNT(*)::int AS members,
                    COUNT(*) FILTER (WHERE us.level = 'beginner')::int     AS beginner,
                    COUNT(*) FILTER (WHERE us.level = 'intermediate')::int AS intermediate,
                    COUNT(*) FILTER (WHERE us.level = 'advanced')::int     AS advanced,
                    COUNT(*) FILTER (WHERE us.level = 'expert')::int       AS expert
             FROM user_skills us
             JOIN user_teams ut ON ut.user_id = us.user_id AND ut.team_id = $1
             JOIN skills s ON s.id = us.skill_id
             LEFT JOIN categories c ON c.id = s.category_id
             GROUP BY s.id, s.name, c.name
             ORDER BY members DESC, s.name`,
            [team.id]
        ),
        pool.query('SELECT * FROM projects WHERE owner_team_id = $1 ORDER BY created_at, id', [team.id]),
    ])

    const skillsByUser = new Map()
    for (const r of memberSkillsRes.rows) {
        if (!skillsByUser.has(r.user_id)) skillsByUser.set(r.user_id, [])
        skillsByUser.get(r.user_id).push({ skill_id: r.skill_id, skill_name: r.skill_name, level: r.level })
    }

    // Names for every skill the projects require, including ones no member has
    const requiredIds = [...new Set(projectsRes.rows.flatMap(p => (p.required_skills || []).map(r => r.skill_id)))]
    const { rows: requiredSkills } = await pool.query('SELECT id, name FROM skills WHERE id = ANY($1)', [requiredIds])

    res.json({
        team,
        can_manage: canManage,
        members: membersRes.rows.map(u => ({ ...u, skills: skillsByUser.get(u.id) || [] })),
        skills: skillsRes.rows,
        projects: projectsRes.rows,
        skill_names: Object.fromEntries(requiredSkills.map(s => [s.id, s.name])),
    })
}))

app.post('/api/teams/:id/members', ...membershipHandler('add'))
app.delete('/api/teams/:id/members/:userId', ...membershipHandler('remove'))

// ---------- users ----------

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
app.get('/api/users', requireAuth, listUsers(USER_COLS))
app.get('/api/users/:id', requireAuth, getUser(USER_COLS))
app.get('/api/admin/users', ...requireAdmin(listUsers(ADMIN_USER_COLS)))
app.get('/api/admin/users/:id', ...requireAdmin(getUser(ADMIN_USER_COLS)))

app.post('/api/users', requireAuth, h(async (req, res) => {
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

app.put('/api/users/:id', requireAuth, h(async (req, res) => {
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

app.delete('/api/users/:id', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' })
    const { rowCount } = await pool.query('DELETE FROM users WHERE id = $1', [req.params.id])
    if (!rowCount) return res.status(404).json({ error: 'User not found' })
    res.json({ ok: true })
}))

// ---------- categories ----------

app.get('/api/categories', h(async (req, res) => res.json(await listAll('categories'))))
app.post('/api/categories', ...requireAdmin(createRecord('categories')))
app.delete('/api/categories/:id', ...deleteRecord('categories', 'Category'))

// ---------- skills ----------

app.get('/api/skills', h(async (req, res) => {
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

app.get('/api/skills/:id', getOne('skills', 'Skill'))
app.post('/api/skills', ...createRecord('skills'))
app.put('/api/skills/:id', ...updateRecord('skills', 'Skill'))
app.delete('/api/skills/:id', ...deleteRecord('skills', 'Skill'))

// ---------- projects ----------

app.get('/api/projects', h(async (req, res) => res.json(await listAll('projects'))))
app.get('/api/projects/:id', getOne('projects', 'Project'))
app.post('/api/projects', ...createRecord('projects'))
app.put('/api/projects/:id', ...updateRecord('projects', 'Project'))
app.delete('/api/projects/:id', ...deleteRecord('projects', 'Project'))

// Matching: score each user against a project's required skills
app.post('/api/projects/:id/match', h(async (req, res) => {
    const project = await getRow('projects', req.params.id)
    if (!project) return res.status(404).json({ error: 'Project not found' })

    const [skillsRes, usersRes, userSkillsRes] = await Promise.all([
        pool.query('SELECT id, name FROM skills'),
        pool.query(`SELECT ${USER_COLS} FROM users`),
        pool.query('SELECT user_id, skill_id, level FROM user_skills'),
    ])

    const skillName = Object.fromEntries(skillsRes.rows.map(s => [s.id, s.name]))
    const byUser = new Map()
    for (const us of userSkillsRes.rows) {
        if (!byUser.has(us.user_id)) byUser.set(us.user_id, [])
        byUser.get(us.user_id).push(us)
    }

    const matches = usersRes.rows.map(u => {
        const userSkills = byUser.get(u.id) || []
        let score = 0
        let matched = 0
        const matched_skills = []
        for (const need of project.required_skills || []) {
            const us = userSkills.find(s => s.skill_id === need.skill_id)
            if (!us) continue
            matched++
            matched_skills.push({
                skill_id: need.skill_id,
                skill_name: skillName[need.skill_id] || need.skill_id,
                min_level: need.min_level,
                user_level: us.level,
            })
            score += Math.max(0, (LEVEL_RANK[us.level] ?? 0) - (LEVEL_RANK[need.min_level] ?? 0) + 1)
        }
        return { user: publicUser(u), matched, score, matched_skills }
    })

    matches.sort((a, b) => b.score - a.score || b.matched - a.matched)
    res.json(matches.filter(m => m.score > 0))
}))

// ---------- user skills ----------

app.get('/api/users/:id/skills', h(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM user_skills WHERE user_id = $1', [req.params.id])
    res.json(rows)
}))

app.post('/api/users/:id/skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { skill_id, level } = req.body
    const entry = await insertRow('user_skills', { id: newId(), user_id: req.params.id, skill_id, level })
    res.json(entry)
}))

app.get('/api/user-skills', h(async (req, res) => {
    const { rows } = await pool.query(
        `SELECT * FROM user_skills
         WHERE ($1::text IS NULL OR user_id = $1)
           AND ($2::text IS NULL OR skill_id = $2)`,
        [req.query.user_id || null, req.query.skill_id || null]
    )
    res.json(rows)
}))

app.delete('/api/user-skills/:id', requireAuth, h(async (req, res) => {
    const entry = (await pool.query('SELECT * FROM user_skills WHERE id = $1', [req.params.id])).rows[0]
    if (!entry) return res.status(404).json({ error: 'User skill entry not found' })
    if (req.user.role !== 'admin' && entry.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    await pool.query('DELETE FROM user_skills WHERE id = $1', [entry.id])
    res.json({ ok: true })
}))

app.put('/api/user-skills/:id', requireAuth, h(async (req, res) => {
    const { level } = req.body
    if (!LEVEL_RANK[level]) return res.status(400).json({ error: 'Invalid level' })

    const entry = (await pool.query('SELECT * FROM user_skills WHERE id = $1', [req.params.id])).rows[0]
    if (!entry) return res.status(404).json({ error: 'User skill entry not found' })
    if (req.user.role !== 'admin' && entry.user_id !== req.user.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }

    const { rows } = await pool.query(
        'UPDATE user_skills SET level = $1 WHERE id = $2 RETURNING *',
        [level, entry.id]
    )
    res.json(rows[0])
}))

// ---------- ignored skills ----------

app.get('/api/users/:id/ignored-skills', h(async (req, res) => {
    const { rows } = await pool.query(
        'SELECT skill_id FROM user_ignored_skills WHERE user_id = $1',
        [req.params.id]
    )
    res.json(rows.map(r => r.skill_id))
}))

app.post('/api/users/:id/ignored-skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { skill_id } = req.body
    if (!skill_id) return res.status(400).json({ error: 'skill_id required' })
    await pool.query(
        'INSERT INTO user_ignored_skills (user_id, skill_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.params.id, skill_id]
    )
    res.status(201).json({ user_id: req.params.id, skill_id })
}))

app.delete('/api/users/:id/ignored-skills/:skillId', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    await pool.query(
        'DELETE FROM user_ignored_skills WHERE user_id = $1 AND skill_id = $2',
        [req.params.id, req.params.skillId]
    )
    res.json({ ok: true })
}))

app.delete('/api/users/:id/ignored-skills', requireAuth, h(async (req, res) => {
    if (req.user.role !== 'admin' && req.user.id !== req.params.id) {
        return res.status(403).json({ error: 'Forbidden' })
    }
    const { rowCount } = await pool.query(
        'DELETE FROM user_ignored_skills WHERE user_id = $1',
        [req.params.id]
    )
    res.json({ ok: true, restored: rowCount })
}))

// ---------- search ----------

app.get('/api/search', h(async (req, res) => {
    const q = likePattern(req.query.q || '')
    const searches = {
        users: async () => (await pool.query(
            // Name only: matching on email would let anyone probe for addresses
            `SELECT ${USER_COLS} FROM users WHERE name ILIKE $1`, [q])).rows,
        skills: async () => (await pool.query(
            `SELECT s.* FROM skills s
             LEFT JOIN categories c ON c.id = s.category_id
             WHERE s.name ILIKE $1 OR c.name ILIKE $1
                OR EXISTS (SELECT 1 FROM unnest(s.tags) AS t WHERE t ILIKE $1)`, [q])).rows,
        projects: async () => (await pool.query(
            'SELECT * FROM projects WHERE name ILIKE $1 OR summary ILIKE $1', [q])).rows,
        teams: async () => (await pool.query(
            'SELECT * FROM teams WHERE name ILIKE $1 OR description ILIKE $1', [q])).rows,
        categories: async () => (await pool.query(
            'SELECT * FROM categories WHERE name ILIKE $1', [q])).rows,
    }

    const type = req.query.type || 'all'
    if (type !== 'all') return res.json(searches[type] ? await searches[type]() : [])

    const out = {}
    for (const [key, fn] of Object.entries(searches)) out[key] = await fn()
    res.json(out)
}))

// ---------- errors & startup ----------

const PG_ERRORS = {
    '23505': [409, 'Already exists'],
    '23503': [400, 'Referenced record does not exist'],
    '23514': [400, 'Invalid value'],
    '23502': [400, 'Missing required field'],
}

app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' })
    const mapped = PG_ERRORS[err.code]
    if (mapped) return res.status(mapped[0]).json({ error: mapped[1] })
    console.error(err)
    res.status(500).json({ error: 'Server error' })
})

async function start() {
    await initSchema()
    app.listen(PORT, () => console.log('API listening on', PORT))
}

start().catch(err => {
    console.error('Startup failed:', err)
    process.exit(1)
})