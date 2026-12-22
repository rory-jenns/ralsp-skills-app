const jwt = require('jsonwebtoken')
const { pool } = require('../../db')
const { JWT_SECRET, FRONTEND_ORIGIN, USER_COLS, TOKEN_TTL } = require('./config')

// Same origin check as before. This is not authentication: any client can set these headers.
function requireAppAccess(req, res, next) {
    const origin = (req.get('origin') || req.get('referer') || '')
    if (origin && origin.includes(FRONTEND_ORIGIN)) return next()
    if ((req.get('x-requested-with') || '').toLowerCase() === 'xmlhttprequest') return next()
    return res.status(403).json({ error: 'Forbidden: API accessible only via the web app' })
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

module.exports = { requireAppAccess, requireAuth, requireAdmin }
