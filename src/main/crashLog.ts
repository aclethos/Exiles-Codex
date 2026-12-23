// Crash log: a plain text file in the data folder that says when the app started, when it closed
// normally, and what went wrong. It stays on this PC; nothing is ever sent anywhere.
// A small marker file exists while the app runs. If it's still there at the next start, the last run
// stopped without closing: a crash, Task Manager, power loss, or the program that started it closing.
import { app, crashReporter } from 'electron'
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, release } from 'node:os'
import { join } from 'node:path'
import type { CrashLogStatus } from '../shared/types'
import { APP_NAME } from '../shared/brand'
import { dataPath } from './store'

const MAX_BYTES = 256 * 1024
const MAX_PROBLEMS = 50 // per run, so an error in a loop can't fill the disk
const KEEP_DUMPS = 5
const ALIVE_MS = 60_000

const file = (): string => dataPath('crash-log.txt')
const marker = (): string => dataPath('running.json')

const two = (n: number): string => String(n).padStart(2, '0')
function stamp(d = new Date()): string {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

/** Leave the Windows user name out, so the file can be shared: the home folder becomes "~". */
function scrub(text: string): string {
  const home = homedir()
  const forms = [home, home.replace(/\\/g, '/'), encodeURI(home.replace(/\\/g, '/')), home.replace(/\\/g, '\\\\')]
  return forms.reduce((t, f) => t.replace(new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '~'), text)
}

// Logging must never cause a problem of its own, so every file error here is ignored.
function write(kind: 'START' | 'CLOSED' | 'PROBLEM', text: string): void {
  try {
    const p = file()
    if (existsSync(p) && statSync(p).size > MAX_BYTES) {
      const old = readFileSync(p, 'utf8')
      const cut = old.indexOf('\n[', old.length - MAX_BYTES / 2)
      writeFileSync(p, old.slice(cut + 1), 'utf8')
    }
    appendFileSync(p, `[${stamp()}] ${kind} ${scrub(text).replace(/\r?\n/g, '\n    ')}\n`, 'utf8')
  } catch {
    /* ignored */
  }
}

let problems = 0
let last = ''
export function logProblem(what: string, detail?: unknown): void {
  const more = detail instanceof Error ? (detail.stack ?? detail.message) : detail === undefined ? '' : String(detail)
  const text = (more ? `${what}\n${more}` : what).slice(0, 6000)
  if (text === last || problems >= MAX_PROBLEMS) return
  last = text
  problems++
  write('PROBLEM', text)
}

function dumps(): { path: string; at: number }[] {
  try {
    const dir = app.getPath('crashDumps')
    return (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.dmp'))
      .map((f) => ({ path: join(dir, f), at: statSync(join(dir, f)).mtimeMs }))
      .sort((a, b) => b.at - a.at)
  } catch {
    return []
  }
}

function checkLastRun(): void {
  try {
    if (!existsSync(marker())) return
    const m = JSON.parse(readFileSync(marker(), 'utf8')) as { started: number; alive: number }
    // Only a dump saved after the marker's last update can belong to the stop itself.
    const dump = dumps().find((d) => d.at > m.alive)
    logProblem(
      `The last run (started ${stamp(new Date(m.started))}) stopped without closing normally. It was last seen running at ${stamp(new Date(m.alive))}.`,
      dump
        ? `A crash dump was saved at ${stamp(new Date(dump.at))}, so it probably crashed.`
        : 'No crash dump was saved, so it was probably closed from outside: Task Manager, a power loss, or the program it was started from closing.'
    )
  } catch {
    /* a damaged marker says nothing useful */
  }
}

/** Call once, before the app is ready, and only in the copy that holds the single-instance lock. */
export function startCrashLog(): void {
  // Saves a small dump next to the app's data if Chromium or Electron itself crashes. Never uploaded.
  crashReporter.start({ uploadToServer: false })
  checkLastRun()
  for (const d of dumps().slice(KEEP_DUMPS)) rmSync(d.path, { force: true })

  write('START', `${APP_NAME} ${app.getVersion()}${app.isPackaged ? '' : ' (development copy)'}, Windows ${release()}`)
  const started = Date.now()
  let closing = false
  const alive = (): void => {
    if (closing) return
    try {
      writeFileSync(marker(), JSON.stringify({ started, alive: Date.now() }))
    } catch {
      /* ignored */
    }
  }
  alive()
  setInterval(alive, ALIVE_MS).unref()

  const closed = (how: string): void => {
    if (closing) return
    closing = true
    write('CLOSED', how)
    rmSync(marker(), { force: true })
  }
  app.on('quit', () => closed('Closed normally.'))
  app.on('browser-window-created', (_e, w) => w.on('session-end', () => closed('Windows was shutting down or signing out.')))

  // The monitor only watches: Electron still shows its own error message as before.
  process.on('uncaughtExceptionMonitor', (e) => logProblem('An error in the main process:', e))
  process.on('unhandledRejection', (e) => {
    console.error(e)
    logProblem('A failed task in the main process:', e)
  })
  // A window or helper crash saves a dump too, while the app itself carries on: update the marker
  // once it's written, so that dump isn't blamed for a later stop.
  const survived = (): void => void setTimeout(alive, 2000).unref()
  app.on('render-process-gone', (_e, _wc, d) => {
    if (d.reason === 'clean-exit' || closing) return
    logProblem(`A window stopped working (${d.reason}, code ${d.exitCode}).`)
    survived()
  })
  app.on('child-process-gone', (_e, d) => {
    // The Path of Building engine is stopped on purpose when idle, which shows up as "killed".
    if (d.reason === 'clean-exit' || d.reason === 'killed' || closing) return
    logProblem(`A helper process stopped working: ${d.name ?? d.serviceName ?? d.type} (${d.reason}, code ${d.exitCode}).`)
    survived()
  })
}

export function crashLogStatus(): CrashLogStatus {
  try {
    const lines = readFileSync(file(), 'utf8').split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = /^\[([^\]]+)\] PROBLEM (.*)$/.exec(lines[i])
      if (m) return { last: { at: m[1], what: m[2] } }
    }
  } catch {
    /* no log yet */
  }
  return {}
}

export const crashLogFile = file
