import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { teamPath } from '../teamNames'
import { LEVELS, LEVEL_CHIP, type Level } from '../levels'

// email is only present when an admin is looking (from /api/admin/users/:id)
type User = { id: string; name: string | null; role: string; created_at: string; email?: string }
type Team = { id: string; name: string; description?: string | null; owner_id?: string | null }
type UserSkill = { skill_id: string; level: Level }
type Skill = { id: string; name: string }
type Project = { id: string; name: string; status?: string | null; owner_id?: string | null; owner_team_id?: string | null }
type Profile = {
    user: User
    teams: Team[]
    skills: { name: string; level: Level }[]
    projects: (Project & { why: string })[]
}

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// One user's details and connections: their teams, skills by level, and the projects they own or that
// belong to their teams. Requires sign-in (the users API does). Admins also see the email address.
export default function UserProfile() {
    const { id = '' } = useParams()
    const auth = useAuth()
    const [profile, setProfile] = useState<Profile | null>(null)
    const [error, setError] = useState<string | null>(null)
    const isAdmin = auth.user?.role === 'admin'

    useEffect(() => {
        if (!auth.user) return
        setProfile(null)
        setError(null)
        Promise.all([
            axios.get(isAdmin ? `/api/admin/users/${id}` : `/api/users/${id}`),
            axios.get(`/api/users/${id}/teams`),
            axios.get(`/api/users/${id}/skills`),
            axios.get('/api/skills'),
            axios.get('/api/projects'),
        ])
            .then(([userRes, teamsRes, userSkillsRes, skillsRes, projectsRes]) => {
                const teams: Team[] = teamsRes.data
                const skillName = new Map((skillsRes.data as Skill[]).map(s => [s.id, s.name]))
                const teamName = new Map(teams.map(t => [t.id, t.name]))
                const projects = (projectsRes.data as Project[])
                    .filter(p => p.owner_id === id || (p.owner_team_id && teamName.has(p.owner_team_id)))
                    .map(p => ({
                        ...p,
                        why: [
                            p.owner_id === id && 'Owner',
                            p.owner_team_id && teamName.has(p.owner_team_id) && `Team: ${teamName.get(p.owner_team_id)}`,
                        ].filter(Boolean).join(' · '),
                    }))
                    .sort((a, b) => a.name.localeCompare(b.name))
                setProfile({
                    user: userRes.data,
                    teams: [...teams].sort((a, b) => a.name.localeCompare(b.name)),
                    skills: (userSkillsRes.data as UserSkill[])
                        .map(us => ({ name: skillName.get(us.skill_id) ?? 'Unknown skill', level: us.level }))
                        .sort((a, b) => a.name.localeCompare(b.name)),
                    projects,
                })
            })
            .catch(err => setError(err?.response?.status === 404 ? 'User not found.' : 'Failed to load this user.'))
    }, [id, auth.user, isAdmin])

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <h2 className="text-2xl font-bold">User profile</h2>
                <p className="mt-2 text-slate-600">
                    <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to see user profiles.
                </p>
            </div>
        )
    }
    if (error) return <Alert type="error" message={error} />
    if (!profile) return <p className="text-slate-500">Loading…</p>

    const { user, teams, skills, projects } = profile
    const name = user.name || 'Unnamed user'
    // /my-team and /my-skills show the signed-in user's own teams and skills, so the headings only link there
    // on your own profile
    const isSelf = user.id === auth.user.id
    const initials = name.split(/\s+/).map(n => n[0]).slice(0, 2).join('').toUpperCase()

    return (
        <div className="space-y-4">
            <div className={`${card} flex flex-wrap items-center gap-4 p-6`}>
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-slate-900 text-lg font-semibold text-white">
                    {initials}
                </div>
                <div className="min-w-0">
                    <h2 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
                        {name}
                        {user.role === 'admin' && <span className="rounded bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">Admin</span>}
                        {isSelf && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">You</span>}
                    </h2>
                    {user.email && <p className="text-sm text-slate-600">{user.email}</p>}
                    <p className="text-sm text-slate-500">Joined {formatDate(user.created_at)}</p>
                </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <section className={card}>
                    <h3 className="border-b border-slate-200 p-4 text-lg font-semibold">
                        <SectionTitle to={isSelf ? '/my-team' : null} title="Your teams">Teams</SectionTitle>{' '}
                        <span className="text-sm font-normal text-slate-500">{teams.length}</span>
                    </h3>
                    {teams.length === 0 ? (
                        <p className="p-4 text-sm text-slate-500">Not in any teams.</p>
                    ) : (
                        <ul className="divide-y divide-slate-200">
                            {teams.map(t => (
                                <li key={t.id} className="flex items-center justify-between gap-2 p-4">
                                    <Link to={teamPath(t.name)} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">{t.name}</Link>
                                    {t.owner_id === user.id && <span className="text-xs text-yellow-800">Lead</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section className={card}>
                    <h3 className="border-b border-slate-200 p-4 text-lg font-semibold">
                        Projects <span className="text-sm font-normal text-slate-500">{projects.length}</span>
                    </h3>
                    {projects.length === 0 ? (
                        <p className="p-4 text-sm text-slate-500">No projects owned or through a team.</p>
                    ) : (
                        <ul className="divide-y divide-slate-200">
                            {projects.map(p => (
                                <li key={p.id} className="p-4">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Link to={`/project/${p.id}`} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">{p.name}</Link>
                                        {p.status && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{p.status}</span>}
                                    </div>
                                    <div className="mt-0.5 text-xs text-slate-500">{p.why}</div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>

            <section className={card}>
                <h3 className="border-b border-slate-200 p-4 text-lg font-semibold">
                    <SectionTitle to={isSelf ? '/my-skills' : null} title="Your skills">Skills</SectionTitle>{' '}
                    <span className="text-sm font-normal text-slate-500">{skills.length}</span>
                </h3>
                {skills.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">No skills registered.</p>
                ) : (
                    <dl className="divide-y divide-slate-200">
                        {[...LEVELS].reverse().map(level => {
                            const atLevel = skills.filter(s => s.level === level)
                            if (atLevel.length === 0) return null
                            return (
                                <div key={level} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
                                    <dt className="text-sm font-medium capitalize text-slate-600 sm:w-32 sm:shrink-0">{level}</dt>
                                    <dd className="flex flex-wrap gap-1.5">
                                        {atLevel.map(s => (
                                            <span key={s.name} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_CHIP[level]}`}>{s.name}</span>
                                        ))}
                                    </dd>
                                </div>
                            )
                        })}
                    </dl>
                )}
            </section>
        </div>
    )
}

// A section heading that links to a page when `to` is set, or plain text otherwise
function SectionTitle({ to, title, children }: { to: string | null; title: string; children: React.ReactNode }) {
    if (!to) return <>{children}</>
    return (
        <Link to={to} title={title} className="hover:text-blue-700 hover:underline">
            {children} <span aria-hidden="true" className="text-sm text-slate-400">→</span>
        </Link>
    )
}
