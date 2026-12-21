import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { teamPath } from '../teamNames'

const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
const STATUSES = ['planning', 'active', 'backlog', 'completed'] as const

type Team = { id: string; name: string; owner_id?: string | null }
type Skill = { id: string; name: string; category_id: string | null }
type Category = { id: string; name: string }
type Requirement = { skill_id: string; min_level: string }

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
    const [pickerOpen, setPickerOpen] = useState(true)
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set()) // category labels that are minimised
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
    const skillName = (id: string) => skills.find(s => s.id === id)?.name ?? id
    const chosen = new Set(requirements.map(r => r.skill_id))
    const available = skills.filter(s => !chosen.has(s.id))

    // Skills not yet required, grouped by category (uncategorised last), sorted by name
    const byName = (a: Skill, b: Skill) => a.name.localeCompare(b.name)
    const groups = [
        ...categories.map(c => ({ label: c.name, skills: available.filter(s => s.category_id === c.id).sort(byName) })),
        { label: 'Uncategorised', skills: available.filter(s => !categories.some(c => c.id === s.category_id)).sort(byName) },
    ].filter(g => g.skills.length > 0)

    // Only count visible categories: one whose skills were all added is no longer shown
    const anyCollapsed = groups.some(g => collapsed.has(g.label))
    const toggleCategory = (label: string) =>
        setCollapsed(prev => {
            const next = new Set(prev)
            if (next.has(label)) next.delete(label)
            else next.add(label)
            return next
        })

    // Local state only: nothing is saved until "Create project"
    const addRequirement = (skillId: string) =>
        setRequirements(rs => [...rs, { skill_id: skillId, min_level: 'beginner' }])
    const removeRequirement = (skillId: string) =>
        setRequirements(rs => rs.filter(r => r.skill_id !== skillId))
    const setLevel = (skillId: string, level: string) =>
        setRequirements(rs => rs.map(r => (r.skill_id === skillId ? { ...r, min_level: level } : r)))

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
        <div className="mx-auto max-w-3xl space-y-4">
            {team && (
                <Link to={teamPath(team.name)} className="text-sm text-blue-600 hover:underline">← {team.name}</Link>
            )}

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

                <fieldset className="space-y-3">
                    <legend className={label}>Required skills</legend>
                    <p className="text-xs text-slate-500">
                        Click an available skill to require it, then slide to set the minimum level. Click a required skill to send it back.
                    </p>

                    <div className="rounded border border-slate-200 bg-slate-50">
                        <div className="flex items-center gap-2 px-3 py-2">
                            <button
                                type="button"
                                onClick={() => setPickerOpen(o => !o)}
                                aria-expanded={pickerOpen}
                                aria-controls="skill-picker"
                                className="flex flex-1 items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700"
                            >
                                <Chevron open={pickerOpen} />
                                Available skills
                                <span className="font-normal normal-case tracking-normal text-slate-400">({available.length})</span>
                            </button>
                            {pickerOpen && groups.length > 1 && (
                                // Expand or collapse every category at once
                                <button
                                    type="button"
                                    onClick={() => setCollapsed(anyCollapsed ? new Set() : new Set(groups.map(g => g.label)))}
                                    className="text-xs text-blue-600 hover:underline"
                                >
                                    {anyCollapsed ? 'Expand all' : 'Collapse all'}
                                </button>
                            )}
                        </div>
                        {pickerOpen && (
                            <div id="skill-picker" className="border-t border-slate-200 p-3">
                                {skills.length === 0 ? (
                                    <p className="text-sm text-slate-400">No skills exist yet.</p>
                                ) : groups.length === 0 ? (
                                    <p className="text-sm text-slate-400">Every skill has been added.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {groups.map(g => {
                                            const open = !collapsed.has(g.label)
                                            const id = `skill-group-${g.label.replace(/\W+/g, '-')}`
                                            return (
                                                <div key={g.label}>
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleCategory(g.label)}
                                                        aria-expanded={open}
                                                        aria-controls={id}
                                                        className="flex items-center gap-1.5 py-1 text-sm font-medium text-slate-700 hover:text-slate-900"
                                                    >
                                                        <Chevron open={open} />
                                                        {g.label}
                                                        <span className="font-normal text-slate-400">({g.skills.length})</span>
                                                    </button>
                                                    {open && (
                                                        <div id={id} className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                                                            {g.skills.map(sk => (
                                                                <button
                                                                    key={sk.id}
                                                                    type="button"
                                                                    onClick={() => addRequirement(sk.id)}
                                                                    title={`Require ${sk.name}`}
                                                                    className="truncate rounded border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                                                                >
                                                                    <span aria-hidden="true" className="mr-1 text-slate-400">+</span>
                                                                    {sk.name}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {requirements.length === 0 ? (
                        <p className="rounded border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">
                            No skills required yet.
                        </p>
                    ) : (
                        <ul className="divide-y divide-slate-200 rounded border border-slate-200">
                            {requirements.map(r => {
                                const levelIndex = Math.max(0, LEVELS.indexOf(r.min_level as typeof LEVELS[number]))
                                return (
                                    <li key={r.skill_id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:gap-4">
                                        <button
                                            type="button"
                                            onClick={() => removeRequirement(r.skill_id)}
                                            title="Click to remove"
                                            aria-label={`Remove ${skillName(r.skill_id)}`}
                                            className="group flex items-center gap-1.5 self-start rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800 hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:w-48 sm:shrink-0 sm:self-auto"
                                        >
                                            <span className="truncate">{skillName(r.skill_id)}</span>
                                            <span aria-hidden="true" className="ml-auto opacity-50 group-hover:opacity-100">×</span>
                                        </button>
                                        <div className="w-full sm:flex-1">
                                        <LevelSlider
                                            value={levelIndex}
                                            onChange={i => setLevel(r.skill_id, LEVELS[i])}
                                            label={`Minimum level for ${skillName(r.skill_id)}`}
                                        />
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </fieldset>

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

function Chevron({ open }: { open: boolean }) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"
            className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}>
            <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
        </svg>
    )
}

// A thick, discrete slider with the level names inside the bar. Click or drag anywhere on it,
// or use the arrow keys / Home / End. The bar fills up to and including the chosen level.
function LevelSlider({ value, onChange, label }: { value: number; onChange: (index: number) => void; label: string }) {
    const last = LEVELS.length - 1

    const indexAt = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const i = Math.floor(((e.clientX - rect.left) / rect.width) * LEVELS.length)
        return Math.min(last, Math.max(0, i))
    }
    const pick = (i: number) => {
        if (i !== value) onChange(i)
    }

    const onKeyDown = (e: React.KeyboardEvent) => {
        const next =
            e.key === 'ArrowRight' || e.key === 'ArrowUp' ? value + 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? value - 1
                    : e.key === 'Home' ? 0
                        : e.key === 'End' ? last
                            : null
        if (next === null) return
        e.preventDefault()
        pick(Math.min(last, Math.max(0, next)))
    }

    return (
        <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={value}
            aria-valuetext={LEVELS[value]}
            onKeyDown={onKeyDown}
            onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId)
                pick(indexAt(e))
            }}
            onPointerMove={e => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(indexAt(e))
            }}
            // pan-y: horizontal drags move the slider, vertical swipes still scroll the page
            style={{ touchAction: 'pan-y' }}
            className="relative flex h-11 w-full shrink-0 cursor-pointer select-none overflow-hidden rounded-full border border-slate-300 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
            <div
                aria-hidden="true"
                className="absolute inset-y-0 left-0 rounded-full bg-blue-600 transition-[width] duration-150"
                style={{ width: `${((value + 1) / LEVELS.length) * 100}%` }}
            />
            {LEVELS.map((l, i) => (
                <span
                    key={l}
                    aria-hidden="true"
                    className={`relative z-10 flex flex-1 items-center justify-center text-xs capitalize transition-colors sm:text-sm ${i <= value ? 'text-white' : 'text-slate-500'} ${i === value ? 'font-semibold' : ''} ${i === 0 ? '' : i <= value ? 'border-l border-white/30' : 'border-l border-slate-300'}`}
                >
                    {l}
                </span>
            ))}
        </div>
    )
}
