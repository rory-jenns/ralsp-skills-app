import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import CsvImport, { type CsvRow, type ImportResult } from '../components/CsvImport'
import SkillRequirementsPicker, { type Category, type Requirement, type Skill } from '../components/SkillRequirementsPicker'
import { LEVELS } from '../levels'
import { teamPath, teamSlug } from '../teamNames'

const STATUSES = ['planning', 'active', 'backlog', 'completed'] as const

type Team = { id: string; name: string; owner_id?: string | null }

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const input = 'w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm'
const label = 'block text-sm font-medium text-slate-700'
const button = 'rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50'

// Form to create a project. /project/create?team=<team id> preselects the owning team.
export default function ProjectCreate() {
    const auth = useAuth()
    const navigate = useNavigate()
    const [params] = useSearchParams()

    const [teams, setTeams] = useState<Team[]>([])
    const [skills, setSkills] = useState<Skill[]>([])
    const [categories, setCategories] = useState<Category[]>([])
    const [error, setError] = useState<string | null>(null)

    const [name, setName] = useState('')
    const [summary, setSummary] = useState('')
    const [status, setStatus] = useState<string>('planning')
    const [teamId, setTeamId] = useState(params.get('team') ?? '')
    const [requirements, setRequirements] = useState<Requirement[]>([])
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        const userId = auth.user?.id
        if (!userId) return
        Promise.all([
            axios.get('/api/teams'),
            axios.get(`/api/users/${userId}/teams`),
            axios.get('/api/skills'),
            axios.get('/api/categories'),
        ])
            .then(([all, mine, skillsRes, categoriesRes]) => {
                // Offer the teams the user leads or belongs to (admins: every team)
                const memberOf = new Set((mine.data as Team[]).map(t => t.id))
                const isAdmin = auth.user?.role === 'admin'
                setTeams(
                    (all.data as Team[])
                        .filter(t => isAdmin || t.owner_id === userId || memberOf.has(t.id))
                        .sort((a, b) => a.name.localeCompare(b.name))
                )
                setSkills(skillsRes.data)
                setCategories(categoriesRes.data)
            })
            .catch(() => setError('Failed to load teams and skills.'))
    }, [auth.user?.id, auth.user?.role])

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to create a project.
            </div>
        )
    }

    const team = teams.find(t => t.id === teamId)
    // Fills the form from pasted CSV (the columns of server/db_bootstrap/projects.csv and project_skills.csv).
    // Project fields come from the first row; every row may add a required skill. Whatever doesn't match
    // (a team you're not in, an unknown skill or level) becomes a warning and the rest is still filled.
    const importProject = (rows: CsvRow[]): ImportResult => {
        const columns = Object.keys(rows[0])
        if (!columns.includes('name') && !columns.includes('skill')) {
            return { error: 'The CSV needs a "name" column, a "skill" column, or both.' }
        }
        const names = [...new Set(rows.map(r => r.name).filter(Boolean))]
        if (names.length > 1) return { error: `Found ${names.length} project names (${names.join(', ')}); paste one project at a time.` }
        const first = rows[0]
        const warnings: string[] = []

        if (names[0]) setName(names[0])
        if ('summary' in first) setSummary(first.summary)
        if (first.status) {
            const s = first.status.toLowerCase()
            if ((STATUSES as readonly string[]).includes(s)) setStatus(s)
            else warnings.push(`Status "${first.status}" isn't one of ${STATUSES.join(', ')}; kept "${status}".`)
        }
        if (first.team) {
            const match = teams.find(t => teamSlug(t.name).toLowerCase() === teamSlug(first.team).toLowerCase())
            if (match) setTeamId(match.id)
            else warnings.push(`Team "${first.team}" isn't one of your teams; choose a team below.`)
        }

        if (columns.includes('skill')) {
            const key = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()
            const byName = new Map(skills.map(s => [key(s.name), s]))
            const next = new Map<string, Requirement>()
            const unknown: string[] = []
            for (const r of rows.filter(r => r.skill)) {
                const skill = byName.get(key(r.skill))
                if (!skill) { unknown.push(r.skill); continue }
                let level = (r.min_level || 'beginner').toLowerCase()
                if (!(LEVELS as readonly string[]).includes(level)) {
                    warnings.push(`Level "${r.min_level}" for ${skill.name} isn't one of ${LEVELS.join(', ')}; used beginner.`)
                    level = 'beginner'
                }
                next.set(skill.id, { skill_id: skill.id, min_level: level })
            }
            if (unknown.length) warnings.push(`Skill(s) not found, so left out: ${unknown.join(', ')}. Create them on the Skills page first.`)
            setRequirements([...next.values()])
        }
        return { warnings }
    }

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)
        setSaving(true)
        try {
            const res = await axios.post('/api/projects', {
                name: name.trim(),
                summary: summary.trim(),
                status,
                owner_team_id: teamId,
                required_skills: requirements,
            })
            const message = { text: `Project “${res.data.name}” created.`, type: 'success' }
            navigate(team ? teamPath(team.name) : '/my-team', { state: { message } })
        } catch (err) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            setError((err as any)?.response?.data?.error || 'Failed to create the project.')
            setSaving(false)
        }
    }

    return (
        <div className="mx-auto max-w-3xl space-y-4 lg:max-w-none">
            {team && (
                <Link to={teamPath(team.name)} className="text-sm text-blue-600 hover:underline">← {team.name}</Link>
            )}

            <CsvImport
                title="Import a project from CSV"
                example={[
                    'name,summary,status,team,skill,min_level',
                    'Aurora Imager,Wide-field auroral imager,active,Optical Instruments,Optical design,advanced',
                    ',,,,Python,beginner',
                ].join('\n')}
                help={<>
                    Paste CSV with a header row. Columns: <code>name</code>, <code>summary</code>, <code>status</code>,{' '}
                    <code>team</code>, <code>skill</code> and <code>min_level</code>; any can be left out. The project’s details
                    come from the first row, and each row can add one required skill. Importing replaces the required skills.
                </>}
                onImport={importProject}
            />

            <form onSubmit={submit} className={`${card} space-y-5 p-6`}>
                <div>
                    <h2 className="text-2xl font-bold">Create a project</h2>
                    <p className="text-slate-600">Describe the project and the skills it needs.</p>
                </div>

                <Alert type="error" message={error} />

                <label className={label}>
                    Name
                    <input value={name} onChange={e => setName(e.target.value)} required className={`${input} mt-1`} />
                </label>

                <label className={label}>
                    Summary
                    <textarea value={summary} onChange={e => setSummary(e.target.value)} rows={3} className={`${input} mt-1`} />
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                    <label className={label}>
                        Team
                        <select value={teamId} onChange={e => setTeamId(e.target.value)} className={`${input} mt-1`}>
                            <option value="">No team</option>
                            {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                    </label>
                    <label className={label}>
                        Status
                        <select value={status} onChange={e => setStatus(e.target.value)} className={`${input} mt-1`}>
                            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </label>
                </div>

                <SkillRequirementsPicker
                    skills={skills}
                    categories={categories}
                    requirements={requirements}
                    onChange={setRequirements}
                />

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                    <button
                        type="button"
                        onClick={() => navigate(-1)}
                        className="rounded px-4 py-2 text-sm text-slate-600 hover:bg-slate-100"
                    >
                        Cancel
                    </button>
                    <button type="submit" disabled={saving || !name.trim()} className={button}>
                        {saving ? 'Creating…' : 'Create project'}
                    </button>
                </div>
            </form>
        </div>
    )
}
