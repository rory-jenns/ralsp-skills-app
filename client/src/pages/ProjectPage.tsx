import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import DeleteButton from '../components/DeleteButton'
import { teamPath } from '../teamNames'
import { LEVEL_CHIP, RANK, type Level } from '../levels'
import SkillRequirementsPicker, { type Category, type Requirement as Draft, type Skill } from '../components/SkillRequirementsPicker'

type Requirement = { skill_id: string; min_level: Level }
type Project = {
    id: string
    name: string
    summary?: string | null
    status?: string | null
    owner_id?: string | null
    owner_team_id?: string | null
    required_skills: Requirement[]
    created_at: string
    updated_at: string
}
// Required skills shown before "Show N more"
const TOP_SKILLS = 5

type Owner = { id: string; name: string | null }
type Message = { text: string; type: 'error' | 'success' } | null
type Details = {
    project: Project
    team: { id: string; name: string } | null
    // Only loaded when signed in, since the users API requires it
    owner: Owner | null
    skills: Skill[]
    skillNames: Map<string, string>
}

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const input = 'w-full rounded border border-slate-300 px-3 py-2 text-sm'
const button = 'rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50'
const quietButton = 'rounded px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100'
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const apiError = (err: any, fallback: string) => err?.response?.data?.error || fallback
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

// A project's basic details: status, summary, team, owner and required skills. Readable without signing in.
// The owner (or an admin) can edit the name and summary, and transfer ownership to another user.
export default function ProjectPage() {
    const { id = '' } = useParams()
    const auth = useAuth()
    const [details, setDetails] = useState<Details | null>(null)
    const [error, setError] = useState<string | null>(null)
    const [message, setMessage] = useState<Message>(null)
    const [editing, setEditing] = useState(false)
    const [editingSkills, setEditingSkills] = useState(false)
    const [showAllSkills, setShowAllSkills] = useState(false)
    // The team's member count, loaded with the team (null while unknown)
    const [headcount, setHeadcount] = useState<number | null>(null)
    const [transferring, setTransferring] = useState(false)
    const signedIn = Boolean(auth.user)

    useEffect(() => {
        setDetails(null)
        setError(null)
        const load = async () => {
            const [projectRes, skillsRes] = await Promise.all([axios.get(`/api/projects/${id}`), axios.get('/api/skills')])
            const project: Project = projectRes.data
            // The team or owner may have been deleted; show the project anyway
            const [team, owner] = await Promise.all([
                project.owner_team_id ? axios.get(`/api/teams/${project.owner_team_id}`).then(r => r.data, () => null) : null,
                project.owner_id && signedIn ? axios.get(`/api/users/${project.owner_id}`).then(r => r.data, () => null) : null,
            ])
            setDetails({
                project,
                team,
                owner,
                skills: skillsRes.data,
                skillNames: new Map((skillsRes.data as Skill[]).map(s => [s.id, s.name])),
            })
        }
        load().catch(err => setError(err?.response?.status === 404 ? 'Project not found.' : 'Failed to load this project.'))
    }, [id, signedIn])

    const teamId = details?.team?.id
    useEffect(() => {
        setHeadcount(null)
        if (!teamId) return
        axios.get(`/api/teams/${teamId}/members`).then(res => setHeadcount(res.data.length), () => setHeadcount(null))
    }, [teamId])

    if (error) return <Alert type="error" message={error} />
    if (!details) return <p className="text-slate-500">Loading…</p>

    const { project, team, owner, skills, skillNames } = details
    // Mirrors the API's rule (canEdit): the owner or an admin
    const canManage = Boolean(auth.user && (auth.user.role === 'admin' || auth.user.id === project.owner_id))
    const updateProject = (next: Project, nextOwner = owner, nextTeam = team) =>
        setDetails({ ...details, project: next, owner: nextOwner, team: nextTeam })
    const required = [...(project.required_skills || [])].sort(
        (a, b) => (RANK[b.min_level] ?? 0) - (RANK[a.min_level] ?? 0) ||
            (skillNames.get(a.skill_id) ?? '').localeCompare(skillNames.get(b.skill_id) ?? ''),
    )

    return (
        <div className="space-y-4">
            {team && <Link to={teamPath(team.name)} className="text-sm text-blue-600 hover:underline">← {team.name}</Link>}

            <div className={`${card} p-6`}>
                {editing ? (
                    <EditProject
                        project={project}
                        team={team}
                        onSaved={(next, nextTeam) => {
                            updateProject(next, owner, nextTeam)
                            setEditing(false)
                            setMessage({ text: 'Project updated.', type: 'success' })
                        }}
                        onCancel={() => setEditing(false)}
                    />
                ) : (
                    <>
                        <div className="flex items-start justify-between gap-3">
                            <h2 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
                                {project.name}
                                {project.status && <span className="rounded bg-slate-100 px-2 py-0.5 text-sm font-medium text-slate-600">{project.status}</span>}
                            </h2>
                            {canManage && (
                                <EditButton onClick={() => { setEditing(true); setMessage(null) }} label="Edit project details" />
                            )}
                        </div>
                        {project.summary
                            ? <p className="mt-2 whitespace-pre-line text-slate-700">{project.summary}</p>
                            : <p className="mt-2 text-slate-500">No summary.</p>}
                    </>
                )}

                <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
                    <dt className="text-slate-500">Team</dt>
                    <dd>{team
                        ? <>
                            <Link to={teamPath(team.name)} className="text-blue-700 hover:underline">{team.name}</Link>
                            {headcount !== null && <span className="text-slate-500"> · {headcount} {headcount === 1 ? 'person' : 'people'}</span>}
                        </>
                        : <span className="text-slate-500">None</span>}
                    </dd>
                    {signedIn && (
                        <>
                            <dt className="text-slate-500">Owner</dt>
                            <dd className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                {owner
                                    ? <Link to={`/user/${owner.id}`} className="text-blue-700 hover:underline">{owner.name || 'Unnamed user'}</Link>
                                    : <span className="text-slate-500">None</span>}
                                {canManage && !transferring && (
                                    <button type="button" onClick={() => { setTransferring(true); setMessage(null) }} className="text-sm text-blue-600 hover:underline">
                                        Transfer ownership
                                    </button>
                                )}
                                {transferring && (
                                    <TransferOwnership
                                        project={project}
                                        // Admins keep edit rights after a transfer; the owner doesn't
                                        losesAccess={auth.user?.role !== 'admin'}
                                        onTransferred={(next, newOwner) => {
                                            updateProject(next, newOwner)
                                            setTransferring(false)
                                            setMessage({ text: `${newOwner.name || 'The new owner'} now owns this project.`, type: 'success' })
                                        }}
                                        onCancel={() => setTransferring(false)}
                                        onError={text => setMessage({ text, type: 'error' })}
                                    />
                                )}
                            </dd>
                        </>
                    )}
                    <dt className="text-slate-500">Created</dt>
                    <dd>{formatDate(project.created_at)}</dd>
                    <dt className="text-slate-500">Last updated</dt>
                    <dd>{formatDate(project.updated_at)}</dd>
                </dl>
            </div>

            <Alert type={message?.type} message={message?.text ?? null} />

            <section className={card}>
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4">
                    <h3 className="text-lg font-semibold">
                        Required skills <span className="text-sm font-normal text-slate-500">{required.length}</span>
                    </h3>
                    {canManage && !editingSkills && (
                        <EditButton onClick={() => { setEditingSkills(true); setMessage(null) }} label="Edit required skills" />
                    )}
                </div>
                {editingSkills ? (
                    <EditRequiredSkills
                        project={project}
                        skills={skills}
                        onSaved={next => {
                            updateProject(next)
                            setEditingSkills(false)
                            setMessage({ text: 'Required skills updated.', type: 'success' })
                        }}
                        onCancel={() => setEditingSkills(false)}
                    />
                ) : required.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">No required skills.</p>
                ) : (
                    <ul className="divide-y divide-slate-200">
                        {/* Highest levels first; only the top TOP_SKILLS until "Show all" */}
                        {(showAllSkills ? required : required.slice(0, TOP_SKILLS)).map(r => (
                            <li key={r.skill_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                                <span className="text-slate-900">{skillNames.get(r.skill_id) ?? 'Deleted skill'}</span>
                                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_CHIP[r.min_level] ?? 'bg-slate-100 text-slate-700'}`}>
                                    {r.min_level ? `${r.min_level} or above` : 'any level'}
                                </span>
                            </li>
                        ))}
                        {required.length > TOP_SKILLS && (
                            <li className="px-4 py-2">
                                <button
                                    type="button"
                                    onClick={() => setShowAllSkills(v => !v)}
                                    aria-expanded={showAllSkills}
                                    className="text-sm text-blue-700 hover:underline"
                                >
                                    {showAllSkills ? 'Show only the top 5' : `Show ${required.length - TOP_SKILLS} more`}
                                </button>
                            </li>
                        )}
                    </ul>
                )}
            </section>
        </div>
    )
}

type TeamOption = { id: string; name: string; owner_id?: string | null }

// Name, summary and team form. Saves through PUT /api/projects/:id, which only the owner or an admin may call.
// A project has at most one team. As on the create form, the choices are the teams you lead or belong to (admins:
// every team), plus the project's current team so it can be kept.
function EditProject({ project, team, onSaved, onCancel }: {
    project: Project
    team: { id: string; name: string } | null
    onSaved: (p: Project, team: { id: string; name: string } | null) => void
    onCancel: () => void
}) {
    const auth = useAuth()
    const navigate = useNavigate()
    const [name, setName] = useState(project.name)
    const [summary, setSummary] = useState(project.summary ?? '')
    const [teamId, setTeamId] = useState(project.owner_team_id ?? '')
    const [teams, setTeams] = useState<TeamOption[]>(team ? [team] : [])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const changed = name.trim() !== project.name || summary !== (project.summary ?? '') || teamId !== (project.owner_team_id ?? '')

    useEffect(() => {
        const userId = auth.user?.id
        if (!userId) return
        Promise.all([axios.get('/api/teams'), axios.get(`/api/users/${userId}/teams`)])
            .then(([all, mine]) => {
                const memberOf = new Set((mine.data as TeamOption[]).map(t => t.id))
                const isAdmin = auth.user?.role === 'admin'
                setTeams((all.data as TeamOption[])
                    .filter(t => isAdmin || t.owner_id === userId || memberOf.has(t.id) || t.id === project.owner_team_id)
                    .sort((a, b) => a.name.localeCompare(b.name)))
            })
            .catch(() => setError('Failed to load teams; only the current team can be kept.'))
    }, [auth.user?.id, auth.user?.role, project.owner_team_id])

    const save = async (e: React.FormEvent) => {
        e.preventDefault()
        setSaving(true)
        setError(null)
        try {
            const res = await axios.put(`/api/projects/${project.id}`, { name, summary, owner_team_id: teamId || null })
            onSaved(res.data, teams.find(t => t.id === teamId) ?? null)
        } catch (err) {
            setError(apiError(err, 'Failed to save the project.'))
            setSaving(false)
        }
    }

    return (
        <form onSubmit={save} className="space-y-4">
            <h2 className="text-2xl font-bold">Edit project</h2>
            <Alert type="error" message={error} />
            <label className="block text-sm font-medium text-slate-700">
                Name
                <input value={name} onChange={e => setName(e.target.value)} required className={`${input} mt-1`} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
                Summary
                <textarea value={summary} onChange={e => setSummary(e.target.value)} rows={4} className={`${input} mt-1`} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
                Team working on it
                <select value={teamId} onChange={e => setTeamId(e.target.value)} className={`${input} mt-1`}>
                    <option value="">No team</option>
                    {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <span className="mt-1 block text-xs font-normal text-slate-500">A project has one team. Only teams you lead or belong to are listed.</span>
            </label>
            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className={quietButton}>Cancel</button>
                <button type="submit" disabled={saving || !name.trim() || !changed} className={button}>
                    {saving ? 'Saving…' : 'Save'}
                </button>
            </div>
            <div className="border-t border-slate-200 pt-4">
                <DeleteButton
                    label="Delete project"
                    warning={`“${project.name}” and its required skills will be deleted.`}
                    onDelete={async () => {
                        await axios.delete(`/api/projects/${project.id}`)
                        navigate('/projects', { state: { message: { text: `Project “${project.name}” deleted.`, type: 'success' } } })
                    }}
                />
            </div>
        </form>
    )
}

// Picks another user and hands the project to them through PUT /api/projects/:id/owner
function TransferOwnership({ project, losesAccess, onTransferred, onCancel, onError }: {
    project: Project
    losesAccess: boolean
    onTransferred: (p: Project, owner: Owner) => void
    onCancel: () => void
    onError: (text: string) => void
}) {
    const [users, setUsers] = useState<Owner[] | null>(null)
    const [userId, setUserId] = useState('')
    const [saving, setSaving] = useState(false)
    const [loadFailed, setLoadFailed] = useState(false)

    // Load failures are shown here rather than through onError, which is a new function on every parent render
    useEffect(() => {
        axios.get('/api/users')
            .then(res => setUsers((res.data as Owner[])
                .filter(u => u.id !== project.owner_id)
                .sort((a, b) => (a.name || '').localeCompare(b.name || ''))))
            .catch(() => setLoadFailed(true))
    }, [project.owner_id])

    const transfer = async () => {
        const next = users?.find(u => u.id === userId)
        if (!next) return
        const warning = losesAccess ? ' You will no longer be able to edit it.' : ''
        if (!window.confirm(`Make ${next.name || 'this user'} the owner of ${project.name}?${warning}`)) return
        setSaving(true)
        try {
            const res = await axios.put(`/api/projects/${project.id}/owner`, { user_id: next.id })
            onTransferred(res.data, next)
        } catch (err) {
            onError(apiError(err, 'Failed to transfer ownership.'))
            setSaving(false)
        }
    }

    return (
        <span className="flex flex-wrap items-center gap-2">
            <select
                value={userId}
                onChange={e => setUserId(e.target.value)}
                disabled={!users}
                aria-label="New owner"
                className="rounded border border-slate-300 px-2 py-1 text-sm"
            >
                <option value="">{users ? 'Choose the new owner…' : loadFailed ? 'Couldn’t load users' : 'Loading users…'}</option>
                {users?.map(u => <option key={u.id} value={u.id}>{u.name || 'Unnamed user'}</option>)}
            </select>
            <button type="button" onClick={transfer} disabled={!userId || saving} className="rounded bg-blue-600 px-3 py-1 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                {saving ? 'Transferring…' : 'Transfer'}
            </button>
            <button type="button" onClick={onCancel} className="text-sm text-slate-600 hover:underline">Cancel</button>
        </span>
    )
}

// The pencil "Edit" button used by the details card and the skills section
function EditButton({ onClick, label }: { onClick: () => void; label: string }) {
    return (
        <button type="button" onClick={onClick} aria-label={label} title={label} className={`flex shrink-0 items-center gap-1.5 ${quietButton}`}>
            <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l2.651 2.651M18.37 3.1a1.875 1.875 0 112.652 2.652L7.5 19.274 3 21l1.726-4.5L18.37 3.1z" />
            </svg>
            Edit
        </button>
    )
}

// Edits the required skills with the same picker as the create form, starting from the current list.
// Save replaces the whole list in one request (PUT /api/projects/:id/skills, owner or admin).
function EditRequiredSkills({ project, skills, onSaved, onCancel }: {
    project: Project
    skills: Skill[]
    onSaved: (p: Project) => void
    onCancel: () => void
}) {
    const [draft, setDraft] = useState<Draft[]>(() => (project.required_skills || []).map(r => ({ ...r })))
    const [categories, setCategories] = useState<Category[]>([])
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        axios.get('/api/categories')
            .then(res => setCategories(res.data))
            .catch(() => setError('Failed to load skill categories; skills are shown as uncategorised.'))
    }, [])

    // Same skills at the same levels, in any order, means nothing to save
    const key = (list: { skill_id: string; min_level: string }[]) =>
        list.map(r => `${r.skill_id}:${r.min_level}`).sort().join(',')
    const changed = key(draft) !== key(project.required_skills || [])

    const save = async () => {
        setSaving(true)
        setError(null)
        try {
            const res = await axios.put(`/api/projects/${project.id}/skills`, { required_skills: draft })
            onSaved(res.data)
        } catch (err) {
            setError(apiError(err, 'Failed to save the required skills.'))
            setSaving(false)
        }
    }

    return (
        <div className="space-y-4 p-4">
            <Alert type="error" message={error} />
            <SkillRequirementsPicker skills={skills} categories={categories} requirements={draft} onChange={setDraft} hideLegend />
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                <button type="button" onClick={onCancel} className={quietButton}>Cancel</button>
                <button type="button" onClick={save} disabled={saving || !changed} className={button}>
                    {saving ? 'Saving…' : 'Save skills'}
                </button>
            </div>
        </div>
    )
}
