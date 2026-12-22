// Skill levels and their colours, shared by every page that shows levels. Mirrors LEVEL_RANK in server/src/config.js.

export const LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const
export type Level = typeof LEVELS[number]
export const RANK: Record<string, number> = { beginner: 1, intermediate: 2, advanced: 3, expert: 4 }

// Ordinal scale: light to dark as the level rises
export const LEVEL_COLOR: Record<Level, string> = {
    beginner: 'bg-slate-300',
    intermediate: 'bg-sky-400',
    advanced: 'bg-indigo-500',
    expert: 'bg-violet-800',
}
// Chips and bubbles: tinted background with matching text
export const LEVEL_CHIP: Record<Level, string> = {
    beginner: 'bg-slate-100 text-slate-700',
    intermediate: 'bg-sky-100 text-sky-800',
    advanced: 'bg-indigo-100 text-indigo-800',
    expert: 'bg-violet-100 text-violet-800',
}
