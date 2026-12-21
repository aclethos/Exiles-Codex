// The app's name, in one place. The package name (poe2-companion) stays as it is: it decides where
// settings and data live (%APPDATA%\poe2-companion), so changing it would lose them.
export const APP_NAME = "Exile's Codex"
/** For the User-Agent the web services see: honest about what we are. */
export const APP_SLUG = 'exiles-codex'
export const USER_AGENT = `${APP_SLUG}/0.1 (personal overlay tool)`
/** Where releases are published (GitHub owner/repo); the updater checks its latest release. */
export const GITHUB_OWNER = 'aclethos'
export const GITHUB_REPO = 'Exiles-Codex'
