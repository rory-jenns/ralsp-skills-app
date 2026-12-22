import React, { useEffect, useState } from 'react'
import axios from 'axios'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { useFlash } from '../flash'
import { teamPath } from '../teamNames'

type Team = { id: string; name: string; description?: string | null; owner_id?: string | null; member_count: number }
type MyTeam = Team & { isLead: boolean; isMember: boolean }

const card = 'rounded border border-slate-200 bg-white shadow-sm'

// Landing page: the teams the signed-in user leads or belongs to
export default function MyTeams() {
    const auth = useAuth()
    const [teams, setTeams] = useState<MyTeam[] | null>(null)
    const [error, setError] = useState<string | null>(null)
    const flash = useFlash()

    useEffect(() => {
        const userId = auth.user?.id
        if (!userId) return
        Promise.all([axios.get('/api/teams'), axios.get(`/api/users/${userId}/teams`)])
            .then(([all, mine]) => {
                const memberOf = new Set((mine.data as Team[]).map(t => t.id))
                setTeams(
                    (all.data as Team[])
                        .map(t => ({ ...t, isLead: t.owner_id === userId, isMember: memberOf.has(t.id) }))
                        .filter(t => t.isLead || t.isMember)
                        // Teams you lead first, then by name
                        .sort((a, b) => Number(b.isLead) - Number(a.isLead) || a.name.localeCompare(b.name))
                )
            })
            .catch(() => setError('Failed to load your teams.'))
    }, [auth.user?.id])

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <h2 className="text-2xl font-bold">My teams</h2>
                <p className="mt-2 text-slate-600">
                    <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to see your teams.
                </p>
            </div>
        )
    }

    return (
        <div className="space-y-4">
            <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-6`}>
                <div>
                    <h2 className="text-2xl font-bold">My teams</h2>
                    <p className="text-slate-600">Teams you lead or are a member of.</p>
                </div>
                <Link to="/my-team/create" className="rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700">
                    + Create a team
                </Link>
            </div>

            <Alert type={flash?.type} message={flash?.text ?? null} />
            <Alert type="error" message={error} />
            {teams === null && !error && <p className="text-slate-500">Loading…</p>}
            {teams?.length === 0 && (
                <div className={`${card} p-6 text-slate-600`}>You don’t lead or belong to any teams yet.</div>
            )}

            {teams && teams.length > 0 && (
                <ul className="grid gap-4 sm:grid-cols-2">
                    {teams.map(t => (
                        <li key={t.id}>
                            <Link
                                to={teamPath(t.name)}
                                className={`${card} block h-full p-5 transition hover:border-slate-300 hover:shadow`}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <span className="text-lg font-semibold text-slate-900">{t.name}</span>
                                    <span className="flex shrink-0 gap-1.5">
                                        {t.isLead && <span className="rounded bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800">Lead</span>}
                                        {t.isMember && <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">Member</span>}
                                    </span>
                                </div>
                                {t.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{t.description}</p>}
                                <p className="mt-3 text-sm text-slate-500">
                                    {t.member_count} {t.member_count === 1 ? 'member' : 'members'}
                                </p>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
