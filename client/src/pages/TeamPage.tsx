import React, { useCallback, useEffect, useState } from 'react'
import axios from 'axios'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import DeleteButton from '../components/DeleteButton'
import CsvImport, { type CsvRow, type ImportResult } from '../components/CsvImport'
import { matchesSlug, normalizeTeamName, teamNameError, teamPath, teamSlug } from '../teamNames'
import { LEVELS, LEVEL_CHIP, LEVEL_COLOR, RANK, type Level } from '../levels'

type Team = { id: string; name: string; description?: string | null; owner_id?: string | null }
// email is only present for admins (from /api/admin/users)
type User = { id: string; name: string | null; email?: string }
type MemberSkill = { skill_id: string; skill_name: string; level: Level }
type Member = User & { role: string; skills: MemberSkill[] }
type SkillRow = { skill_id: string; name: string; category_name: string | null; members: number } & Record<Level, number>
type Requirement = { skill_id: string; min_level?: string }
type Project = { id: string; name: string; summary?: string | null; status?: string | null; required_skills: Requirement[] }
type Overview = {
    team: Team
    can_manage: boolean
    members: Member[]
    skills: SkillRow[]
    projects: Project[]
    skill_names: Record<string, string>
}
type Message = { text: string; type: 'error' | 'success' } | null

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const input = 'w-full rounded border border-slate-300 px-3 py-2 text-sm'
const button = 'rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const apiError = (err: any, fallback: string) => err?.response?.data?.error || fallback

// Slack over the server's limit so the "too long" message can appear instead of silently truncating
const TEAM_NAME_INPUT_MAX = 100

// Under a team name input: the validation error, or the page address the name will have
export function TeamNameHint({ id, name, error }: { id: string; name: string; error: string | null }) {
    if (error && name.trim()) return <span id={id} className="mt-1 block text-xs font-normal text-red-700">{error}</span>
    return (
        <span id={id} className="mt-1 block text-xs font-normal text-slate-500">
            Must be unique. Page address: <span className="font-mono">/my-team/{name.trim() ? teamSlug(name) : '…'}</span>
        </span>
    )
}

const displayName = (u: { name: string | null; email?: string }) => u.name || u.email || 'Unnamed user'

export default function TeamPage() {
    const auth = useAuth()
    const navigate = useNavigate()
    const location = useLocation()
    const { teamName = '' } = useParams()
    const [overview, setOverview] = useState<Overview | null>(null)
    const [notFound, setNotFound] = useState(false)
    const [message, setMessage] = useState<Message>(null)

    // Team pages are addressed by slug (the name with hyphens for spaces; unique, case-insensitive),
    // so look up the id first
    const load = useCallback(async () => {
        try {
            const teams: Team[] = (await axios.get('/api/teams')).data
            const team = teams.find(t => matchesSlug(t.name, teamName))
            if (!team) {
                setNotFound(true)
                return
            }
            // A hand-typed URL may differ in case or use spaces: switch to the canonical one
            if (teamName !== teamSlug(team.name)) {
                navigate(teamPath(team.name), { replace: true })
                return
            }
            setNotFound(false)
            setOverview((await axios.get(`/api/teams/${team.id}/overview`)).data)
        } catch (err) {
            setMessage({ text: apiError(err, 'Failed to load the team.'), type: 'error' })
        }
    }, [teamName, navigate])

    useEffect(() => {
        if (!auth.user?.id) return
        setOverview(null)
        setMessage(null)
        load()
    }, [auth.user?.id, load])

    // A message passed in router state by the page that sent us here (e.g. "Project created").
    // Declared after the effect above so it isn't cleared; then dropped from history so a reload doesn't repeat it.
    useEffect(() => {
        const flash = (location.state as { message?: Message } | null)?.message
        if (!flash) return
        setMessage(flash)
        navigate(location.pathname, { replace: true, state: null })
    }, [location.state, location.pathname, navigate])

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to see your teams.
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <Link to="/my-team" className="text-sm text-blue-600 hover:underline">← My teams</Link>

            {notFound && (
                <div className={`${card} p-6 text-slate-600`}>
                    There is no team called “{teamName}”.
                </div>
            )}
            <Alert type={message?.type ?? 'info'} message={message?.text ?? null} />
            {!overview && !notFound && !message && <p className="text-slate-500">Loading team…</p>}

            {overview && (
                <>
                    <TeamHeader
                        team={overview.team}
                        canManage={overview.can_manage}
                        onSaved={(team, msg) => {
                            if (team.name !== overview.team.name) {
                                navigate(teamPath(team.name), { replace: true, state: { message: msg } })
                            } else {
                                setMessage(msg)
                                load()
                            }
                        }}
                        onError={setMessage}
                    />
                    <TeamOverview overview={overview} onChanged={load} onMessage={setMessage} />
                </>
            )}
        </div>
    )
}

// A toggle for the lead's edit controls, which stay hidden until clicked
function EditToggle({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-expanded={open}
            className={`flex shrink-0 items-center gap-1.5 rounded px-3 py-1.5 text-sm transition ${open ? 'bg-slate-900 text-white hover:bg-slate-700' : 'text-slate-600 hover:bg-slate-100'}`}
        >
            {open ? (
                'Done'
            ) : (
                <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.232-6.232a2.5 2.5 0 113.536 3.536L12.536 16.536 8 18l1.464-4.536z" />
                    </svg>
                    {label}
                </>
            )}
        </button>
    )
}

// Team name and description. The lead / an admin can click to open an edit form.
function TeamHeader({ team, canManage, onSaved, onError }: {
    team: Team
    canManage: boolean
    onSaved: (team: Team, msg: Message) => void
    onError: (msg: Message) => void
}) {
    const [editing, setEditing] = useState(false)
    return (
        <div className={`${card} p-6`}>
            <div className="flex items-start justify-between gap-3">
                <div>
                    <div className="flex items-center gap-2">
                        <h2 className="text-2xl font-bold">{team.name}</h2>
                        {canManage && <span className="text-xs text-yellow-800">You lead this team</span>}
                    </div>
                    {team.description && <p className="mt-1 text-slate-600">{team.description}</p>}
                </div>
                {canManage && <EditToggle open={editing} onClick={() => setEditing(v => !v)} label="Edit details" />}
            </div>
            {editing && (
                <TeamDetailsForm
                    team={team}
                    onSaved={(t, msg) => {
                        setEditing(false)
                        onSaved(t, msg)
                    }}
                    onError={onError}
                    onCancel={() => setEditing(false)}
                />
            )}
        </div>
    )
}

// Team lead / admin: edit the team's name and description
function TeamDetailsForm({ team, onSaved, onError, onCancel }: {
    team: Team
    onSaved: (team: Team, msg: Message) => void
    onError: (msg: Message) => void
    onCancel: () => void
}) {
    const navigate = useNavigate()
    const [name, setName] = useState(team.name)
    const [description, setDescription] = useState(team.description ?? '')
    const [saving, setSaving] = useState(false)

    useEffect(() => {
        setName(team.name)
        setDescription(team.description ?? '')
    }, [team])

    const nameError = teamNameError(name)
    const changed = normalizeTeamName(name) !== team.name || description !== (team.description ?? '')

    const save = async (e: React.FormEvent) => {
        e.preventDefault()
        setSaving(true)
        try {
            const res = await axios.put(`/api/teams/${team.id}`, { name: normalizeTeamName(name), description })
            onSaved(res.data, { text: 'Team details saved.', type: 'success' })
        } catch (err) {
            onError({ text: apiError(err, 'Failed to save the team.'), type: 'error' })
        } finally {
            setSaving(false)
        }
    }

    return (
        <form onSubmit={save} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
            <label className="block text-sm font-medium text-slate-700">
                Name
                <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    required
                    maxLength={TEAM_NAME_INPUT_MAX}
                    aria-invalid={!!nameError}
                    aria-describedby="team-name-hint"
                    className={`${input} mt-1 ${nameError ? 'border-red-400' : ''}`}
                />
                <TeamNameHint id="team-name-hint" name={name} error={nameError} />
            </label>
            <label className="block text-sm font-medium text-slate-700">
                Description
                <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} className={`${input} mt-1`} />
            </label>
            <div className="flex justify-end gap-2">
                <button
                    type="button"
                    disabled={saving}
                    onClick={onCancel}
                    className="rounded px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                    Cancel
                </button>
                <button type="submit" disabled={!changed || saving || !!nameError} className={button}>
                    {saving ? 'Saving…' : 'Save'}
                </button>
            </div>
            <div className="border-t border-slate-200 pt-4">
                <DeleteButton
                    label="Delete team"
                    warning={`“${team.name}” will be deleted and its members removed from it. Its projects are kept, with no team.`}
                    onDelete={async () => {
                        await axios.delete(`/api/teams/${team.id}`)
                        navigate('/my-team', { state: { message: { text: `Team “${team.name}” deleted.`, type: 'success' } } })
                    }}
                />
            </div>
        </form>
    )
}

function TeamOverview({ overview, onChanged, onMessage }: {
    overview: Overview
    onChanged: () => void
    onMessage: (msg: Message) => void
}) {
    const { team, can_manage, members, skills, projects, skill_names } = overview
    const [managing, setManaging] = useState(false)
    const showControls = can_manage && managing

    // Best level held by any member, per skill: used to check project requirements
    const bestLevel: Record<string, number> = {}
    for (const m of members) {
        for (const s of m.skills) bestLevel[s.skill_id] = Math.max(bestLevel[s.skill_id] ?? 0, RANK[s.level])
    }

    const removeMember = async (m: Member) => {
        if (!window.confirm(`Remove ${displayName(m)} from ${team.name}?`)) return
        try {
            await axios.delete(`/api/teams/${team.id}/members/${m.id}`)
            onMessage({ text: `Removed ${displayName(m)}.`, type: 'success' })
            onChanged()
        } catch (err) {
            onMessage({ text: apiError(err, 'Failed to remove the member.'), type: 'error' })
        }
    }

    return (
        <>
            <div className="grid gap-4 sm:grid-cols-3">
                {[
                    ['Members', members.length],
                    ['Distinct skills', skills.length],
                    ['Projects', projects.length],
                ].map(([label, value]) => (
                    <div key={label} className={`${card} p-4`}>
                        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
                        <div className="mt-1 text-3xl font-semibold text-slate-900">{value}</div>
                    </div>
                ))}
            </div>

            {/* 1. Members */}
            <section className={card}>
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4">
                    <h3 className="text-lg font-semibold">Team members</h3>
                    {can_manage && <EditToggle open={managing} onClick={() => setManaging(v => !v)} label="Manage members" />}
                </div>
                {showControls && (
                    <>
                        <AddMember team={team} members={members} onAdded={onChanged} onMessage={onMessage} />
                        <div className="border-b border-slate-200 bg-slate-50 px-4 pb-4">
                            <ImportMembers team={team} onAdded={onChanged} />
                        </div>
                    </>
                )}
                {members.length === 0 ? (
                    <p className="p-4 text-slate-500">This team has no members yet.</p>
                ) : (
                    <ul className="divide-y divide-slate-200">
                        {members.map(m => (
                            <li key={m.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
                                <div className="sm:w-64 sm:shrink-0">
                                    <div className="font-medium text-slate-900">
                                        <Link to={`/user/${m.id}`} className="hover:text-blue-700 hover:underline">{displayName(m)}</Link>
                                        {m.id === team.owner_id && <span className="ml-2 text-xs text-yellow-800">Lead</span>}
                                    </div>
                                    {m.email && <div className="text-sm text-slate-500">{m.email}</div>}
                                </div>
                                <div className="flex flex-1 flex-wrap gap-1.5">
                                    {m.skills.length === 0 && <span className="text-sm text-slate-400">No skills registered</span>}
                                    {[...m.skills]
                                        .sort((a, b) => RANK[b.level] - RANK[a.level] || a.skill_name.localeCompare(b.skill_name))
                                        .map(s => (
                                            <span key={s.skill_id} title={s.level} className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_CHIP[s.level]}`}>
                                                {s.skill_name}
                                            </span>
                                        ))}
                                </div>
                                {showControls && (
                                    <button
                                        type="button"
                                        onClick={() => removeMember(m)}
                                        title={`Remove ${displayName(m)} from the team`}
                                        aria-label={`Remove ${displayName(m)} from the team`}
                                        className="self-start rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M4 7h16M10 3h4a1 1 0 011 1v3H9V4a1 1 0 011-1z" />
                                        </svg>
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            {/* 2. Aggregate skills */}
            <section className={card}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                    <h3 className="text-lg font-semibold">Team skills</h3>
                    <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                        {LEVELS.map(l => (
                            <span key={l} className="flex items-center gap-1.5">
                                <span className={`inline-block h-2.5 w-2.5 rounded-sm ${LEVEL_COLOR[l]}`} />
                                {l}
                            </span>
                        ))}
                    </div>
                </div>
                {skills.length === 0 ? (
                    <p className="p-4 text-slate-500">No member has registered a skill yet.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                                <tr>
                                    <th className="p-3">Skill</th>
                                    <th className="p-3">Category</th>
                                    <th className="p-3 text-right">Members</th>
                                    <th className="w-1/3 p-3">By level</th>
                                </tr>
                            </thead>
                            <tbody>
                                {skills.map(s => (
                                    <tr key={s.skill_id} className="border-t border-slate-200">
                                        <td className="p-3 font-medium">{s.name}</td>
                                        <td className="p-3 text-slate-500">{s.category_name || '—'}</td>
                                        <td className="p-3 text-right tabular-nums">
                                            {s.members} <span className="text-slate-400">/ {members.length}</span>
                                        </td>
                                        <td className="p-3">
                                            {/* Bar width is the share of the team with this skill */}
                                            <div className="flex h-3 overflow-hidden rounded bg-slate-100" title={LEVELS.map(l => `${l}: ${s[l]}`).join(', ')}>
                                                {LEVELS.map(l => s[l] > 0 && (
                                                    <div key={l} className={LEVEL_COLOR[l]} style={{ width: `${(s[l] / Math.max(members.length, 1)) * 100}%` }} />
                                                ))}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </section>

            {/* 3. Projects */}
            <section className={card}>
                <h3 className="border-b border-slate-200 p-4 text-lg font-semibold">Team projects</h3>
                {projects.length === 0 ? (
                    <p className="p-4 text-slate-500">No projects are owned by this team.</p>
                ) : (
                    <ul className="divide-y divide-slate-200">
                        {projects.map(p => {
                            const reqs = p.required_skills || []
                            const met = reqs.filter(r => (bestLevel[r.skill_id] ?? 0) >= (RANK[r.min_level ?? ''] ?? 1)).length
                            return (
                                <li key={p.id} className="p-4">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <Link to={`/project/${p.id}`} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">{p.name}</Link>
                                        {p.status && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{p.status}</span>}
                                        {reqs.length > 0 && (
                                            <span className="ml-auto text-sm text-slate-500">
                                                Team covers {met} of {reqs.length} required skills
                                            </span>
                                        )}
                                    </div>
                                    {p.summary && <p className="mt-1 text-sm text-slate-600">{p.summary}</p>}
                                    {reqs.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                            {reqs.map(r => {
                                                const have = bestLevel[r.skill_id] ?? 0
                                                const need = RANK[r.min_level ?? ''] ?? 1
                                                const [style, note] = have >= need
                                                    ? ['border-emerald-200 bg-emerald-50 text-emerald-800', 'covered']
                                                    : have > 0
                                                        ? ['border-amber-200 bg-amber-50 text-amber-800', 'below required level']
                                                        : ['border-red-200 bg-red-50 text-red-800', 'no member has this skill']
                                                return (
                                                    <span key={r.skill_id} title={note} className={`rounded-full border px-2.5 py-0.5 text-xs ${style}`}>
                                                        {skill_names[r.skill_id] || r.skill_id}
                                                        {r.min_level && <span className="opacity-70"> · {r.min_level}+</span>}
                                                    </span>
                                                )
                                            })}
                                        </div>
                                    )}
                                </li>
                            )
                        })}
                    </ul>
                )}
                <div className="border-t border-slate-200 p-4">
                    <Link
                        to={`/project/create?team=${encodeURIComponent(team.id)}`}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline"
                    >
                        <span aria-hidden="true">+</span> Create a project for this team
                    </Link>
                </div>
            </section>
        </>
    )
}

// Team lead / admin: pick a user who isn't a member yet and add them
function AddMember({ team, members, onAdded, onMessage }: {
    team: Team
    members: Member[]
    onAdded: () => void
    onMessage: (msg: Message) => void
}) {
    const isAdmin = useAuth().user?.role === 'admin'
    const [users, setUsers] = useState<User[]>([])
    const [userId, setUserId] = useState('')
    const [adding, setAdding] = useState(false)

    useEffect(() => {
        // Admins get emails too, which helps tell people with the same name apart
        axios.get(isAdmin ? '/api/admin/users' : '/api/users').then(r => setUsers(r.data)).catch(() => setUsers([]))
    }, [isAdmin])

    const memberIds = new Set(members.map(m => m.id))
    const candidates = users
        .filter(u => !memberIds.has(u.id))
        .sort((a, b) => displayName(a).localeCompare(displayName(b)))

    const add = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!userId) return
        setAdding(true)
        try {
            await axios.post(`/api/teams/${team.id}/members`, { user_id: userId })
            const u = users.find(x => x.id === userId)
            onMessage({ text: `Added ${u ? displayName(u) : 'member'}.`, type: 'success' })
            setUserId('')
            onAdded()
        } catch (err) {
            onMessage({ text: apiError(err, 'Failed to add the member.'), type: 'error' })
        } finally {
            setAdding(false)
        }
    }

    return (
        <form onSubmit={add} className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 p-4">
            <label htmlFor="add-member" className="text-sm font-medium text-slate-700">Add member</label>
            <select
                id="add-member"
                value={userId}
                onChange={e => setUserId(e.target.value)}
                className="min-w-[16rem] flex-1 rounded border border-slate-300 bg-white px-3 py-2 text-sm"
            >
                <option value="">{candidates.length ? 'Choose a user…' : 'Everyone is already a member'}</option>
                {candidates.map(u => (
                    <option key={u.id} value={u.id}>{u.name && u.email ? `${u.name} (${u.email})` : displayName(u)}</option>
                ))}
            </select>
            <button type="submit" disabled={!userId || adding} className={button}>
                {adding ? 'Adding…' : 'Add'}
            </button>
        </form>
    )
}

// Lead / admin: add members from pasted CSV with an `email` column (POST /api/teams/:id/members/by-email, which
// matches emails on the server, since only admins can see them). A `team` column is optional: if present, only
// rows for this team are used, so server/db_bootstrap/team_members.csv can be pasted as it is. Saves straight away.
function ImportMembers({ team, onAdded }: { team: Team; onAdded: () => void }) {
    const importRows = async (rows: CsvRow[]): Promise<ImportResult> => {
        if (!('email' in rows[0])) return { error: 'The CSV needs an “email” column.' }
        const warnings: string[] = []
        const hasTeam = 'team' in rows[0]
        const sameTeam = (name: string) => normalizeTeamName(name).toLowerCase() === team.name.toLowerCase()
        const skipped = hasTeam ? rows.filter(r => r.team && !sameTeam(r.team)).length : 0
        const emails = rows
            .filter(r => !hasTeam || !r.team || sameTeam(r.team))
            .map(r => r.email)
            .filter(Boolean)
        if (skipped) warnings.push(`Skipped ${skipped} row${skipped === 1 ? '' : 's'} for other teams.`)
        if (!emails.length) return { error: 'No emails to add.', warnings }
        try {
            const { data } = await axios.post(`/api/teams/${team.id}/members/by-email`, { emails })
            const names = (list: { name: string | null }[]) => list.map(u => u.name || 'Unnamed user').join(', ')
            if (data.already.length) warnings.push(`Already members: ${names(data.already)}.`)
            if (data.not_found.length) warnings.push(`No account for: ${data.not_found.join(', ')}. They need to sign in once first.`)
            if (data.added.length) onAdded()
            return {
                success: data.added.length
                    ? `Added ${data.added.length} member${data.added.length === 1 ? '' : 's'}: ${names(data.added)}.`
                    : 'No new members added.',
                warnings,
            }
        } catch (err) {
            return { error: apiError(err, 'Failed to add the members.'), warnings }
        }
    }

    return (
        <CsvImport
            title="Add members from CSV"
            actionLabel="Add members"
            example={['email', 'ada@example.com', 'grace@example.com'].join('\n')}
            help={<>
                Paste CSV with an <code>email</code> column, one person per row. People are matched by the email on their
                account, ignoring case, and added straight away. Only people who have signed in at least once have an account.
                An optional <code>team</code> column limits the import to rows for this team.
            </>}
            onImport={importRows}
        />
    )
}
