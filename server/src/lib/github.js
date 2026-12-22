const { pool, newId } = require('../../db')
const { isAdminEmail } = require('./config')
const { signToken, publicUser, insertRow, updateRow } = require('./helpers')

// GitHub sign-in: exchange the OAuth code, fetch the profile and verified email, then find, link or create the
// user and issue the app's JWT. Returns { status, body } for the route to send; network failures throw an error
// with githubNetwork set.

const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET

// The names of the GitHub settings missing on this server (empty when sign-in is configured)
const missingGithubConfig = () =>
    [!GITHUB_CLIENT_ID && 'GITHUB_CLIENT_ID', !GITHUB_CLIENT_SECRET && 'GITHUB_CLIENT_SECRET'].filter(Boolean)

// Node's fetch throws a bare "fetch failed" on network errors; the real reason is in err.cause
const githubFetch = async (url, opts) => {
    try {
        return await globalThis.fetch(url, { ...opts, signal: AbortSignal.timeout(10000) })
    } catch (err) {
        const cause = err.cause?.code || err.cause?.message || err.name || err.message
        const e = new Error(`Could not reach ${new URL(url).host}: ${cause}`)
        e.githubNetwork = true
        throw e
    }
}

async function githubSignIn(code, fetch = githubFetch) {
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
        return {
            status: 401,
            body: { error: 'GitHub login failed', stage: 'token_exchange', github_error: tokenBody.error || null, detail },
        }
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
    const ghFailure = (stage, r) => {
        console.warn(`GitHub ${stage} failed:`, r.status, r.body?.message)
        return {
            status: 502,
            body: {
                error: `GitHub ${stage.replace('_', ' ')} failed`,
                stage,
                github_status: r.status,
                detail: r.body?.message || `HTTP ${r.status}`,
            },
        }
    }

    // 2. Fetch the GitHub profile and emails
    const [profileRes, emailsRes] = await Promise.all([
        ghGet('https://api.github.com/user'),
        ghGet('https://api.github.com/user/emails'),
    ])
    if (!profileRes.ok || !profileRes.body.id) return ghFailure('profile_fetch', profileRes)
    // A 403/404 here usually means the user:email scope wasn't granted
    if (!emailsRes.ok || !Array.isArray(emailsRes.body)) return ghFailure('email_fetch', emailsRes)
    const profile = profileRes.body
    const emails = emailsRes.body

    const email = emails.find(e => e.primary && e.verified)?.email
    if (!email) {
        return {
            status: 400,
            body: {
                error: 'GitHub account has no verified email',
                stage: 'email_check',
                detail: emails.length
                    ? 'Your primary GitHub email is not verified. Verify it at github.com/settings/emails.'
                    : 'GitHub returned no email addresses for this account.',
            },
        }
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
    return { status: 200, body: { token: signToken(user), user: publicUser(user) } }
}

module.exports = { githubSignIn, missingGithubConfig }
