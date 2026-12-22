const express = require('express')
const { pool, newId } = require('../db')
const { isAdminEmail } = require('./config')
const { h, signToken, publicUser, insertRow, updateRow } = require('./helpers')
const { requireAuth } = require('./middleware')
const { PG_ERRORS } = require('./errors')

const router = express.Router()

// Sign-in: GitHub SSO is the only way in, then the API issues its own JWT

router.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(req.user)
})

const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET

router.post('/api/auth/github', h(async (req, res) => {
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

module.exports = router
