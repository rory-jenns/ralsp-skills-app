const express = require('express')
const { h } = require('../lib/helpers')
const { githubSignIn, missingGithubConfig } = require('../lib/github')
const { requireAuth } = require('../lib/middleware')
const { PG_ERRORS } = require('../lib/errors')

const router = express.Router()

// Sign-in: GitHub SSO is the only way in, then the API issues its own JWT

router.get('/api/auth/me', requireAuth, (req, res) => {
    res.json(req.user)
})

router.post('/api/auth/github', h(async (req, res) => {
    const { code } = req.body
    if (!code) return res.status(400).json({ error: 'code required' })
    const missing = missingGithubConfig()
    if (missing.length) {
        return res.status(500).json({
            error: 'GitHub login is not configured',
            stage: 'config',
            detail: `Missing on the API server: ${missing.join(', ')}`,
        })
    }

    try {
        const { status, body } = await githubSignIn(code)
        return res.status(status).json(body)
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

module.exports = router
