import React, { useEffect, useId, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth'
import Alert from '../components/Alert'
import { LEVELS, LEVEL_CHIP, RANK, type Level } from '../levels'

type User = { id: string; name: string | null; role: string }
type Skill = { id: string; name: string; category_id: string | null }
type Category = { id: string; name: string }
type UserSkill = { user_id: string; skill_id: string; level: Level }
// A skill filter: users must have this skill at min_level or above ('' = any level)
type Filter = { skill_id: string; min_level: Level | '' }

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const field = 'rounded border border-slate-300 bg-white px-3 py-2 text-sm'

// The skill filters live in the URL, e.g. ?skills=abc:advanced,def so a search can be shared or bookmarked
const parseFilters = (raw: string | null): Filter[] =>
    (raw || '').split(',').filter(Boolean).map(part => {
        const [skill_id, level = ''] = part.split(':')
        return { skill_id, min_level: (LEVELS as readonly string[]).includes(level) ? (level as Level) : '' }
    })
const formatFilters = (filters: Filter[]) =>
    filters.map(f => (f.min_level ? `${f.skill_id}:${f.min_level}` : f.skill_id)).join(',')

// Every user, searchable by name and by skills: a user matches when they have every chosen skill at or above
// its minimum level. Requires sign-in, since the users API does. Filtering happens in the browser.
export default function Users() {
    const auth = useAuth()
    const [params, setParams] = useSearchParams()
    const [users, setUsers] = useState<User[] | null>(null)
    const [skills, setSkills] = useState<Skill[]>([])
    const [categories, setCategories] = useState<Category[]>([])
    const [userSkills, setUserSkills] = useState<UserSkill[]>([])
    const [error, setError] = useState<string | null>(null)

    const query = params.get('q') ?? ''
    const filters = parseFilters(params.get('skills'))

    useEffect(() => {
        if (!auth.user) return
        Promise.all([axios.get('/api/users'), axios.get('/api/skills'), axios.get('/api/categories'), axios.get('/api/user-skills')])
            .then(([u, s, c, us]) => {
                setUsers(u.data)
                setSkills(s.data)
                setCategories(c.data)
                setUserSkills(us.data)
            })
            .catch(() => setError('Failed to load users.'))
    }, [auth.user])

    // Each user's skills, as skill id -> level
    const levelsByUser = useMemo(() => {
        const map = new Map<string, Map<string, Level>>()
        for (const us of userSkills) {
            if (!map.has(us.user_id)) map.set(us.user_id, new Map())
            map.get(us.user_id)!.set(us.skill_id, us.level)
        }
        return map
    }, [userSkills])

    const skillById = useMemo(() => new Map(skills.map(s => [s.id, s])), [skills])

    // Updates the URL; an empty value removes the parameter
    const setParam = (key: string, value: string) => {
        const next = new URLSearchParams(params)
        if (value) next.set(key, value)
        else next.delete(key)
        setParams(next, { replace: true })
    }
    const setFilters = (next: Filter[]) => setParam('skills', formatFilters(next))

    if (!auth.user) {
        return (
            <div className={`${card} p-6`}>
                <h2 className="text-2xl font-bold">Users</h2>
                <p className="mt-2 text-slate-600">
                    <Link to="/login" className="text-blue-600 hover:underline">Sign in</Link> to see users.
                </p>
            </div>
        )
    }

    // Ignore filters for skills that no longer exist (e.g. from an old link)
    const activeFilters = filters.filter(f => skillById.has(f.skill_id))
    const filteredIds = new Set(activeFilters.map(f => f.skill_id))
    const q = query.trim().toLowerCase()

    const results = (users ?? [])
        .filter(u => !q || (u.name || '').toLowerCase().includes(q))
        .map(u => {
            const mine = levelsByUser.get(u.id) ?? new Map<string, Level>()
            const meets = activeFilters.every(f => {
                const level = mine.get(f.skill_id)
                return level !== undefined && (!f.min_level || RANK[level] >= RANK[f.min_level])
            })
            // Rank by how strongly the filtered skills are held
            const strength = activeFilters.reduce((sum, f) => sum + (RANK[mine.get(f.skill_id) ?? ''] ?? 0), 0)
            return { user: u, mine, meets, strength }
        })
        .filter(r => r.meets)
        .sort((a, b) => b.strength - a.strength || (a.user.name || '').localeCompare(b.user.name || ''))

    // Skills to offer in the picker: not already filtered, grouped by category (uncategorised last)
    const byName = (a: Skill, b: Skill) => a.name.localeCompare(b.name)
    const offer = skills.filter(s => !filteredIds.has(s.id))
    const groups = [
        ...[...categories].sort((a, b) => a.name.localeCompare(b.name))
            .map(c => ({ label: c.name, skills: offer.filter(s => s.category_id === c.id).sort(byName) })),
        { label: 'Uncategorised', skills: offer.filter(s => !categories.some(c => c.id === s.category_id)).sort(byName) },
    ].filter(g => g.skills.length > 0)

    return (
        <div className="space-y-4">
            <div className={`${card} space-y-4 p-6`}>
                <div>
                    <h2 className="text-2xl font-bold">Users</h2>
                    <p className="text-slate-600">
                        Search by name, or add skills to find people who have all of them at or above the chosen level.
                    </p>
                </div>

                <div className="flex flex-col gap-3 md:flex-row">
                    <input
                        type="search"
                        value={query}
                        onChange={e => setParam('q', e.target.value)}
                        placeholder="Search by name"
                        aria-label="Search users by name"
                        className={`${field} md:w-72`}
                    />
                    <SkillSearch
                        groups={groups}
                        onPick={skillId => setFilters([...activeFilters, { skill_id: skillId, min_level: '' }])}
                    />
                    {(activeFilters.length > 0 || query) && (
                        <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} className="text-sm text-slate-600 hover:underline md:ml-auto">
                            Clear search
                        </button>
                    )}
                </div>

                {activeFilters.length > 0 && (
                    <ul className="flex flex-wrap gap-2" aria-label="Skills searched for">
                        {activeFilters.map(f => {
                            const name = skillById.get(f.skill_id)?.name ?? f.skill_id
                            return (
                                <li key={f.skill_id} className="flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 py-1 pl-3 pr-1 text-sm text-blue-900">
                                    <span className="font-medium">{name}</span>
                                    <select
                                        value={f.min_level}
                                        onChange={e => setFilters(activeFilters.map(x => (x.skill_id === f.skill_id ? { ...x, min_level: e.target.value as Level | '' } : x)))}
                                        aria-label={`Minimum level for ${name}`}
                                        className="rounded-full border-0 bg-transparent py-0 pl-1 pr-6 text-sm text-blue-900 focus:ring-2 focus:ring-blue-500"
                                    >
                                        <option value="">any level</option>
                                        {LEVELS.map(l => <option key={l} value={l}>{l}{l === 'expert' ? '' : '+'}</option>)}
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => setFilters(activeFilters.filter(x => x.skill_id !== f.skill_id))}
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

            <Alert type="error" message={error} />
            {users === null && !error && <p className="text-slate-500">Loading…</p>}

            {users && (
                <section className={card}>
                    <h3 className="border-b border-slate-200 p-4 text-sm text-slate-600">
                        {results.length === users.length
                            ? `${users.length} user${users.length === 1 ? '' : 's'}`
                            : `${results.length} of ${users.length} users match`}
                    </h3>
                    {results.length === 0 ? (
                        <p className="p-4 text-sm text-slate-500">No users match this search.</p>
                    ) : (
                        <ul className="divide-y divide-slate-200">
                            {results.map(({ user, mine }) => {
                                // Searched-for skills first, then the rest by level (highest first) and name
                                const entries = [...mine.entries()]
                                    .map(([skillId, level]) => ({ skillId, level, name: skillById.get(skillId)?.name ?? 'Unknown skill' }))
                                    .sort((a, b) =>
                                        Number(filteredIds.has(b.skillId)) - Number(filteredIds.has(a.skillId)) ||
                                        RANK[b.level] - RANK[a.level] || a.name.localeCompare(b.name))
                                return (
                                    <li key={user.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start">
                                        <div className="flex items-center gap-2 sm:w-56 sm:shrink-0">
                                            <Link to={`/user/${user.id}`} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">
                                                {user.name || 'Unnamed user'}
                                            </Link>
                                            {user.role === 'admin' && <span className="text-xs text-yellow-800">Admin</span>}
                                            {user.id === auth.user!.id && <span className="text-xs text-slate-500">(you)</span>}
                                        </div>
                                        <div className="flex flex-1 flex-wrap gap-1.5">
                                            {entries.length === 0 && <span className="text-sm text-slate-400">No skills registered</span>}
                                            {entries.map(e => (
                                                <span
                                                    key={e.skillId}
                                                    title={e.level}
                                                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${LEVEL_CHIP[e.level]} ${filteredIds.size && !filteredIds.has(e.skillId) ? 'opacity-50' : ''} ${filteredIds.has(e.skillId) ? 'ring-1 ring-blue-400' : ''}`}
                                                >
                                                    {e.name}
                                                </span>
                                            ))}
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

type Group = { label: string; skills: Skill[] }

// A type-to-search box for adding a skill to the search. Typing matches skill names or category names, so
// "data" finds a "Data" category's skills too. Skill-name matches come first (those at the start of a word
// before the rest), then category matches; focusing it while empty lists every skill by category, so it also works for browsing.
// Arrow keys move through the list, Enter adds the highlighted skill, Escape closes it.
function SkillSearch({ groups, onPick }: { groups: Group[]; onPick: (skillId: string) => void }) {
    const [text, setText] = useState('')
    const [open, setOpen] = useState(false)
    const [active, setActive] = useState(0)
    const listId = useId()
    const inputRef = useRef<HTMLInputElement>(null)

    const t = text.trim().toLowerCase()
    // Each option keeps its category, shown beside it; with no text, options stay in category order
    const options = groups
        .flatMap(g => g.skills.map(s => ({ skill: s, category: g.label })))
        .filter(o => !t || o.skill.name.toLowerCase().includes(t) || o.category.toLowerCase().includes(t))
    if (t) {
        const startsWord = (name: string) => name.toLowerCase().split(/[\s\-_/.]+/).some(w => w.startsWith(t))
        // 0: skill name starts a word, 1: skill name contains it, 2: only the category matches
        const score = (name: string) => (startsWord(name) ? 0 : name.toLowerCase().includes(t) ? 1 : 2)
        options.sort((a, b) =>
            score(a.skill.name) - score(b.skill.name) ||
            a.category.localeCompare(b.category) || a.skill.name.localeCompare(b.skill.name))
    }
    const categoryMatch = (category: string) => t !== '' && category.toLowerCase().includes(t)

    const pick = (skillId: string) => {
        onPick(skillId)
        setText('')
        setActive(0)
        inputRef.current?.focus()
    }

    const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setActive(i => Math.min(i + 1, options.length - 1))
        } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive(i => Math.max(i - 1, 0))
        } else if (e.key === 'Enter') {
            if (open && options[active]) {
                e.preventDefault()
                pick(options[active].skill.id)
            }
        } else if (e.key === 'Escape') {
            setOpen(false)
        }
    }

    const showList = open && (options.length > 0 || t !== '')
    return (
        <div className="relative md:w-72">
            <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={showList}
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={showList && options[active] ? `${listId}-${active}` : undefined}
                aria-label="Search for a skill to add"
                placeholder="+ Add a skill: search skills or categories"
                value={text}
                onChange={e => { setText(e.target.value); setActive(0); setOpen(true) }}
                onFocus={() => setOpen(true)}
                onBlur={() => setOpen(false)}
                onKeyDown={onKeyDown}
                className={`${field} w-full`}
            />
            {showList && (
                <ul id={listId} role="listbox" className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded border border-slate-200 bg-white py-1 text-sm shadow-lg">
                    {options.length === 0 && <li className="px-3 py-2 text-slate-500">No skills match “{text.trim()}”</li>}
                    {options.map((o, i) => (
                        <li
                            key={o.skill.id}
                            id={`${listId}-${i}`}
                            role="option"
                            aria-selected={i === active}
                            // mousedown (not click) so the input's blur doesn't close the list first
                            onMouseDown={e => { e.preventDefault(); pick(o.skill.id) }}
                            onMouseEnter={() => setActive(i)}
                            className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-1.5 ${i === active ? 'bg-blue-50 text-blue-900' : 'text-slate-800'}`}
                        >
                            <span>{o.skill.name}</span>
                            <span className={`shrink-0 text-xs ${categoryMatch(o.category) ? 'font-medium text-blue-700' : 'text-slate-400'}`}>{o.category}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
