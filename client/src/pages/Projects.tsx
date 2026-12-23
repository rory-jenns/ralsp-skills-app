import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { useFlash } from '../flash'
import SkillSearch, { skillGroups } from '../components/SkillSearch'
import { LEVEL_CHIP, RANK, type Level } from '../levels'

type Requirement = { skill_id: string; min_level: Level }
type Project = {
    id: string
    name: string
    summary: string | null
    status: string | null
    owner_team_id: string | null
    owner_id: string | null
    updated_at: string
    required_skills: Requirement[]
}
type Team = { id: string; name: string; member_count: number }
type Skill = { id: string; name: string; category_id: string | null }
type Category = { id: string; name: string }

const STATUSES = ['planning', 'active', 'backlog', 'completed'] as const
const STATUS_CHIP: Record<string, string> = {
    planning: 'bg-sky-100 text-sky-800',
    active: 'bg-green-100 text-green-800',
    backlog: 'bg-amber-100 text-amber-800',
    completed: 'bg-slate-200 text-slate-700',
}

// How many required skills a project row shows before "+N more"
const TOP_SKILLS = 5
const headcount = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const field = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm'

// Every project with its basic details, in the style of /users: search by name or summary, filter by status,
// and add skills to find projects that require all of them. Public (owner names only when signed in, since
// the users API needs sign-in). Signed in, you can also filter by owner, and the text search matches owner names.
// Filters live in the URL: ?q=, ?status=a,b, ?skills=id,id and ?owner=id
export default function Projects() {
    const auth = useAuth()
    const [params, setParams] = useSearchParams()
    const [projects, setProjects] = useState<Project[] | null>(null)
    const [teams, setTeams] = useState<Team[]>([])
    const [skills, setSkills] = useState<Skill[]>([])
    const [categories, setCategories] = useState<Category[]>([])
    const [owners, setOwners] = useState<Map<string, string>>(new Map())
    const [error, setError] = useState<string | null>(null)
    const flash = useFlash()

    const query = params.get('q') ?? ''
    const statuses = new Set((params.get('status') || '').split(',').filter(Boolean))
    // Owner names come from /api/users, so the owner filter only applies when signed in
    const ownerId = auth.user ? params.get('owner') ?? '' : ''
    const skillIds = (params.get('skills') || '').split(',').filter(Boolean)

    useEffect(() => {
        Promise.all([axios.get('/api/projects'), axios.get('/api/teams'), axios.get('/api/skills'), axios.get('/api/categories')])
            .then(([p, t, s, c]) => {
                setProjects(p.data)
                setTeams(t.data)
                setSkills(s.data)
                setCategories(c.data)
            })
            .catch(() => setError('Failed to load projects.'))
    }, [])

    // Owner names need sign-in; without it the owner is just not shown
    useEffect(() => {
        if (!auth.user) return setOwners(new Map())
        axios.get('/api/users')
            .then(res => setOwners(new Map((res.data as { id: string; name: string | null }[]).map(u => [u.id, u.name || 'Unnamed user']))))
            .catch(() => setOwners(new Map()))
    }, [auth.user])

    const teamById = useMemo(() => new Map(teams.map(t => [t.id, t])), [teams])
    // Projects whose full skill list is showing (the rest show only their top skills)
    const [expanded, setExpanded] = useState<Set<string>>(new Set())
    const toggleExpanded = (id: string) =>
        setExpanded(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    const skillById = useMemo(() => new Map(skills.map(s => [s.id, s])), [skills])

    const setParam = (key: string, value: string) => {
        const next = new URLSearchParams(params)
        if (value) next.set(key, value)
        else next.delete(key)
        setParams(next, { replace: true })
    }
    const toggleStatus = (status: string) => {
        const next = new Set(statuses)
        if (next.has(status)) next.delete(status)
        else next.add(status)
        setParam('status', [...next].join(','))
    }

    // Ignore skills that no longer exist (e.g. from an old link)
    const activeSkills = skillIds.filter(id => skillById.has(id))
    const filtered = new Set(activeSkills)
    const q = query.trim().toLowerCase()

    const results = (projects ?? [])
        .filter(p => !q || p.name.toLowerCase().includes(q) || (p.summary || '').toLowerCase().includes(q) ||
            (p.owner_id ? owners.get(p.owner_id) ?? '' : '').toLowerCase().includes(q))
        .filter(p => !ownerId || p.owner_id === ownerId)
        .filter(p => statuses.size === 0 || statuses.has(p.status || ''))
        .filter(p => activeSkills.every(id => p.required_skills.some(r => r.skill_id === id)))
        .sort((a, b) => a.name.localeCompare(b.name))

    const groups = skillGroups(skills.filter(s => !filtered.has(s.id)), categories)
    const searching = q !== '' || statuses.size > 0 || activeSkills.length > 0 || ownerId !== ''
    // Owner choices: people who own at least one project, by name, with you first
    const ownerChoices = [...new Set((projects ?? []).map(p => p.owner_id).filter((id): id is string => !!id && owners.has(id)))]
        .map(id => ({ id, name: owners.get(id)! }))
        .sort((a, b) => Number(b.id === auth.user?.id) - Number(a.id === auth.user?.id) || a.name.localeCompare(b.name))

    return (
        <div className="space-y-4">
            <div className={`${card} space-y-4 p-6`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h2 className="text-2xl font-bold">Projects</h2>
                        <p className="text-slate-600">
                            Search by name, summary{auth.user ? ' or owner' : ''}, filter by status{auth.user ? ' or owner' : ''}, or add skills to find projects that require all of them.
                        </p>
                    </div>
                    {auth.user && (
                        <Link to="/project/create" className="shrink-0 rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
                            New project
                        </Link>
                    )}
                </div>

                <div className="flex flex-col gap-3 md:flex-row">
                    <input
                        type="search"
                        value={query}
                        onChange={e => setParam('q', e.target.value)}
                        placeholder={auth.user ? 'Search by name, summary or owner' : 'Search by name or summary'}
                        aria-label={auth.user ? 'Search projects by name, summary or owner' : 'Search projects by name or summary'}
                        className={`${field} md:w-72`}
                    />
                    <SkillSearch groups={groups} onPick={id => setParam('skills', [...activeSkills, id].join(','))} />
                    {auth.user && (
                        <select
                            value={ownerId}
                            onChange={e => setParam('owner', e.target.value)}
                            aria-label="Filter by owner"
                            className={`${field} md:w-56`}
                        >
                            <option value="">Any owner</option>
                            {ownerChoices.map(o => (
                                <option key={o.id} value={o.id}>{o.id === auth.user?.id ? `Me (${o.name})` : o.name}</option>
                            ))}
                        </select>
                    )}
                    {searching && (
                        <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} className="text-sm text-slate-600 hover:underline md:ml-auto">
                            Clear search
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
                    <span className="text-sm text-slate-500">Status:</span>
                    {STATUSES.map(s => (
                        <button
                            key={s}
                            type="button"
                            aria-pressed={statuses.has(s)}
                            onClick={() => toggleStatus(s)}
                            className={`rounded-full px-3 py-1 text-sm capitalize ${statuses.has(s) ? `${STATUS_CHIP[s]} ring-1 ring-current` : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                        >
                            {s}
                        </button>
                    ))}
                </div>

                {activeSkills.length > 0 && (
                    <ul className="flex flex-wrap gap-2" aria-label="Skills searched for">
                        {activeSkills.map(id => {
                            const name = skillById.get(id)?.name ?? id
                            return (
                                <li key={id} className="flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-1 pl-3 pr-1 text-sm text-blue-900">
                                    <span className="font-medium">{name}</span>
                                    <button
                                        type="button"
                                        onClick={() => setParam('skills', activeSkills.filter(x => x !== id).join(','))}
                                        aria-label={`Stop searching for ${name}`}
                                        className="rounded-full px-2 text-blue-700 hover:bg-blue-100"
                                    >
                                        ×
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </div>

            <Alert type={flash?.type} message={flash?.text ?? null} />
            <Alert type="error" message={error} />
            {projects === null && !error && <p className="text-slate-500">Loading…</p>}

            {projects && (
                <section className={card}>
                    <h3 className="border-b border-slate-200 p-4 text-sm text-slate-600">
                        {results.length === projects.length
                            ? `${projects.length} project${projects.length === 1 ? '' : 's'}`
                            : `${results.length} of ${projects.length} projects match`}
                    </h3>
                    {results.length === 0 ? (
                        <p className="p-4 text-sm text-slate-500">{projects.length === 0 ? 'No projects yet.' : 'No projects match this search.'}</p>
                    ) : (
                        <ul className="divide-y divide-slate-200">
                            {results.map(p => {
                                // Searched-for skills first, then the rest by level (highest first) and name
                                const reqs = p.required_skills
                                    .map(r => ({ ...r, name: skillById.get(r.skill_id)?.name ?? 'Deleted skill' }))
                                    .sort((a, b) =>
                                        Number(filtered.has(b.skill_id)) - Number(filtered.has(a.skill_id)) ||
                                        (RANK[b.min_level] ?? 0) - (RANK[a.min_level] ?? 0) || a.name.localeCompare(b.name))
                                const team = p.owner_team_id ? teamById.get(p.owner_team_id) : null
                                // The 5 highest-level skills (searched-for skills always count as shown), the rest on click
                                const limit = Math.max(TOP_SKILLS, reqs.filter(r => filtered.has(r.skill_id)).length)
                                const isOpen = expanded.has(p.id)
                                const shown = isOpen ? reqs : reqs.slice(0, limit)
                                const hidden = reqs.length - limit
                                const owner = p.owner_id ? owners.get(p.owner_id) : null
                                return (
                                    <li key={p.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-start">
                                        <div className="space-y-1 md:w-72 md:shrink-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <Link to={`/project/${p.id}`} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">
                                                    {p.name}
                                                </Link>
                                                {p.status && (
                                                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS_CHIP[p.status] ?? 'bg-slate-100 text-slate-600'}`}>
                                                        {p.status}
                                                    </span>
                                                )}
                                            </div>
                                            {p.summary && <p className="line-clamp-2 text-sm text-slate-600">{p.summary}</p>}
                                            {owner && <p className="text-xs text-slate-500">Owner: {owner}</p>}
                                        </div>
                                        {/* The team gets its own column, taken from the skills' width */}
                                        <div className="md:w-60 md:shrink-0">
                                            {team ? (
                                                <div className="flex items-center gap-3 rounded border border-indigo-100 bg-indigo-50 px-3 py-2">
                                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white" aria-hidden="true">
                                                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5">
                                                            <path d="M7 8a3 3 0 100-6 3 3 0 000 6zM14.5 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM1.615 16.428a1.224 1.224 0 01-.569-1.175 6.002 6.002 0 0111.908 0c.058.467-.172.92-.57 1.174A9.953 9.953 0 017 18a9.953 9.953 0 01-5.385-1.572zM14.5 16h-.106c.07-.297.088-.611.048-.933a7.47 7.47 0 00-1.588-3.755 4.502 4.502 0 015.874 2.636.818.818 0 01-.36.98A7.465 7.465 0 0114.5 16z" />
                                                        </svg>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <div className="text-xs uppercase tracking-wide text-indigo-500">Team</div>
                                                        <div className="truncate font-semibold text-indigo-950" title={team.name}>{team.name}</div>
                                                        <div className="text-sm text-indigo-800">{headcount(team.member_count)}</div>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="rounded border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500">No team assigned</div>
                                            )}
                                        </div>
                                        <div className="flex flex-1 flex-wrap content-start gap-1.5">
                                            {reqs.length === 0 && <span className="text-sm text-slate-400">No required skills</span>}
                                            {shown.map(r => (
                                                <span
                                                    key={r.skill_id}
                                                    title={`${r.min_level} or above`}
                                                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_CHIP[r.min_level] ?? 'bg-slate-100 text-slate-700'} ${filtered.size && !filtered.has(r.skill_id) ? 'opacity-50' : ''} ${filtered.has(r.skill_id) ? 'ring-1 ring-blue-400' : ''}`}
                                                >
                                                    {r.name}
                                                </span>
                                            ))}
                                            {hidden > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggleExpanded(p.id)}
                                                    aria-expanded={isOpen}
                                                    className="rounded-full px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50 hover:underline"
                                                >
                                                    {isOpen ? 'Show fewer' : `+${hidden} more`}
                                                </button>
                                            )}
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </section>
            )}
        </div>
    )
}
