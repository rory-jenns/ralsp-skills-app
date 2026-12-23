import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { teamPath } from '../teamNames'

type Team = { id: string; name: string; description: string | null; owner_id: string | null; member_count: number }
type Project = { id: string; name: string; status: string | null; owner_team_id: string | null }

const STATUS_CHIP: Record<string, string> = {
    planning: 'bg-sky-100 text-sky-800',
    active: 'bg-green-100 text-green-800',
    backlog: 'bg-amber-100 text-amber-800',
    completed: 'bg-slate-200 text-slate-700',
}
// Projects listed per team before "+N more"
const TOP_PROJECTS = 4

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const field = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm'

// Every team, in the style of /users and /projects: name, description, lead, headcount and its projects.
// Public; lead names only when signed in (the users API needs sign-in). Team pages open only for members, the
// lead and admins, so only those teams' names link there. Search by name, description or lead (?q=).
export default function Teams() {
    const auth = useAuth()
    const [params, setParams] = useSearchParams()
    const [teams, setTeams] = useState<Team[] | null>(null)
    const [projects, setProjects] = useState<Project[]>([])
    const [users, setUsers] = useState<Map<string, string>>(new Map())
    const [myTeams, setMyTeams] = useState<Set<string>>(new Set())
    const [error, setError] = useState<string | null>(null)
    const [expanded, setExpanded] = useState<Set<string>>(new Set())

    const query = params.get('q') ?? ''
    const userId = auth.user?.id
    const isAdmin = auth.user?.role === 'admin'

    useEffect(() => {
        Promise.all([axios.get('/api/teams'), axios.get('/api/projects')])
            .then(([t, p]) => {
                setTeams(t.data)
                setProjects(p.data)
            })
            .catch(() => setError('Failed to load teams.'))
    }, [])

    // Lead names and your memberships need sign-in
    useEffect(() => {
        if (!userId) {
            setUsers(new Map())
            setMyTeams(new Set())
            return
        }
        axios.get('/api/users')
            .then(res => setUsers(new Map((res.data as { id: string; name: string | null }[]).map(u => [u.id, u.name || 'Unnamed user']))))
            .catch(() => setUsers(new Map()))
        axios.get(`/api/users/${userId}/teams`)
            .then(res => setMyTeams(new Set((res.data as Team[]).map(t => t.id))))
            .catch(() => setMyTeams(new Set()))
    }, [userId])

    const projectsByTeam = useMemo(() => {
        const map = new Map<string, Project[]>()
        for (const p of [...projects].sort((a, b) => a.name.localeCompare(b.name))) {
            if (!p.owner_team_id) continue
            if (!map.has(p.owner_team_id)) map.set(p.owner_team_id, [])
            map.get(p.owner_team_id)!.push(p)
        }
        return map
    }, [projects])

    const toggle = (id: string) =>
        setExpanded(prev => {
            const next = new Set(prev)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })

    const setQuery = (value: string) => {
        const next = new URLSearchParams(params)
        if (value) next.set('q', value)
        else next.delete('q')
        setParams(next, { replace: true })
    }

    const q = query.trim().toLowerCase()
    const leadName = (t: Team) => (t.owner_id ? users.get(t.owner_id) ?? null : null)
    const results = (teams ?? [])
        .filter(t => !q || t.name.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) ||
            (leadName(t) || '').toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name))

    return (
        <div className="space-y-4">
            <div className={`${card} space-y-4 p-6`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h2 className="text-2xl font-bold">Teams</h2>
                        <p className="text-slate-600">
                            Every team, with its lead, headcount and projects. Team pages open for their members and lead.
                        </p>
                    </div>
                    {auth.user && (
                        <Link to="/my-team/create" className="shrink-0 rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
                            New team
                        </Link>
                    )}
                </div>
                <div className="flex flex-col gap-3 md:flex-row">
                    <input
                        type="search"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder={auth.user ? 'Search by name, description or lead' : 'Search by name or description'}
                        aria-label="Search teams"
                        className={`${field} md:w-80`}
                    />
                    {query && (
                        <button type="button" onClick={() => setQuery('')} className="text-sm text-slate-600 hover:underline md:ml-auto">
                            Clear search
                        </button>
                    )}
                </div>
            </div>

            <Alert type="error" message={error} />
            {teams === null && !error && <p className="text-slate-500">Loading…</p>}

            {teams && (
                <section className={card}>
                    <h3 className="border-b border-slate-200 p-4 text-sm text-slate-600">
                        {results.length === teams.length
                            ? `${teams.length} team${teams.length === 1 ? '' : 's'}`
                            : `${results.length} of ${teams.length} teams match`}
                    </h3>
                    {results.length === 0 ? (
                        <p className="p-4 text-sm text-slate-500">{teams.length === 0 ? 'No teams yet.' : 'No teams match this search.'}</p>
                    ) : (
                        <ul className="divide-y divide-slate-200">
                            {results.map(t => {
                                const isLead = !!userId && t.owner_id === userId
                                const isMember = myTeams.has(t.id)
                                const canOpen = isLead || isMember || isAdmin
                                const lead = leadName(t)
                                const own = projectsByTeam.get(t.id) ?? []
                                const isOpen = expanded.has(t.id)
                                const shown = isOpen ? own : own.slice(0, TOP_PROJECTS)
                                return (
                                    <li key={t.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-start">
                                        <div className="space-y-1 md:w-80 md:shrink-0">
                                            <div className="flex flex-wrap items-center gap-2">
                                                {canOpen ? (
                                                    <Link to={teamPath(t.name)} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">{t.name}</Link>
                                                ) : (
                                                    <span className="font-medium text-slate-900">{t.name}</span>
                                                )}
                                                {isLead && <span className="text-xs text-yellow-800">You lead this team</span>}
                                                {!isLead && isMember && <span className="text-xs text-slate-500">You’re a member</span>}
                                            </div>
                                            {t.description && <p className="line-clamp-2 text-sm text-slate-600">{t.description}</p>}
                                            {lead && t.owner_id && (
                                                <p className="text-xs text-slate-500">
                                                    Lead: <Link to={`/user/${t.owner_id}`} className="hover:text-blue-700 hover:underline">{lead}</Link>
                                                </p>
                                            )}
                                        </div>
                                        <div className="md:w-40 md:shrink-0">
                                            <div className="text-2xl font-semibold text-indigo-900">{t.member_count}</div>
                                            <div className="text-xs uppercase tracking-wide text-slate-500">{t.member_count === 1 ? 'person' : 'people'}</div>
                                        </div>
                                        <div className="flex flex-1 flex-wrap content-start gap-1.5">
                                            {own.length === 0 && <span className="text-sm text-slate-400">No projects</span>}
                                            {shown.map(p => (
                                                <Link
                                                    key={p.id}
                                                    to={`/project/${p.id}`}
                                                    title={p.status ?? undefined}
                                                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium hover:underline ${STATUS_CHIP[p.status ?? ''] ?? 'bg-slate-100 text-slate-700'}`}
                                                >
                                                    {p.name}
                                                </Link>
                                            ))}
                                            {own.length > TOP_PROJECTS && (
                                                <button
                                                    type="button"
                                                    onClick={() => toggle(t.id)}
                                                    aria-expanded={isOpen}
                                                    className="rounded-full px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50 hover:underline"
                                                >
                                                    {isOpen ? 'Show fewer' : `+${own.length - TOP_PROJECTS} more`}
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
