// Path of Building's engine, run in a worker process (worker.ts) and started on first use.
// Requests are JSON in, JSON out, one at a time. Each request carries the whole build, so the engine
// keeps nothing between them: it is stopped after a few idle minutes to give back its memory
// (about 300 MB) and starts again on the next request.
import { app, utilityProcess, type UtilityProcess } from 'electron'
import { join } from 'path'

let proc: UtilityProcess | null = null
// POE_COMPANION_POB_IDLE_MS shortens it for the self-test.
const IDLE_MS = Number(process.env['POE_COMPANION_POB_IDLE_MS']) || 3 * 60_000
let idleTimer: NodeJS.Timeout | null = null
/** Once nothing is waiting, stop the engine after IDLE_MS without requests. */
function armIdle(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  if (!proc || waiting.size) return
  idleTimer = setTimeout(() => {
    idleTimer = null
    if (proc && !waiting.size) stopPob()
  }, IDLE_MS)
  idleTimer.unref()
}
let nextId = 1
const waiting = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void; timer: NodeJS.Timeout }>()

export function vendorDir(): string {
  return join(app.getAppPath(), 'vendor')
}

function ensure(): UtilityProcess {
  if (proc) return proc
  const p = utilityProcess.fork(join(__dirname, 'pobWorker.js'), [vendorDir(), join(app.getPath('userData'), 'pob')], {
    serviceName: 'Path of Building engine',
    stdio: 'ignore'
  })
  p.on('message', (m: { id: number; res: { ok?: boolean; data?: unknown; error?: string } }) => {
    const w = waiting.get(m.id)
    if (!w) return
    waiting.delete(m.id)
    clearTimeout(w.timer)
    if (m.res && m.res.ok) w.ok(m.res.data)
    else w.fail(new Error(m.res?.error ?? 'Path of Building gave no answer'))
    armIdle()
  })
  p.on('exit', () => {
    if (proc !== p) return // an engine stopped while idle; a newer one may be running
    proc = null
    for (const [, w] of waiting) {
      clearTimeout(w.timer)
      w.fail(new Error('The Path of Building engine stopped'))
    }
    waiting.clear()
  })
  proc = p
  return p
}

/** One request to Path of Building (starting it takes a few seconds the first time). */
export function pob<T>(req: Record<string, unknown>, timeoutMs = 60000): Promise<T> {
  const p = ensure()
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  const id = nextId++
  return new Promise<T>((ok, fail) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      fail(new Error('Path of Building took too long'))
      p.kill() // a stuck calculation: start fresh next time
    }, timeoutMs)
    waiting.set(id, { ok: ok as (v: unknown) => void, fail, timer })
    p.postMessage({ id, req })
  })
}

export function stopPob(): void {
  if (idleTimer) clearTimeout(idleTimer)
  idleTimer = null
  proc?.kill()
  proc = null
}
