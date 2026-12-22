// Team name rules and URL slugs. Mirrors NAME_RULES.teams and checkName() in server/src/names.js:
// keep the two in sync. The server is the authority; this gives instant feedback in forms.

const ALLOWED = /^[A-Za-z0-9 ,.\-_=+&'?!():]+$/
export const TEAM_NAME_ALLOWED_TEXT = "letters, numbers, spaces and , . - _ = + & ' ? ! ( ) :"
export const TEAM_NAME_MAX_LENGTH = 80
const RESERVED = new Set(['create']) // /my-team/create is the new-team form

// Trim, and collapse runs of whitespace to one space (the server does the same before saving)
export const normalizeTeamName = (name: string) => name.trim().replace(/\s+/g, ' ')

// URL form of a team name: whitespace becomes hyphens. "Data Science" -> "Data-Science"
export const teamSlug = (name: string) => normalizeTeamName(name).replace(/ /g, '-')

export const teamPath = (name: string) => `/my-team/${encodeURIComponent(teamSlug(name))}`

// Does this team match a slug from the URL? Case-insensitive, like the server's uniqueness check.
export const matchesSlug = (name: string, slug: string) =>
    teamSlug(name).toLowerCase() === teamSlug(slug).toLowerCase()

// Returns why a name is invalid, or null. Doesn't check uniqueness: only the server can.
export function teamNameError(raw: string): string | null {
    const name = normalizeTeamName(raw)
    if (!name) return 'Name is required'
    if (name.length > TEAM_NAME_MAX_LENGTH) return `Name must be at most ${TEAM_NAME_MAX_LENGTH} characters`
    if (!ALLOWED.test(name)) return `Name may only contain ${TEAM_NAME_ALLOWED_TEXT}`
    if (!/[A-Za-z0-9]/.test(name)) return 'Name must contain at least one letter or number'
    if (RESERVED.has(teamSlug(name).toLowerCase())) return `"${name}" is a reserved name`
    return null
}
