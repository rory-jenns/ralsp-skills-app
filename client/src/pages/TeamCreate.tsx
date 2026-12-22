import React, { useState } from 'react'
import axios from 'axios'
import CsvImport, { type CsvRow, type ImportResult } from '../components/CsvImport'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { TeamNameHint } from './TeamPage'
import { normalizeTeamName, teamNameError, teamPath } from '../teamNames'

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const input = 'w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm'
const label = 'block text-sm font-medium text-slate-700'
const button = 'rounded bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50'

// /my-team/create: form to create a team. The creator becomes its lead (owner).
export default function TeamCreate() {
    const auth = useAuth()
    const navigate = useNavigate()
    const [name, setName] = useState('')
    const [description, setDescription] = useState('')
    const [joinTeam, setJoinTeam] = useState(true)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const nameError = teamNameError(name)

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to create a team.
            </div>
        )
    }
    const userId = auth.user.id

    // Fills the form from one pasted CSV row (same columns as server/db_bootstrap/teams.csv)
    const importTeam = (rows: CsvRow[]): ImportResult => {
        if (!('name' in rows[0])) return { error: 'The CSV needs a "name" column.' }
        if (rows.length > 1) return { error: `Found ${rows.length} teams; paste one team at a time.` }
        const row = rows[0]
        setName(row.name ?? '')
        if ('description' in row) setDescription(row.description)
        const ignored = Object.keys(row).filter(c => c !== 'name' && c !== 'description')
        return { warnings: ignored.length ? [`Ignored column(s): ${ignored.join(', ')}. Add members after creating the team.`] : [] }
    }

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        setError(null)
        setSaving(true)
        try {
            const { data: team } = await axios.post('/api/teams', { name: normalizeTeamName(name), description: description.trim() })
            let text = `Team “${team.name}” created. You are its lead.`
            if (joinTeam) {
                try {
                    await axios.post(`/api/teams/${team.id}/members`, { user_id: userId })
                } catch {
                    text += ' Adding you as a member failed; use Manage members to try again.'
                }
            }
            navigate(teamPath(team.name), { state: { message: { text, type: 'success' } } })
        } catch (err) {
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            setError((err as any)?.response?.data?.error || 'Failed to create the team.')
            setSaving(false)
        }
    }

    return (
        <div className="mx-auto max-w-2xl space-y-4">
            <Link to="/my-team" className="text-sm text-blue-600 hover:underline">← My teams</Link>

            <CsvImport
                title="Import a team from CSV"
                example={'name,description\nGround Segment,Ground stations and mission control software'}
                help={<>Paste CSV with a header row and one team: columns <code>name</code> and optionally <code>description</code>.</>}
                onImport={importTeam}
            />

            <form onSubmit={submit} className={`${card} space-y-5 p-6`}>
                <div>
                    <h2 className="text-2xl font-bold">Create a team</h2>
                    <p className="text-slate-600">You will be the team’s lead and can add members afterwards.</p>
                </div>

                <Alert type="error" message={error} />

                <label className={label}>
                    Name
                    <input
                        value={name}
                        onChange={e => setName(e.target.value)}
                        required
                        autoFocus
                        maxLength={100}
                        aria-invalid={!!(nameError && name.trim())}
                        aria-describedby="team-name-hint"
                        className={`${input} mt-1 ${nameError && name.trim() ? 'border-red-400' : ''}`}
                    />
                    <TeamNameHint id="team-name-hint" name={name} error={nameError} />
                </label>

                <label className={label}>
                    Description
                    <textarea value={description} onChange={e => setDescription(e.target.value)} rows={3} className={`${input} mt-1`} />
                </label>

                <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={joinTeam} onChange={e => setJoinTeam(e.target.checked)} className="h-4 w-4" />
                    Add me as a member of this team
                </label>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
                    <button type="button" onClick={() => navigate('/my-team')} className="rounded px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">
                        Cancel
                    </button>
                    <button type="submit" disabled={saving || !!nameError} className={button}>
                        {saving ? 'Creating…' : 'Create team'}
                    </button>
                </div>
            </form>
        </div>
    )
}
