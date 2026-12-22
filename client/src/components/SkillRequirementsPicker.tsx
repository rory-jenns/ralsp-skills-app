import React, { useState } from 'react'
import { LEVELS } from '../levels'

export type Skill = { id: string; name: string; category_id: string | null }
export type Category = { id: string; name: string }
export type Requirement = { skill_id: string; min_level: string }

const label = 'block text-sm font-medium text-slate-700'

type Props = {
    skills: Skill[]
    categories: Category[]
    requirements: Requirement[]
    onChange: (requirements: Requirement[]) => void
    // Hide the "Required skills" title visually (screen readers still get it) when a heading already says so
    hideLegend?: boolean
}

// Picks a project's required skills and their minimum levels: available skills grouped by category on the
// left, required skills with a level slider on the right (stacked on narrow screens; each column scrolls on
// its own). Used by the create form and the project page's skills editor. The parent owns the list.
export default function SkillRequirementsPicker({ skills, categories, requirements, onChange, hideLegend = false }: Props) {
    const [pickerOpen, setPickerOpen] = useState(true)
    const [collapsed, setCollapsed] = useState<Set<string>>(new Set()) // category labels that are minimised

    const skillName = (id: string) => skills.find(s => s.id === id)?.name ?? id
    const chosen = new Set(requirements.map(r => r.skill_id))
    const available = skills.filter(s => !chosen.has(s.id))

    // Skills not yet required, grouped by category (uncategorised last), sorted by name
    const byName = (a: Skill, b: Skill) => a.name.localeCompare(b.name)
    const groups = [
        ...categories.map(c => ({ label: c.name, skills: available.filter(s => s.category_id === c.id).sort(byName) })),
        { label: 'Uncategorised', skills: available.filter(s => !categories.some(c => c.id === s.category_id)).sort(byName) },
    ].filter(g => g.skills.length > 0)

    // Only count visible categories: one whose skills were all added is no longer shown
    const anyCollapsed = groups.some(g => collapsed.has(g.label))
    const toggleCategory = (label: string) =>
        setCollapsed(prev => {
            const next = new Set(prev)
            if (next.has(label)) next.delete(label)
            else next.add(label)
            return next
        })

    // Changes go to the parent through onChange; nothing is saved here
    const addRequirement = (skillId: string) =>
        onChange([...requirements, { skill_id: skillId, min_level: 'beginner' }])
    const removeRequirement = (skillId: string) =>
        onChange(requirements.filter(r => r.skill_id !== skillId))
    const setLevel = (skillId: string, level: string) =>
        onChange(requirements.map(r => (r.skill_id === skillId ? { ...r, min_level: level } : r)))

    return (
        <fieldset className="space-y-3">
            <legend className={hideLegend ? 'sr-only' : label}>Required skills</legend>
            <p className="text-xs text-slate-500">
                Click an available skill to require it, then slide to set the minimum level. Click a required skill to send it back.
            </p>

            {/* Side by side on wide screens, each column scrolling on its own; stacked otherwise */}
            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
                <div className="rounded border border-slate-200 bg-slate-50 lg:flex lg:max-h-[70vh] lg:flex-col">
                    <div className="flex items-center gap-2 px-3 py-2">
                        <button
                            type="button"
                            onClick={() => setPickerOpen(o => !o)}
                            aria-expanded={pickerOpen}
                            aria-controls="skill-picker"
                            className="flex flex-1 items-center gap-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700"
                        >
                            <Chevron open={pickerOpen} />
                            Available skills
                            <span className="font-normal normal-case tracking-normal text-slate-400">({available.length})</span>
                        </button>
                        {pickerOpen && groups.length > 1 && (
                            // Expand or collapse every category at once
                            <button
                                type="button"
                                onClick={() => setCollapsed(anyCollapsed ? new Set() : new Set(groups.map(g => g.label)))}
                                className="text-xs text-blue-600 hover:underline"
                            >
                                {anyCollapsed ? 'Expand all' : 'Collapse all'}
                            </button>
                        )}
                    </div>
                    {pickerOpen && (
                        <div id="skill-picker" className="border-t border-slate-200 p-3 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                            {skills.length === 0 ? (
                                <p className="text-sm text-slate-400">No skills exist yet.</p>
                            ) : groups.length === 0 ? (
                                <p className="text-sm text-slate-400">Every skill has been added.</p>
                            ) : (
                                <div className="space-y-2">
                                    {groups.map(g => {
                                        const open = !collapsed.has(g.label)
                                        const id = `skill-group-${g.label.replace(/\W+/g, '-')}`
                                        return (
                                            <div key={g.label}>
                                                <button
                                                    type="button"
                                                    onClick={() => toggleCategory(g.label)}
                                                    aria-expanded={open}
                                                    aria-controls={id}
                                                    className="flex items-center gap-1.5 py-1 text-sm font-medium text-slate-700 hover:text-slate-900"
                                                >
                                                    <Chevron open={open} />
                                                    {g.label}
                                                    <span className="font-normal text-slate-400">({g.skills.length})</span>
                                                </button>
                                                {open && (
                                                    <div id={id} className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-2 xl:grid-cols-3">
                                                        {g.skills.map(sk => (
                                                            <button
                                                                key={sk.id}
                                                                type="button"
                                                                onClick={() => addRequirement(sk.id)}
                                                                title={`Require ${sk.name}`}
                                                                className="truncate rounded border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                                                            >
                                                                <span aria-hidden="true" className="mr-1 text-slate-400">+</span>
                                                                {sk.name}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                <div className="lg:flex lg:max-h-[70vh] lg:flex-col">
                    <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 lg:py-2">
                        Required skills
                        <span className="ml-2 font-normal normal-case tracking-normal text-slate-400">({requirements.length})</span>
                    </div>
                    {requirements.length === 0 ? (
                        <p className="rounded border border-dashed border-slate-300 p-4 text-center text-sm text-slate-400">
                            No skills required yet.
                        </p>
                    ) : (
                        <ul className="divide-y divide-slate-200 rounded border border-slate-200 lg:min-h-0 lg:overflow-y-auto">
                            {requirements.map(r => {
                                const levelIndex = Math.max(0, LEVELS.indexOf(r.min_level as typeof LEVELS[number]))
                                return (
                                    <li key={r.skill_id} className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:gap-4 lg:flex-col lg:items-stretch lg:gap-2">
                                        <button
                                            type="button"
                                            onClick={() => removeRequirement(r.skill_id)}
                                            title="Click to remove"
                                            aria-label={`Remove ${skillName(r.skill_id)}`}
                                            className="group flex items-center gap-1.5 self-start rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800 hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:w-48 sm:shrink-0 sm:self-auto lg:w-auto lg:max-w-full lg:self-start"
                                        >
                                            <span className="truncate">{skillName(r.skill_id)}</span>
                                            <span aria-hidden="true" className="ml-auto opacity-50 group-hover:opacity-100">×</span>
                                        </button>
                                        <div className="w-full sm:flex-1">
                                            <LevelSlider
                                                value={levelIndex}
                                                onChange={i => setLevel(r.skill_id, LEVELS[i])}
                                                label={`Minimum level for ${skillName(r.skill_id)}`}
                                            />
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </div>
            </div>
        </fieldset>
    )
}

function Chevron({ open }: { open: boolean }) {
    return (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"
            className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}>
            <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
        </svg>
    )
}

// A thick, discrete slider with the level names inside the bar. Click or drag anywhere on it,
// or use the arrow keys / Home / End. The bar fills up to and including the chosen level.
function LevelSlider({ value, onChange, label }: { value: number; onChange: (index: number) => void; label: string }) {
    const last = LEVELS.length - 1

    const indexAt = (e: React.PointerEvent<HTMLDivElement>) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const i = Math.floor(((e.clientX - rect.left) / rect.width) * LEVELS.length)
        return Math.min(last, Math.max(0, i))
    }
    const pick = (i: number) => {
        if (i !== value) onChange(i)
    }

    const onKeyDown = (e: React.KeyboardEvent) => {
        const next =
            e.key === 'ArrowRight' || e.key === 'ArrowUp' ? value + 1
                : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? value - 1
                    : e.key === 'Home' ? 0
                        : e.key === 'End' ? last
                            : null
        if (next === null) return
        e.preventDefault()
        pick(Math.min(last, Math.max(0, next)))
    }

    return (
        <div
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={last}
            aria-valuenow={value}
            aria-valuetext={LEVELS[value]}
            onKeyDown={onKeyDown}
            onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId)
                pick(indexAt(e))
            }}
            onPointerMove={e => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(indexAt(e))
            }}
            // pan-y: horizontal drags move the slider, vertical swipes still scroll the page
            style={{ touchAction: 'pan-y' }}
            className="relative flex h-11 w-full shrink-0 cursor-pointer select-none overflow-hidden rounded-full border border-slate-300 bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
        >
            <div
                aria-hidden="true"
                className="absolute inset-y-0 left-0 rounded-full bg-blue-600 transition-[width] duration-150"
                style={{ width: `${((value + 1) / LEVELS.length) * 100}%` }}
            />
            {LEVELS.map((l, i) => (
                <span
                    key={l}
                    aria-hidden="true"
                    className={`relative z-10 flex flex-1 items-center justify-center text-xs capitalize transition-colors sm:text-sm ${i <= value ? 'text-white' : 'text-slate-500'} ${i === value ? 'font-semibold' : ''} ${i === 0 ? '' : i <= value ? 'border-l border-white/30' : 'border-l border-slate-300'}`}
                >
                    {l}
                </span>
            ))}
        </div>
    )
}
