// The app's name, in one place. Settings and data live in %APPDATA%\exiles-codex (see dataFolder in
// main/index.ts, which moves older data folders there).
export const APP_NAME = "Exile's Codex"
/** For the User-Agent the web services see: honest about what we are. */
export const APP_SLUG = 'exiles-codex'
export const USER_AGENT = `${APP_SLUG}/0.1 (personal overlay tool)`
/** Where releases are published (GitHub owner/repo); the updater checks its latest release. */
export const GITHUB_OWNER = 'aclethos'
export const GITHUB_REPO = 'Exiles-Codex'
/** The Application ID (a public number) of our application at discord.com/developers, whose name and
 *  picture the Discord status shows. Empty: the status can't be switched on. */
export const DISCORD_APP_ID = '1588096611479846966'
