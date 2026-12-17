#!/usr/bin/env node
// Smoke-tests authenticated access with a token from GitHub sign-in.
// Get a token by signing in through the web app and copying localStorage.token.
const axios = require('axios')

const BASE = process.env.API_BASE
const token = process.argv[2] || process.env.TOKEN

if (!token) {
  console.error('Usage: node test-auth.js <token>   OR set TOKEN env var')
  process.exit(1)
}

// The API rejects requests that don't look like they came from the web app
const headers = { Authorization: `Bearer ${token}`, 'X-Requested-With': 'XMLHttpRequest' }

async function run() {
  try {
    const me = await axios.get(`${BASE}/api/auth/me`, { headers })
    console.log('Token valid for user:', me.data.email)

    const res = await axios.post(`${BASE}/api/teams`, { name: 'Test Team from script', description: 'Created by test-auth' }, { headers })
    console.log('Protected POST /api/teams succeeded:', res.data.id)
    console.log('Test passed')
  } catch (err) {
    if (err.response) {
      console.error('Request failed:', err.response.status, err.response.data)
    } else {
      console.error('Error:', err.message)
    }
    process.exit(2)
  }
}

run()
