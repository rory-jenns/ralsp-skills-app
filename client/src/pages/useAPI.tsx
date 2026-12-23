import React, { useState } from 'react'
import axios from 'axios'
import { useAuth } from '../auth'

// One row per route in server/src/ (one router file per resource). Keep this list in sync when routes change.

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'
type FieldKind = 'text' | 'tags' | 'json'
type Field = {
    name: string
    in: 'path' | 'query' | 'body'
    kind?: FieldKind // body only: tags = comma list sent as an array, json = parsed before sending
    options?: string[] // renders a drop-down instead of a text box
    placeholder?: string
}
type Endpoint = {
    method: Method
    path: string
    auth?: 'user' | 'admin'
    description: string
    fields?: Field[]
}

const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert']
const id = (name = 'id'): Field => ({ name, in: 'path' })

const ENDPOINTS: { group: string; endpoints: Endpoint[] }[] = [
    {
        group: 'Auth',
        endpoints: [
            { method: 'GET', path: '/api/auth/me', auth: 'user', description: 'The signed-in user' },
            {
                method: 'POST', path: '/api/auth/github', description: 'Exchange a GitHub OAuth code for a token',
                fields: [{ name: 'code', in: 'body' }],
            },
        ],
    },
    {
        group: 'Teams',
        endpoints: [
            { method: 'GET', path: '/api/teams', description: 'List teams, with member_count' },
            { method: 'GET', path: '/api/teams/:id', description: 'Get a team', fields: [id()] },
            {
                method: 'POST', path: '/api/teams', auth: 'user', description: 'Create a team',
                fields: [{ name: 'name', in: 'body' }, { name: 'description', in: 'body' }],
            },
            {
                method: 'PUT', path: '/api/teams/:id', auth: 'user', description: 'Update a team (owner or admin; names are unique)',
                fields: [id(), { name: 'name', in: 'body' }, { name: 'description', in: 'body' }],
            },
            { method: 'DELETE', path: '/api/teams/:id', auth: 'user', description: 'Delete a team (owner or admin)', fields: [id()] },
        ],
    },
    {
        group: 'Team membership',
        endpoints: [
            { method: 'GET', path: '/api/teams/:id/members', description: 'A team’s members', fields: [id()] },
            { method: 'GET', path: '/api/users/:id/teams', description: 'The teams a user belongs to', fields: [id()] },
            {
                method: 'GET', path: '/api/teams/:id/overview', auth: 'user',
                description: 'Members with skills, aggregated team skills and team projects (members, lead or admin)', fields: [id()],
            },
            {
                method: 'POST', path: '/api/teams/:id/members', auth: 'user', description: 'Add a member (self, team owner or admin)',
                fields: [id(), { name: 'user_id', in: 'body' }],
            },
            {
                method: 'DELETE', path: '/api/teams/:id/members/:userId', auth: 'user', description: 'Remove a member (self, team owner or admin)',
                fields: [id(), id('userId')],
            },
            {
                method: 'POST', path: '/api/teams/:id/members/by-email', auth: 'user', description: 'Add members by email (lead or admin); reports already-members and unknown emails',
                fields: [id(), { name: 'emails', in: 'body', kind: 'json', placeholder: '["ada@example.com","grace@example.com"]' }],
            },
        ],
    },
    {
        group: 'Users',
        endpoints: [
            { method: 'GET', path: '/api/users', auth: 'user', description: 'List users (no emails), optionally only members of a team', fields: [{ name: 'team_id', in: 'query' }] },
            { method: 'GET', path: '/api/users/:id', auth: 'user', description: 'Get a user (no email)', fields: [id()] },
            {
                method: 'GET', path: '/api/admin/users', auth: 'admin', description: 'List users with emails, optionally only members of a team',
                fields: [{ name: 'team_id', in: 'query' }],
            },
            { method: 'GET', path: '/api/admin/users/:id', auth: 'admin', description: 'Get a user with email', fields: [id()] },
            {
                method: 'POST', path: '/api/users', auth: 'admin', description: 'Create a user',
                fields: [
                    { name: 'name', in: 'body' },
                    { name: 'email', in: 'body' },
                    { name: 'role', in: 'body', options: ['user', 'admin'] },
                ],
            },
            {
                method: 'PUT', path: '/api/users/:id', auth: 'user', description: 'Update a user (self or admin; role is admin only)',
                fields: [
                    id(),
                    { name: 'name', in: 'body' },
                    { name: 'email', in: 'body' },
                    { name: 'role', in: 'body', options: ['user', 'admin'] },
                ],
            },
            { method: 'DELETE', path: '/api/users/:id', auth: 'admin', description: 'Delete a user', fields: [id()] },
        ],
    },
    {
        group: 'Categories',
        endpoints: [
            { method: 'GET', path: '/api/categories', description: 'List categories' },
            { method: 'POST', path: '/api/categories', auth: 'user', description: 'Create a category (names are unique)', fields: [{ name: 'name', in: 'body' }] },
            { method: 'DELETE', path: '/api/categories/:id', auth: 'admin', description: 'Delete a category', fields: [id()] },
        ],
    },
    {
        group: 'Skills',
        endpoints: [
            {
                method: 'GET', path: '/api/skills', description: 'List skills, optionally filtered',
                fields: [{ name: 'category_id', in: 'query' }, { name: 'q', in: 'query', placeholder: 'name or tag' }],
            },
            { method: 'GET', path: '/api/skills/:id', description: 'Get a skill', fields: [id()] },
            {
                method: 'POST', path: '/api/skills', auth: 'user', description: 'Create a skill',
                fields: [
                    { name: 'name', in: 'body' },
                    { name: 'category_id', in: 'body' },
                    { name: 'tags', in: 'body', kind: 'tags', placeholder: 'tag1, tag2' },
                ],
            },
            {
                method: 'PUT', path: '/api/skills/:id', auth: 'admin', description: 'Update a skill',
                fields: [
                    id(),
                    { name: 'name', in: 'body' },
                    { name: 'category_id', in: 'body' },
                    { name: 'tags', in: 'body', kind: 'tags', placeholder: 'tag1, tag2' },
                ],
            },
            { method: 'DELETE', path: '/api/skills/:id', auth: 'admin', description: 'Delete a skill', fields: [id()] },
        ],
    },
    {
        group: 'Projects',
        endpoints: [
            { method: 'GET', path: '/api/projects', description: 'List projects' },
            { method: 'GET', path: '/api/projects/:id', description: 'Get a project', fields: [id()] },
            {
                method: 'POST', path: '/api/projects', auth: 'user', description: 'Create a project, with its required skills in one go',
                fields: [
                    { name: 'name', in: 'body' },
                    { name: 'summary', in: 'body' },
                    { name: 'owner_team_id', in: 'body' },
                    { name: 'status', in: 'body' },
                    { name: 'required_skills', in: 'body', kind: 'json', placeholder: '[{"skill_id":"…","min_level":"advanced"}]' },
                ],
            },
            {
                method: 'PUT', path: '/api/projects/:id', auth: 'user', description: 'Update a project’s details (owner or admin; skills have their own endpoints)',
                fields: [
                    id(),
                    { name: 'name', in: 'body' },
                    { name: 'summary', in: 'body' },
                    { name: 'owner_team_id', in: 'body' },
                    { name: 'status', in: 'body' },
                ],
            },
            { method: 'DELETE', path: '/api/projects/:id', auth: 'user', description: 'Delete a project (owner or admin)', fields: [id()] },
            {
                method: 'PUT', path: '/api/projects/:id/owner', auth: 'user', description: 'Transfer ownership to another user (owner or admin)',
                fields: [id(), { name: 'user_id', in: 'body' }],
            },
            { method: 'GET', path: '/api/projects/:id/skills', description: 'A project’s required skills, with names', fields: [id()] },
            {
                method: 'PUT', path: '/api/projects/:id/skills', auth: 'user', description: 'Replace all required skills (owner or admin; [] clears them)',
                fields: [id(), { name: 'required_skills', in: 'body', kind: 'json', placeholder: '[{"skill_id":"…","min_level":"advanced"}]' }],
            },
            {
                method: 'POST', path: '/api/projects/:id/skills', auth: 'user', description: 'Add one required skill (owner or admin)',
                fields: [id(), { name: 'skill_id', in: 'body' }, { name: 'min_level', in: 'body', options: LEVELS }],
            },
            {
                method: 'PUT', path: '/api/projects/:id/skills/:skillId', auth: 'user', description: 'Change one required skill’s minimum level (owner or admin)',
                fields: [id(), id('skillId'), { name: 'min_level', in: 'body', options: LEVELS }],
            },
            {
                method: 'DELETE', path: '/api/projects/:id/skills/:skillId', auth: 'user', description: 'Remove one required skill (owner or admin)',
                fields: [id(), id('skillId')],
            },
            { method: 'POST', path: '/api/projects/:id/match', description: 'Rank users against the project’s required skills', fields: [id()] },
        ],
    },
    {
        group: 'User skills',
        endpoints: [
            { method: 'GET', path: '/api/users/:id/skills', description: 'A user’s skills', fields: [id()] },
            {
                method: 'POST', path: '/api/users/:id/skills', auth: 'user', description: 'Add a skill to a user (self or admin)',
                fields: [id(), { name: 'skill_id', in: 'body' }, { name: 'level', in: 'body', options: LEVELS }],
            },
            {
                method: 'GET', path: '/api/user-skills', description: 'List user-skill entries, optionally filtered',
                fields: [{ name: 'user_id', in: 'query' }, { name: 'skill_id', in: 'query' }],
            },
            {
                method: 'PUT', path: '/api/user-skills/:id', auth: 'user', description: 'Change an entry’s level (owner or admin)',
                fields: [id(), { name: 'level', in: 'body', options: LEVELS }],
            },
            { method: 'DELETE', path: '/api/user-skills/:id', auth: 'user', description: 'Remove an entry (owner or admin)', fields: [id()] },
        ],
    },
    {
        group: 'Ignored skills',
        endpoints: [
            { method: 'GET', path: '/api/users/:id/ignored-skills', description: 'A user’s ignored skill ids', fields: [id()] },
            {
                method: 'POST', path: '/api/users/:id/ignored-skills', auth: 'user', description: 'Ignore a skill (self or admin)',
                fields: [id(), { name: 'skill_id', in: 'body' }],
            },
            {
                method: 'DELETE', path: '/api/users/:id/ignored-skills/:skillId', auth: 'user', description: 'Un-ignore one skill (self or admin)',
                fields: [id(), id('skillId')],
            },
            { method: 'DELETE', path: '/api/users/:id/ignored-skills', auth: 'user', description: 'Un-ignore all skills (self or admin)', fields: [id()] },
        ],
    },
    {
        group: 'Bulk create (by name)',
        endpoints: [
            {
                method: 'POST', path: '/api/admin/bulk/categories', auth: 'admin', description: 'Create many categories (names must be new)',
                fields: [{ name: 'categories', in: 'body', kind: 'json', placeholder: '["Programming","Design"]' }],
            },
            {
                method: 'POST', path: '/api/admin/bulk/skills', auth: 'admin', description: 'Create many skills; category by name',
                fields: [{ name: 'skills', in: 'body', kind: 'json', placeholder: '[{"name":"Python","category":"Programming","tags":["backend"]}]' }],
            },
            {
                method: 'POST', path: '/api/admin/bulk/teams', auth: 'admin', description: 'Create many teams; lead and members by email',
                fields: [{ name: 'teams', in: 'body', kind: 'json', placeholder: '[{"name":"Ground Segment","lead":"a@x.com","members":["b@x.com"]}]' }],
            },
            {
                method: 'POST', path: '/api/admin/bulk/projects', auth: 'admin', description: 'Create many projects; team, owner and skills by name/email',
                fields: [{ name: 'projects', in: 'body', kind: 'json', placeholder: '[{"name":"Mission X","team":"Ground Segment","required_skills":[{"skill":"Python","min_level":"advanced"}]}]' }],
            },
            {
                method: 'POST', path: '/api/admin/bulk/user-skills', auth: 'admin', description: 'Give many users skills; user by email, skill by name',
                fields: [{ name: 'user_skills', in: 'body', kind: 'json', placeholder: '[{"email":"a@x.com","skill":"Python","level":"advanced"}]' }],
            },
        ],
    },
    {
        group: 'Search',
        endpoints: [
            {
                method: 'GET', path: '/api/search', description: 'Search everything, or one type',
                fields: [
                    { name: 'q', in: 'query', placeholder: 'users match on name only' },
                    { name: 'type', in: 'query', options: ['all', 'users', 'skills', 'projects', 'teams', 'categories'] },
                ],
            },
        ],
    },    {
        group: 'Stats',
        endpoints: [
            {
                method: 'GET', path: '/api/stats/skills', description: 'Top skills by requested score (sum of required levels) and missing score (sum of shortfalls below the team’s best level)',
                fields: [{ name: 'limit', in: 'query', placeholder: '6 (1–100)' }],
            },
        ],
    },
]

const METHOD_STYLE: Record<Method, string> = {
    GET: 'bg-emerald-100 text-emerald-800',
    POST: 'bg-blue-100 text-blue-800',
    PUT: 'bg-amber-100 text-amber-800',
    DELETE: 'bg-red-100 text-red-800',
}

type Result = { status: number | string; ok: boolean; body: unknown }

function EndpointRow({ endpoint }: { endpoint: Endpoint }) {
    const fields = endpoint.fields ?? []
    const [values, setValues] = useState<Record<string, string>>({})
    const [sending, setSending] = useState(false)
    const [result, setResult] = useState<Result | null>(null)

    const missingPath = fields.some(f => f.in === 'path' && !values[f.name]?.trim())

    const send = async (e: React.FormEvent) => {
        e.preventDefault()
        let url = endpoint.path
        const params: Record<string, string> = {}
        const body: Record<string, unknown> = {}
        try {
            for (const f of fields) {
                const raw = values[f.name]?.trim() ?? ''
                if (f.in === 'path') url = url.replace(`:${f.name}`, encodeURIComponent(raw))
                else if (!raw) continue // blank optional fields are left out
                else if (f.in === 'query') params[f.name] = raw
                else if (f.kind === 'tags') body[f.name] = raw.split(',').map(t => t.trim()).filter(Boolean)
                else if (f.kind === 'json') body[f.name] = JSON.parse(raw)
                else body[f.name] = raw
            }
        } catch {
            setResult({ status: 'Invalid JSON', ok: false, body: 'One of the JSON fields could not be parsed.' })
            return
        }

        setSending(true)
        try {
            const res = await axios.request({
                method: endpoint.method,
                url,
                params,
                data: endpoint.method === 'GET' || endpoint.method === 'DELETE' ? undefined : body,
            })
            setResult({ status: res.status, ok: true, body: res.data })
        } catch (error: any) {
            setResult({
                status: error.response?.status ?? 'Network error',
                ok: false,
                body: error.response?.data ?? error.message,
            })
        } finally {
            setSending(false)
        }
    }

    return (
        <>
            <tr className="border-t border-slate-200 align-top">
                <td className="p-3">
                    <span className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${METHOD_STYLE[endpoint.method]}`}>
                        {endpoint.method}
                    </span>
                </td>
                <td className="p-3">
                    <div className="font-mono text-sm">{endpoint.path}</div>
                    <div className="text-sm text-slate-500">{endpoint.description}</div>
                    {endpoint.auth && (
                        <span className={`mt-1 inline-block text-xs font-normal uppercase tracking-wide ${endpoint.auth === 'admin' ? 'text-yellow-800' : 'text-slate-500'}`}>
                            {endpoint.auth === 'admin' ? 'admin' : 'sign-in required'}
                        </span>
                    )}
                </td>
                <td className="p-3">
                    <form id={`form-${endpoint.method}-${endpoint.path}`} onSubmit={send} className="flex flex-wrap gap-2">
                        {fields.map(f => {
                            const label = `${f.name} (${f.in})`
                            const common = {
                                value: values[f.name] ?? '',
                                'aria-label': label,
                                title: label,
                                className: 'rounded border border-slate-300 px-3 py-2 text-sm',
                            }
                            return f.options ? (
                                <select key={f.name} {...common} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))}>
                                    <option value="">{f.name}</option>
                                    {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                                </select>
                            ) : (
                                <input
                                    key={f.name}
                                    type="text"
                                    {...common}
                                    onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))}
                                    placeholder={f.placeholder ? `${f.name}: ${f.placeholder}` : f.in === 'path' ? `${f.name} (required)` : f.name}
                                    className={`${common.className} ${f.kind === 'json' ? 'min-w-[16rem] flex-1 font-mono' : 'w-40'}`}
                                />
                            )
                        })}
                        {fields.length === 0 && <span className="py-2 text-sm text-slate-400">No inputs</span>}
                    </form>
                </td>
                <td className="p-3 text-right">
                    <button
                        type="submit"
                        form={`form-${endpoint.method}-${endpoint.path}`}
                        disabled={sending || missingPath}
                        className="shrink-0 rounded bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {sending ? 'Sending…' : 'Send'}
                    </button>
                </td>
            </tr>
            {result && (
                <tr>
                    <td colSpan={4} className="px-3 pb-3">
                        <div className={`rounded border ${result.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
                            <div className="flex items-center justify-between px-3 py-1 text-xs font-semibold">
                                <span className={result.ok ? 'text-emerald-800' : 'text-red-800'}>{result.status}</span>
                                <button type="button" onClick={() => setResult(null)} className="text-slate-500 hover:text-slate-700">
                                    Clear
                                </button>
                            </div>
                            <pre className="max-h-64 overflow-auto px-3 pb-3 text-xs">
                                {typeof result.body === 'string' ? result.body : JSON.stringify(result.body, null, 2)}
                            </pre>
                        </div>
                    </td>
                </tr>
            )}
        </>
    )
}

export default function UseAPI() {
    const auth = useAuth()
    return (
        <div className="space-y-4">
            <div className="rounded border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-2xl font-bold">Use the API</h2>
                <p className="text-slate-600">
                    Every API call the server offers. Fill in a row and press Send; the response appears beneath it.
                    Calls are sent as {auth.user ? <strong>{auth.user.name}</strong> : 'a signed-out visitor'}
                    {auth.user?.role === 'admin' ? ' (admin)' : ''}. Blank optional fields are left out of the request.
                </p>
            </div>

            {ENDPOINTS.map(({ group, endpoints }) => (
                <div key={group} className="overflow-x-auto rounded border border-slate-200 bg-white shadow-sm">
                    <table className="w-full text-left">
                        <caption className="p-3 text-left font-semibold">{group}</caption>
                        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                            <tr>
                                <th className="w-20 p-3">Method</th>
                                <th className="w-72 p-3">Endpoint</th>
                                <th className="p-3">Inputs</th>
                                <th className="w-24 p-3" />
                            </tr>
                        </thead>
                        <tbody>
                            {endpoints.map(ep => (
                                <EndpointRow key={`${ep.method} ${ep.path}`} endpoint={ep} />
                            ))}
                        </tbody>
                    </table>
                </div>
            ))}
        </div>
    )
}
