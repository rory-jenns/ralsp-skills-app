import React, { useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import Alert from '../components/Alert'
import SkillCreateForms, { type Category, type Skill } from '../components/SkillCreateForms'

type UserSkill = { skill_id: string; level: Level }
type Group = { id: string; name: string; skills: Skill[] }

const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
type Level = typeof LEVELS[number]
type LevelCounts = Record<Level, number>
// Same chip colours as TeamPage: light to dark as the level rises
const LEVEL_CHIP: Record<Level, string> = {
    beginner: 'bg-slate-100 text-slate-700',
    intermediate: 'bg-sky-100 text-sky-800',
    advanced: 'bg-indigo-100 text-indigo-800',
    expert: 'bg-violet-100 text-violet-800',
}
const NO_COUNTS: LevelCounts = { beginner: 0, intermediate: 0, advanced: 0, expert: 0 }

// One small bubble per level, always in the same order so they line up down the page
function LevelBubbles({ counts }: { counts: LevelCounts }) {
    return (
        <span className="flex shrink-0 gap-1">
            {LEVELS.map(level => (
                <span
                    key={level}
                    title={`${counts[level]} ${level}`}
                    className={`min-w-[1.5rem] rounded-full px-1.5 text-center text-xs font-medium leading-5 ${LEVEL_CHIP[level]} ${counts[level] ? '' : 'opacity-40'}`}
                >
                    {counts[level]}
                </span>
            ))}
        </span>
    )
}

const card = 'rounded border border-slate-200 bg-white shadow-sm'
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

// Every skill, grouped by category, with how many people have it at each level. Readable without signing in.
export default function AllSkills() {
    const [categories, setCategories] = useState<Category[] | null>(null)
    const [skills, setSkills] = useState<Skill[]>([])
    const [people, setPeople] = useState<Map<string, LevelCounts>>(new Map())
    const [error, setError] = useState<string | null>(null)
    // Result of creating a skill or category
    const [result, setResult] = useState<{ text: string; type: 'error' | 'success' } | null>(null)
    const [query, setQuery] = useState('')

    useEffect(() => {
        Promise.all([axios.get('/api/categories'), axios.get('/api/skills'), axios.get('/api/user-skills')])
            .then(([cats, sks, userSkills]) => {
                // Each person counts once per skill, at their own level only (not cumulative)
                const counts = new Map<string, LevelCounts>()
                for (const us of userSkills.data as UserSkill[]) {
                    const c = counts.get(us.skill_id) ?? { ...NO_COUNTS }
                    if (us.level in c) c[us.level]++
                    counts.set(us.skill_id, c)
                }
                setPeople(counts)
                setSkills(sks.data)
                setCategories(cats.data)
            })
            .catch(() => setError('Failed to load skills and categories.'))
    }, [])

    // One group per category (including empty ones), then any uncategorised skills
    const groups = useMemo<Group[]>(() => {
        if (!categories) return []
        const known = new Set(categories.map(c => c.id))
        const list: Group[] = [...categories].sort(byName).map(c => ({
            id: c.id,
            name: c.name,
            skills: skills.filter(s => s.category_id === c.id).sort(byName),
        }))
        const loose = skills.filter(s => !s.category_id || !known.has(s.category_id)).sort(byName)
        if (loose.length) list.push({ id: '', name: 'Uncategorised', skills: loose })
        return list
    }, [categories, skills])

    // Filters by skill name, tag or category name. A category name match shows all its skills.
    const q = query.trim().toLowerCase()
    const shown = q
        ? groups
            .map(g => g.name.toLowerCase().includes(q) ? g : {
                ...g,
                skills: g.skills.filter(s => s.name.toLowerCase().includes(q) || s.tags.some(t => t.toLowerCase().includes(q))),
            })
            .filter(g => g.skills.length > 0)
        : groups

    return (
        <div className="space-y-4">
            <div className={`${card} flex flex-wrap items-center justify-between gap-3 p-6`}>
                <div>
                    <h2 className="text-2xl font-bold">All skills</h2>
                    <p className="text-slate-600">
                        {categories
                            ? `${skills.length} skill${skills.length === 1 ? '' : 's'} in ${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}.`
                            : 'Every skill, grouped by category.'}
                    </p>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
                        <span>Numbers show how many people have each skill at each level:</span>
                        {LEVELS.map(level => (
                            <span key={level} className={`rounded-full px-2 text-xs font-medium leading-5 ${LEVEL_CHIP[level]}`}>{level}</span>
                        ))}
                    </p>
                </div>
                <input
                    type="search"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Filter by skill, tag or category"
                    aria-label="Filter skills"
                    className="w-full rounded border border-slate-300 px-3 py-2 text-sm sm:w-72"
                />
            </div>

            <SkillCreateForms
                skills={skills}
                categories={categories ?? []}
                onSkillCreated={skill => setSkills(prev => [...prev, skill])}
                onCategoryCreated={category => setCategories(prev => [...(prev ?? []), category])}
                onResult={(text, type) => setResult({ text, type })}
            />
            <Alert type={result?.type} message={result?.text ?? null} />

            <Alert type="error" message={error} />
            {categories === null && !error && <p className="text-slate-500">Loading…</p>}
            {categories && groups.length === 0 && (
                <div className={`${card} p-6 text-slate-600`}>There are no skills or categories yet.</div>
            )}
            {q && groups.length > 0 && shown.length === 0 && (
                <div className={`${card} p-6 text-slate-600`}>No skills match “{query.trim()}”.</div>
            )}

            {shown.map(g => (
                <section key={g.id || 'uncategorised'} className={`${card} p-5`}>
                    <h3 className="flex items-baseline gap-2 text-lg font-semibold text-slate-900">
                        <span className={g.id ? '' : 'italic text-slate-600'}>{g.name}</span>
                        <span className="text-sm font-normal text-slate-500">{g.skills.length}</span>
                    </h3>
                    {g.skills.length === 0 ? (
                        <p className="mt-2 text-sm text-slate-500">No skills in this category yet.</p>
                    ) : (
                        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {g.skills.map(s => {
                                return (
                                    <li key={s.id} className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="font-medium text-slate-900">{s.name}</span>
                                            <LevelBubbles counts={people.get(s.id) ?? NO_COUNTS} />
                                        </div>
                                        {s.tags.length > 0 && (
                                            <div className="mt-1 flex flex-wrap gap-1">
                                                {s.tags.map(t => (
                                                    <span key={t} className="rounded bg-slate-200 px-1.5 py-0.5 text-xs text-slate-700">{t}</span>
                                                ))}
                                            </div>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </section>
            ))}
        </div>
    )
}
