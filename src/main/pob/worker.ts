// Runs in its own process (Electron utilityProcess): Path of Building's calculation code on
// LuaJIT, loaded from vendor/pob-poe2 through koffi. Kept apart from the main process so a slow
// calculation never stalls the overlay, and a crash only takes this process down.
//   argv: <vendor folder> <user folder for PoB's settings>
import { readFileSync, mkdirSync } from 'fs'
import { join } from 'path'

type Fn = (...a: unknown[]) => unknown
const [vendor, userPath] = process.argv.slice(-2)
const root = join(vendor, 'pob-poe2')
let lua: { L: unknown; getfield: Fn; pushlstring: Fn; pcall: Fn; tolstring: Fn; settop: Fn } | null = null
const GLOBALS = -10002 // LUA_GLOBALSINDEX (Lua 5.1 / LuaJIT)

function start(): void {
  if (lua) return
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const koffi = require('koffi')
  process.chdir(root) // PoB loads its files relative to its own folder
  mkdirSync(userPath, { recursive: true })
  const linux = process.platform === 'linux' // its libraries: vendor/linux
  const lib = linux ? koffi.load(join(vendor, 'linux', 'lua51.so'), { global: true }) : koffi.load(join(root, 'lua51.dll')) // global: lua-utf8 looks for it there
  const f = {
    newstate: lib.func('void* luaL_newstate()'),
    openlibs: lib.func('void luaL_openlibs(void* L)'),
    loadbuffer: lib.func('int luaL_loadbuffer(void* L, const char* buf, size_t sz, const char* name)'),
    pcall: lib.func('int lua_pcall(void* L, int nargs, int nresults, int errfunc)'),
    tolstring: lib.func('const char* lua_tolstring(void* L, int idx, size_t* len)'),
    settop: lib.func('void lua_settop(void* L, int idx)'),
    getfield: lib.func('void lua_getfield(void* L, int idx, const char* k)'),
    pushlstring: lib.func('void lua_pushlstring(void* L, const char* s, size_t len)')
  }
  const L = f.newstate()
  f.openlibs(L)
  const run = (code: string, name: string): void => {
    const b = Buffer.from(code)
    if (f.loadbuffer(L, b, b.length, name) || f.pcall(L, 0, 0, 0)) {
      const e = String(f.tolstring(L, -1, null))
      f.settop(L, 0)
      throw new Error(e)
    }
  }
  const up = userPath.replace(/\\/g, '/').replace(/\/?$/, '/')
  run(`package.path = "lua/?.lua;lua/?/init.lua;" .. package.path\npackage.cpath = "${linux ? '../linux/?.so' : './?.dll'}"\nUSER_PATH = ${JSON.stringify(up)}`, '=setup')
  run(readFileSync(join(vendor, 'pob-companion', 'headless.lua'), 'utf8'), '=headless')
  lua = { L, ...f }
}

function call(req: unknown): unknown {
  start()
  const f = lua!
  f.getfield(f.L, GLOBALS, 'companion_call')
  const b = Buffer.from(JSON.stringify(req))
  f.pushlstring(f.L, b, b.length)
  if (f.pcall(f.L, 1, 1, 0)) {
    const e = String(f.tolstring(f.L, -1, null))
    f.settop(f.L, 0)
    throw new Error(e)
  }
  const s = String(f.tolstring(f.L, -1, null))
  f.settop(f.L, 0)
  return JSON.parse(s)
}

process.parentPort.on('message', (e: { data: { id: number; req: unknown } }) => {
  const { id, req } = e.data
  try {
    process.parentPort.postMessage({ id, res: call(req) })
  } catch (err) {
    process.parentPort.postMessage({ id, res: { error: String((err as Error).message ?? err) } })
  }
})
