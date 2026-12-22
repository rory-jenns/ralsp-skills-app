// Settings read from the environment, and constants shared across the API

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

const TOKEN_TTL = '24h'

module.exports = { JWT_SECRET, PORT, FRONTEND_ORIGIN, isAdminEmail, LEVEL_RANK, USER_COLS, ADMIN_USER_COLS, TOKEN_TTL }
