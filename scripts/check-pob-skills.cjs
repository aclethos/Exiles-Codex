// Run after every update of Path of Building (npm run check:pob); dist:linux runs it too.
// Equips every unique that grants a skill and checks the simulator lists each of its skills and parts by its own
// name, and that picking one gives that one's damage. If this fails, fix skillEntries in vendor/pob-companion/headless.lua.
const { spawn } = require('child_process')
const { cpus, tmpdir } = require('os')
const { join } = require('path')
const { mkdtempSync, rmSync } = require('fs')

const vendor = join(__dirname, '..', 'vendor')
const PARTS = Math.max(2, Math.min(6, Math.floor(cpus().length / 2)))

const LUA = String.raw`
package.path = "lua/?.lua;lua/?/init.lua;" .. package.path
package.cpath = CPATH .. package.cpath
dofile("../pob-companion/headless.lua")
local json = require("dkjson")
local function out(...) io.write(table.concat({ ... }, "\t"), "\n") io.flush() end
local list = {}
for kind, l in pairs(data.uniques) do
  if kind ~= "race" and type(l) == "table" then
    for _, raw in ipairs(l) do
      if raw:find("Grants Skill", 1, true) then
        local ok, it = pcall(function() return new("Item"):Item(raw, "UNIQUE", true) end)
        if ok and it and it.base then list[#list + 1] = { name = it.title or it.name, text = it:BuildRaw(), slot = it:GetPrimarySlot() }
        else out("FAIL", "item can't be read: " .. raw:match("[^\r\n]+")) end
      end
    end
  end
end
-- basic weapon and shield skills come from the item's type, not from the line itself
local BASIC = { ["Raise Shield"] = true, ["Parry"] = true, ["Spear Throw"] = true }
for _, u in ipairs(list) do
  for skill in u.text:gmatch("Grants Skill: ([^\r\n]+)") do if not BASIC[(skill:gsub("^Level %S+ ", ""))] then u.own = true end end
end
table.sort(list, function(a, b) return a.name .. a.text < b.name .. b.text end)
local pickedBasic = {}
local function run(u, pick)
  local items = { { slot = u.slot, text = u.text } }
  if u.text:find("Quiver", 1, true) then table.insert(items, 1, { slot = "Weapon 1", text = "Rarity: NORMAL\nCrude Bow" }) end
  local r = json.decode(companion_call(json.encode({ op = "simulate", name = "check", level = 92, className = "", ascendancy = "Monk2",
    passives = {}, skills = {}, items = items, jewels = {}, buffs = {}, mainSkill = pick })))
  if r.error then return nil, tostring(r.error) end
  return r.data
end
for i = PART, #list, PARTS do
  local u = list[i]
  local d, err = run(u)
  if not d then out("FAIL", u.name .. ": " .. err) else
    local labels, byIndex, granted = {}, {}, 0
    for _, s in ipairs(d.skills) do
      if s.label == "" then out("FAIL", u.name .. ": a skill without a name") end
      if labels[s.label] then out("FAIL", u.name .. ": listed twice: " .. s.label) end
      if byIndex[s.index] then out("FAIL", u.name .. ": number used twice: " .. s.index) end
      labels[s.label], byIndex[s.index] = true, s
    end
    local choices = {}
    for gi, g in ipairs(companion_launch.main.modes["BUILD"].skillsTab.socketGroupList) do
      do
        local item = g.source and g.source:find("^Item")
        if item then granted = granted + 1 end
        local want, have = 0, {}
        for _, a in ipairs(g.displaySkillList or {}) do
          local ge = a.activeEffect.grantedEffect
          want = want + math.max(1, #(ge.statSets or {}))
          if ge.parts and #ge.parts > 1 then out("FAIL", u.name .. ": " .. ge.name .. " has parts of a kind the list doesn't offer") end
        end
        for _, s in ipairs(d.skills) do if s.index % 100 == gi then have[#have + 1] = s end end
        if want == 0 then out("FAIL", u.name .. ": its skill doesn't work: " .. tostring(g.displayLabel)) end
        if #have ~= math.max(1, want) then out("FAIL", u.name .. ": " .. #have .. " of " .. want .. " skills and parts listed") end
        if #have > 1 and (item or not pickedBasic[have[1].label]) then
          if not item then pickedBasic[have[1].label] = true end
          for _, s in ipairs(have) do choices[#choices + 1] = s end
        end
      end
    end
    if granted == 0 and u.own then out("FAIL", u.name .. ": grants no skill any more") end
    for _, s in ipairs(choices) do
      local p, perr = run(u, s.index)
      local dps = p and (p.stats.CombinedDPS or p.stats.TotalDPS or 0)
      if not p then out("FAIL", u.name .. ": " .. s.label .. ": " .. perr)
      elseif p.mainSkill ~= s.index then out("FAIL", u.name .. ": picking " .. s.label .. " gives another skill")
      elseif math.abs(dps - (s.dps or 0)) > 0.5 + 0.001 * dps then out("FAIL", u.name .. ": " .. s.label .. " lists " .. s.dps .. " but gives " .. dps) end
      out("PICK", u.name, s.label, tostring(math.floor((s.dps or 0) + 0.5)))
    end
    out("DONE", u.name)
  end
end
out("END", tostring(#list))
`

function child(part) {
  const koffi = require('koffi')
  const win = process.platform === 'win32'
  const root = join(vendor, 'pob-poe2')
  process.chdir(root)
  const lib = koffi.load(win ? join(root, 'lua51.dll') : join(vendor, 'linux', 'lua51.so'), { global: true })
  const L = lib.func('void* luaL_newstate()')()
  lib.func('void luaL_openlibs(void* L)')(L)
  const load = lib.func('int luaL_loadbuffer(void* L, const char* b, size_t s, const char* n)')
  const pcall = lib.func('int lua_pcall(void* L, int a, int r, int e)')
  const str = lib.func('const char* lua_tolstring(void* L, int i, size_t* l)')
  const head = `PART, PARTS = ${part}, ${PARTS}\nCPATH = ${JSON.stringify(win ? './?.dll;' : '../linux/?.so;')}\nUSER_PATH = ${JSON.stringify(process.env.CHECK_DIR.replace(/\\/g, '/') + '/')}\n`
  const code = Buffer.from(head + LUA)
  if (load(L, code, code.length, '=check') || pcall(L, 0, 0, 0)) {
    console.log('FAIL\tthe check stopped: ' + str(L, -1, null))
    process.exit(1)
  }
}

// Known ones: they must be there, each with damage of its own, or the check itself has stopped seeing skills or parts.
const KNOWN = {
  Nightfall: ['Soaring Midnight', 'Embrace The Fall'],
  Agnar: ['Fangs of Agnar: Slam', 'Fangs of Agnar: Crystal', 'Fangs of Agnar: Swing'],
  Penance: ['Graven Stakes: Projectile', 'Graven Stakes: Explosion']
}

// Looked at with 0.28.1: Path of Building's own gaps, nothing to choose there. Take one out once it works.
const GAPS = {
  "Hinekora's Sight: grants no skill any more": 'only its old version grants Future-Past',
  "The Master's Reach: grants no skill any more": 'Path of Building has no Untether',
  "Adonia's Ego: its skill doesn't work: Pinnacle of Power": 'Path of Building works out nothing for it'
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), 'pob-check-'))
  const lines = []
  try {
    await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((done) => {
      const p = spawn(process.execPath, [__filename, String(i + 1)], { env: { ...process.env, CHECK_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] })
      let text = ''
      p.stdout.on('data', (b) => (text += b))
      p.on('close', (code) => {
        lines.push(...text.split('\n').filter(Boolean).map((l) => l.split('\t')))
        if (code || !/^END\t/m.test(text)) lines.push(['FAIL', `part ${i + 1} did not finish`])
        done()
      })
    })))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const of = (k) => lines.filter((l) => l[0] === k)
  const fails = new Set(of('FAIL').map((l) => l[1]))
  const total = Number(of('END')[0]?.[1] ?? 0)
  if (total < 100) fails.add(`only ${total} uniques with skills found`)
  if (of('DONE').length !== total) fails.add(`${of('DONE').length} of ${total} uniques checked`)
  for (const [name, labels] of Object.entries(KNOWN)) {
    const got = labels.map((x) => of('PICK').find((l) => l[1] === name && l[2] === x)?.[3])
    if (got.some((d) => !Number(d)) || new Set(got).size !== got.length) fails.add(`${name}: expected ${labels.join(', ')} with their own damage, got ${got.join(', ')}`)
  }
  for (const [gap, why] of Object.entries(GAPS)) if (fails.delete(gap)) console.log(`known   ${gap} (${why})`)
  for (const f of fails) console.log('FAILED  ' + f)
  const picks = of('PICK')
  console.log(`${total} uniques that grant skills, ${new Set(picks.map((l) => l[1])).size} with a choice, ${picks.length} choices picked, ${fails.size} problems`)
  process.exit(fails.size ? 1 : 0)
}

if (process.argv[2]) child(Number(process.argv[2]))
else main()
