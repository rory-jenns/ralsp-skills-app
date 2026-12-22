import React, { useId, useRef, useState } from 'react'

type Skill = { id: string; name: string; category_id: string | null }
type Category = { id: string; name: string }

// Skills grouped by category (categories by name, then "Uncategorised"), each group sorted by name; empty groups dropped
export function skillGroups(skills: Skill[], categories: Category[]): Group[] {
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
    return [
        ...[...categories].sort(byName).map(c => ({ label: c.name, skills: skills.filter(s => s.category_id === c.id).sort(byName) })),
        { label: 'Uncategorised', skills: skills.filter(s => !categories.some(c => c.id === s.category_id)).sort(byName) },
    ].filter(g => g.skills.length > 0)
}

export type Group = { label: string; skills: Skill[] }

// A type-to-search box for adding a skill to the search. Typing matches skill names or category names, so
// "data" finds a "Data" category's skills too. Skill-name matches come first (those at the start of a word
// before the rest), then category matches; focusing it while empty lists every skill by category, so it also works for browsing.
// Arrow keys move through the list, Enter adds the highlighted skill, Escape closes it.
export default function SkillSearch({ groups, onPick }: { groups: Group[]; onPick: (skillId: string) => void }) {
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
                className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm"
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
