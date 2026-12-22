#!/usr/bin/env node
// Seeds the database from the CSV files in this folder through the admin bulk endpoints. See README.md.
//
//   API_TOKEN=<admin token> node db_bootstrap/seed.js [--only categories,skills] [--dry-run]
//
// API_URL defaults to http://localhost:8080 (the Docker dev server). Rows that already exist are skipped,
// so it is safe to run again. Each dataset is one all-or-nothing request; the run stops at the first failure.
const fs = require('fs')
const path = require('path')
const { parseArgs } = require('util')
const { parse } = require('csv-parse/sync')

const DATASETS = ['categories', 'skills', 'teams', 'projects', 'user-skills'] // in dependency order
const PLACEHOLDER = /^EMAIL_\d+@DOMAIN$/i

// Same matching as the API: names ignore case and extra spaces, teams also treat spaces and hyphens alike
const nameKey = s => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const teamKey = s => nameKey(s).replace(/ /g, '-')
const blank = v => (v === '' ? undefined : v) // empty optional cells are left out

// Rows of a CSV file as objects keyed by its header, each with `line` for error messages
function readCsv(file, { optional = false } = {}) {
    const full = path.join(__dirname, file)
    if (optional && !fs.existsSync(full)) return []
    return parse(fs.readFileSync(full), { columns: true, trim: true, skip_empty_lines: true, bom: true, info: true })
        .map(({ record, info }) => ({ ...record, line: info.lines }))
}

function groupBy(rows, key) {
    const map = new Map()
    for (const r of rows) map.set(key(r), [...(map.get(key(r)) || []), r])
    return map
}

// Per dataset: the CSV rows, a key to spot rows that already exist, and the request item for a row
const DEFINITIONS = {
    categories: {
        rows: () => readCsv('categories.csv'),
        key: r => nameKey(r.name),
        existing: data => data.categories.map(c => nameKey(c.name)),
        item: r => ({ name: r.name }),
    },
    skills: {
        rows: () => readCsv('skills.csv'),
        key: r => nameKey(r.name),
        existing: data => data.skills.map(s => nameKey(s.name)),
        item: r => ({ name: r.name, category: blank(r.category), tags: (r.tags || '').split(';').map(t => t.trim()).filter(Boolean) }),
    },
    teams: {
        rows: () => {
            const members = groupBy(readCsv('team_members.csv', { optional: true }), m => teamKey(m.team))
            return readCsv('teams.csv').map(t => ({ ...t, members: (members.get(teamKey(t.name)) || []).map(m => m.email) }))
        },
        key: r => teamKey(r.name),
        existing: data => data.teams.map(t => teamKey(t.name)),
        item: r => ({ name: r.name, description: blank(r.description), lead: blank(r.lead), members: r.members }),
    },
    projects: {
        rows: () => {
            const needs = groupBy(readCsv('project_skills.csv', { optional: true }), n => nameKey(n.project))
            return readCsv('projects.csv').map(p => ({
                ...p,
                required_skills: (needs.get(nameKey(p.name)) || []).map(n => ({ skill: n.skill, min_level: n.min_level })),
            }))
        },
        key: r => nameKey(r.name),
        existing: data => data.projects.map(p => nameKey(p.name)),
        item: r => ({ name: r.name, summary: blank(r.summary), status: blank(r.status), team: blank(r.team), owner: blank(r.owner), required_skills: r.required_skills }),
    },
    'user-skills': {
        rows: () => readCsv('user_skills.csv'),
        key: r => `${r.email.toLowerCase()} ${nameKey(r.skill)}`,
        existing: data => data.userSkills,
        item: r => ({ email: r.email, skill: r.skill, level: r.level }),
    },
}

// Every email a request would send, for the placeholder check
const emailsOf = item => [item.lead, item.owner, item.email, ...(item.members || [])].filter(Boolean)

async function main() {
    const { values } = parseArgs({ options: { only: { type: 'string' }, 'dry-run': { type: 'boolean' } } })
    const dryRun = Boolean(values['dry-run'])
    const chosen = values.only ? values.only.split(',').map(s => s.trim()) : DATASETS
    const unknown = chosen.filter(d => !DATASETS.includes(d))
    if (unknown.length) throw new Error(`Unknown dataset(s) ${unknown.join(', ')}; choose from ${DATASETS.join(', ')}`)
    const datasets = DATASETS.filter(d => chosen.includes(d))

    const baseUrl = (process.env.API_URL || 'http://localhost:8080').replace(/\/+$/, '')
    const token = process.env.API_TOKEN
    if (!token && !dryRun) throw new Error('Set API_TOKEN to an admin\'s login token, or use --dry-run')

    const api = async (method, apiPath, body) => {
        const res = await fetch(baseUrl + apiPath, {
            method,
            headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: body && JSON.stringify(body),
        })
        const data = await res.json().catch(() => ({}))
        if (method === 'GET' && !res.ok) throw new Error(`GET ${apiPath} failed (${res.status}): ${data.error || res.statusText}`)
        return { status: res.status, data }
    }

    // What the API already has. A dry run doesn't ask, so it shows every row.
    const data = { categories: [], skills: [], teams: [], projects: [], userSkills: [] }
    if (!dryRun) {
        for (const name of ['categories', 'skills', 'teams', 'projects']) data[name] = (await api('GET', `/api/${name}`)).data
        if (datasets.includes('user-skills')) {
            const [users, userSkills] = await Promise.all([api('GET', '/api/admin/users'), api('GET', '/api/user-skills')])
            const email = new Map(users.data.map(u => [u.id, u.email.toLowerCase()]))
            const skill = new Map(data.skills.map(s => [s.id, nameKey(s.name)]))
            data.userSkills = userSkills.data.map(us => `${email.get(us.user_id)} ${skill.get(us.skill_id)}`)
        }
    }

    // Build every request before sending any, so a bad file or a placeholder stops the run up front
    const plans = datasets.map(name => {
        const def = DEFINITIONS[name]
        const have = new Set(def.existing(data))
        const rows = def.rows().filter(r => !have.has(def.key(r)))
        return { name, rows, items: rows.map(def.item), skipped: def.rows().length - rows.length }
    })
    const withPlaceholders = plans.filter(p => p.items.some(item => emailsOf(item).some(e => PLACEHOLDER.test(e)))).map(p => p.name)
    if (withPlaceholders.length) {
        const message = `${withPlaceholders.join(', ')} still use placeholder emails (EMAIL_nn@DOMAIN). Replace them with real users' emails, or leave them out with --only.`
        if (!dryRun) throw new Error(message)
        console.warn(`Warning: ${message}\n`)
    }

    for (const { name, rows, items, skipped } of plans) {
        const skippedNote = skipped ? `, ${skipped} already existed` : ''
        if (!items.length) {
            console.log(`${name}: nothing to send${skippedNote}`)
        } else if (dryRun) {
            console.log(`${name}: would send ${items.length}${skippedNote}\n${JSON.stringify(items, null, 2)}`)
        } else {
            const res = await api('POST', `/api/admin/bulk/${name}`, { [name.replace('-', '_')]: items })
            if (res.status !== 201) {
                console.error(`${name}: rejected (${res.status}): ${res.data.error}`)
                for (const e of res.data.errors || []) console.error(`    line ${rows[e.index].line}: ${e.error}`)
                process.exitCode = 1
                return
            }
            console.log(`${name}: created ${res.data.created.length}${skippedNote}`)
        }
    }
}

main().catch(err => {
    console.error(`Error: ${err.message}`)
    process.exitCode = 1
})
