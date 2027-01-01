-- PoE2 Companion: runs Path of Building's own calculation code with no window.
-- Path of Building (PoE2) is Path of Building Community's MIT-licensed code (vendor/pob-poe2,
-- licence in vendor/pob-poe2/LICENSE.md). This file stands in for the parts of its graphics
-- runtime (SimpleGraphic) that the calculations touch, in the manner of PoB's own HeadlessWrapper.
-- The working directory is vendor/pob-poe2; USER_PATH is a folder the companion owns.

local startTime = os.clock()
arg = {}
local noop = function() end

-- No network from this copy: the web parts of PoB (updates, build sites, trade) get an inert curl.
local deadCurl = setmetatable({}, { __index = function() return function() return nil end end })
package.preload['lcurl.safe'] = function() return deadCurl end
package.preload['lcurl'] = function() return deadCurl end

-- ---------------------------------------------------------------- graphics runtime stand-ins
local imageHandleClass = {}
imageHandleClass.__index = imageHandleClass
function NewImageHandle() return setmetatable({}, imageHandleClass) end
function imageHandleClass:Load() self.valid = true end
function imageHandleClass:Unload() self.valid = false end
function imageHandleClass:IsValid() return self.valid end
function imageHandleClass:SetLoadingPriority() end
function imageHandleClass:ImageSize() return 1, 1 end

function RenderInit() end
function GetScreenSize() return 1920, 1080 end
function GetVirtualScreenSize() return 1920, 1080 end
function GetScreenScale() return 1 end
function GetDPIScaleOverridePercent() return 0 end
function SetDPIScaleOverridePercent() end
function SetClearColor() end
function SetDrawLayer() end
function SetViewport() end
function SetDrawColor() end
function DrawImage() end
function DrawImageQuad() end
function DrawString() end
function DrawStringWidth() return 1 end
function DrawStringCursorIndex() return 0 end
function StripEscapes(text) return (text:gsub("%^%d", ""):gsub("%^x%x%x%x%x%x%x", "")) end
function GetAsyncCount() return 0 end
function SetWindowTitle() end
function GetCursorPos() return 0, 0 end
function SetCursorPos() end
function ShowCursor() end
function IsKeyDown() return false end
function Copy() end
function Paste() return "" end
function TakeScreenshot() end
function SetProfiling() end
function Restart() end
function Exit() end
function OpenURL() end
function GetCloudProvider() return nil end
function ConPrintf(fmt, ...) end
function ConPrintTable() end
function ConExecute() end
function ConClear() end
function SpawnProcess() end
function GetTime() return math.floor((os.clock() - startTime) * 1000) end
function GetScriptPath() return "" end
function GetRuntimePath() return "" end
function GetUserPath() return USER_PATH or "" end
function GetWorkDir() return "" end
function SetWorkDir() end
function MakeDir() return true end
function RemoveDir() return true end
function NewFileSearch() return nil end
function LaunchSubScript() return nil end
function AbortSubScript() end
function IsSubScriptRunning() return false end
-- Build codes are inflated and deflated by the companion itself (Node's zlib), never here.
function Deflate() return nil end
function Inflate() return nil end

-- Time-Lost jewels, where this version of Path of Building falls short. Changed as its files are read; a
-- line that is no longer there is left alone:
--  - a passive takes only the first of several jewels whose circles overlap
--  - after a jewel changed, the first passive is worked out with the old one
-- Timeless jewels leave notables as they are: companion_turned has what each becomes, worked out by the companion.
-- Affinities (Pale Sovereign's Demand) go by modifier tags, which a plain Ctrl+C leaves out: see companion_tags.
local fixes = {
  ["Modules/CalcSetup.lua"] = {
    { "\tlocal localSmallIncEffect = 0\n", "\tlocal localSmallIncEffect, counted = 0, {}\n" },
    { 'elseif node.type == "Normal" or node.type == "Notable" then\n', 'elseif (node.type == "Normal" or node.type == "Notable") and not counted[rad.nodeId] then\n\t\t\t\tcounted[rad.nodeId] = true\n' },
    { "\t\t\t\t\trefreshJewelStatCache(env)\n", "\t\t\t\t\trefreshJewelStatCache(env)\n\t\t\t\t\tcache = GlobalCache.cachedData[env.mode].radiusJewelData[rad.nodeId]\n" },
    { "modList:CopyList(cache.notableModList)\n\t\t\t\tend\n\t\t\t\tbreak\n", "modList:CopyList(cache.notableModList)\n\t\t\t\tend\n" },
    { "ipairs(modLine.modTags or { })", "ipairs(companion_tags(modLine, item))" },
  },
  ["Classes/PassiveSpec.lua"] = {
    { "node.conqueredBy = item.jewelData.conqueredBy\n", "node.conqueredBy, node.companionSocket = item.jewelData.conqueredBy, nodeId\n" },
    { 'if node.type == "Notable" then\n\t\t\t\t-- todo: update once we get seed data\n', 'if node.type == "Notable" then\n\t\t\t\tlocal turned = companion_turned(self, node)\n\t\t\t\tif turned then self:ReplaceNode(node, turned) end\n' },
  },
}
-- req.timeless: "kalguur:4321:38615" (jewel, number, socket) -> passive -> the notable it becomes
local timeless = {}
function companion_turned(spec, node)
  local by = node.conqueredBy
  local list = by.conqueror and timeless[string.format("%s:%d:%d", by.conqueror.type, by.id, node.companionSocket or 0)]
  local id = list and list[tostring(node.id)]
  if not id then return nil end
  for _, n in ipairs(spec.tree.legion.nodes) do if n.id == id then return n end end
end
companion_fixes = {} -- how often each was found, for the self-test
local function loadFile(fileName)
  local list = fixes[fileName]
  local f = list and io.open(fileName, "rb")
  if not f then return loadfile(fileName) end
  local s = f:read("*a"):gsub("\r\n", "\n"); f:close()
  for _, x in ipairs(list) do
    local out, from, n = {}, 1, 0
    while true do
      local a, b = s:find(x[1], from, true)
      if not a then break end
      out[#out + 1] = s:sub(from, a - 1) .. x[2]
      from, n = b + 1, n + 1
    end
    s = table.concat(out) .. s:sub(from)
    companion_fixes[#companion_fixes + 1] = n
  end
  return loadstring(s, "@" .. fileName)
end

package.preload["Modules.CalcSetup"] = function(...) return assert(loadFile("Modules/CalcSetup.lua"))(...) end

function LoadModule(fileName, ...)
  if not fileName:match("%.lua$") then fileName = fileName .. ".lua" end
  local func, err = loadFile(fileName)
  if not func then error("LoadModule() error loading '" .. fileName .. "': " .. tostring(err)) end
  return func(...)
end
function PLoadModule(fileName, ...)
  if not fileName:match("%.lua$") then fileName = fileName .. ".lua" end
  local func, err = loadfile(fileName)
  if not func then return "PLoadModule() error loading '" .. fileName .. "': " .. tostring(err) end
  local ret = { pcall(func, ...) }
  if ret[1] then table.remove(ret, 1); return nil, unpack(ret) end
  return ret[2]
end
function PCall(func, ...)
  local ret = { pcall(func, ...) }
  if ret[1] then table.remove(ret, 1); return nil, unpack(ret) end
  return ret[2]
end

local callbackTable, mainObject = {}, nil
function SetCallback(name, func) callbackTable[name] = func end
function GetCallback(name) return callbackTable[name] end
function SetMainObject(obj) mainObject = obj end
local function runCallback(name, ...)
  if callbackTable[name] then return callbackTable[name](...)
  elseif mainObject and mainObject[name] then return mainObject[name](mainObject, ...) end
end

dofile("Launch.lua")
-- no update checks, no telemetry: this copy never changes itself
mainObject.continuousIntegrationMode = true
mainObject.CheckForUpdate = noop
runCallback("OnInit")
runCallback("OnFrame")
local main = mainObject.main
companion_launch = mainObject -- for inspecting the engine from a test harness
if mainObject.promptMsg then error("Path of Building failed to start: " .. tostring(mainObject.promptMsg)) end

local json = require("dkjson")
local build = main.modes["BUILD"]

local function frame() runCallback("OnFrame") end

local function loadXml(xml, name)
  main:SetMode("BUILD", false, name or "Companion", xml)
  frame()
  build = main.modes["BUILD"]
end

-- The companion's requests: one JSON string in, one JSON string out.
local handlers = {}

function handlers.version()
  return { version = mainObject.versionNumber, tree = latestTreeVersion }
end

function handlers.loadXml(req)
  timeless = req.timeless or {}
  loadXml(req.xml, req.name)
  local res = handlers.scan(tonumber(req.mainSkill) or tonumber(build.mainSocketGroup), req.buffs)
  res.warnings = {}
  return res
end

function handlers.classes()
  local out = {}
  for _, class in pairs(build.spec.tree.classes) do out[#out + 1] = class.name end
  table.sort(out)
  return out
end

local OUTPUT_KEYS = {
  "TotalDPS", "CombinedDPS", "FullDPS", "AverageHit", "AverageDamage", "Speed", "HitChance", "CritChance", "CritMultiplier",
  "TotalDot", "BleedDPS", "IgniteDPS", "PoisonDPS", "TotalPoisonDPS", "TotalIgniteDPS", "TotalBleedDPS", "TotalDotDPS", "WithBleedDPS", "WithIgniteDPS", "WithPoisonDPS",
  "Life", "Mana", "EnergyShield", "Spirit", "Ward", "Armour", "Evasion",
  "FireResist", "ColdResist", "LightningResist", "ChaosResist",
  "TotalEHP", "PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken",
  "Str", "Dex", "Int", "BlockChance", "SpellBlockChance", "MovementSpeedMod",
}

-- Spirit each skill reserves (after supports, passives and gear), and the Spirit the character has.
local function spiritInfo(out)
  local list, sum = {}, 0
  local env = build.calcsTab and build.calcsTab.mainEnv
  for _, s in ipairs(env and env.player and env.player.activeSkillList or {}) do
    local c = s.skillData and tonumber(s.skillData.SpiritReservedBase)
    if c and c > 0 then
      list[#list + 1] = { name = s.activeEffect and s.activeEffect.grantedEffect and s.activeEffect.grantedEffect.name or "Skill", cost = c }
      sum = sum + c
    end
  end
  table.sort(list, function(a, b) return a.cost > b.cost end)
  return { total = tonumber(out.Spirit), required = sum, list = list }
end

-- Effective hit pool against each damage type: Path of Building's own (a hit of mixed types), worked out again
-- with a hit of the same size that is all one type. Only its survival step runs again, on a copy of its results.
-- 0 stands for no limit (immune).
local DAMAGE_TYPES = { "Physical", "Fire", "Cold", "Lightning", "Chaos" }
local function ehpByType()
  local env = build.calcsTab and build.calcsTab.mainEnv
  local player = env and env.player
  if not (player and player.output and tonumber(player.output.TotalEHP)) then return nil end
  local input, output, breakdown = env.configInput, player.output, player.breakdown
  local shift, dotShift = player.damageShiftTable, player.damageOverTimeShiftTable
  local size = 0
  for _, t in ipairs(DAMAGE_TYPES) do
    local k = "enemy" .. t .. "Damage"
    size = size + (tonumber(input[k]) or tonumber(env.configPlaceholder[k]) or 0)
  end
  if size <= 0 then return nil end
  local out = {}
  local ok = pcall(function()
    for _, only in ipairs(DAMAGE_TYPES) do
      env.configInput = setmetatable({}, { __index = input })
      for _, t in ipairs(DAMAGE_TYPES) do env.configInput["enemy" .. t .. "Damage"] = t == only and size or 0 end
      player.output, player.breakdown = copyTable(output, true), nil
      player.damageShiftTable, player.damageOverTimeShiftTable = {}, {}
      build.calcsTab.calcs.buildDefenceEstimations(env, player)
      local n = tonumber(player.output.TotalEHP)
      out[only] = n and n == n and (n < 1e9 and n or 0) or nil
    end
  end)
  env.configInput, player.output, player.breakdown = input, output, breakdown
  player.damageShiftTable, player.damageOverTimeShiftTable = shift, dotShift
  return ok and out or nil
end

function handlers.stats()
  local out = build.calcsTab and build.calcsTab.mainOutput or {}
  local stats = {}
  for _, k in ipairs(OUTPUT_KEYS) do
    if type(out[k]) == "number" then stats[k] = out[k] end
  end
  for t, n in pairs(ehpByType() or {}) do stats[t .. "EHP"] = n end
  local skills = {}
  local main = build.mainSocketGroup
  for i, group in ipairs(build.skillsTab and build.skillsTab.socketGroupList or {}) do
    local label = group.displayLabel or group.label or ("Skill " .. i)
    skills[#skills + 1] = { index = i, label = label, enabled = group.enabled ~= false, active = not label:find("^<No active") }
  end
  return {
    name = build.buildName,
    level = build.characterLevel,
    className = build.spec and build.spec.curClassName,
    ascendancy = build.spec and build.spec.curAscendClassName,
    mainSkill = main,
    problem = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player.mainSkill and build.calcsTab.mainEnv.player.mainSkill.disableReason or nil,
    skills = skills,
    stats = stats,
    spirit = spiritInfo(out),
  }
end

-- A build from the companion: a .build file's tree and skills, plus the simulator's gear.
-- req = { name, level, className, ascendancy, passives = {{id, weapon_set}}, skills = {{id, level, quality,
--         supports = {{id, level, quality}}}}, items = {{slot, text}}, mainSkill }
function handlers.simulate(req)
  timeless = req.timeless or {}
  main:SetMode("BUILD", false, req.name or "Companion")
  frame()
  build = main.modes["BUILD"]
  local warnings = {}
  local function warn(t) warnings[#warnings + 1] = t end

  -- level
  if req.level then
    build.characterLevel = math.max(1, math.min(100, tonumber(req.level) or 1))
    build.characterLevelAutoMode = false
    if build.controls.characterLevel then build.controls.characterLevel:SetText(tostring(build.characterLevel)) end
  end

  -- passive tree: .build ids are PoB's node stringIds
  local spec = build.spec
  local byString = {}
  local offers = {} -- a passive PoB keeps as an option of another one (Path of the Sorceress, of Path Seeker)
  for id, node in pairs(spec.nodes) do
    if node.stringId then byString[node.stringId] = id end
    if node.isMultipleChoiceVariant then
      for _, o in ipairs(spec.tree.nodes[id].options or {}) do if o.effectId then offers[o.effectId] = id end end
    end
  end
  -- a line the game has and PoB's tree data leaves out (see MISSING_LINKS in treeLayout.ts)
  local socket, infusions = spec.nodes[13511], spec.nodes[8782]
  if socket and infusions and not isValueInArray(socket.linked, infusions) then
    table.insert(socket.linked, infusions)
    table.insert(infusions.linked, socket)
  end
  local hashes, weaponSets, missing, attributes, picked = {}, {}, 0, {}, {}
  for _, p in ipairs(req.passives or {}) do
    local id = byString[p.id]
    if id then
      hashes[#hashes + 1] = id
      if p.weapon_set and p.weapon_set > 0 then weaponSets[id] = p.weapon_set end
      if p.attribute then attributes[id] = p.attribute end
    elseif p.option and offers[p.option] then picked[offers[p.option]] = { variantEffectId = p.option }
    else missing = missing + 1 end
  end
  -- campaign rewards (Spirit, life, resistances) are passives of their own that a .build doesn't list. Counted as
  -- done, except the ones where the player picks one of several and the optional logbook ones.
  for id, node in pairs(spec.tree.nodes) do
    if node.isQuestReward and not (node.options and node.options[1]) and not tostring(node.stringId):find("Logbook") then hashes[#hashes + 1] = id end
  end
  -- jewels first: which passives stay allocated can depend on them (Controlled Metamorphosis, Split Personality)
  local itemsTab = build.itemsTab
  local socketed = {}
  for _, j in ipairs(req.jewels or {}) do
    local id = byString[j.socket]
    local okItem, item = pcall(function() return new("Item"):Item(j.text) end)
    if not (okItem and item and item.base and item.type == "Jewel") then
      warn("Path of Building could not read the jewel " .. tostring(j.name))
    elseif not id or not itemsTab.sockets[id] then
      warn(tostring(j.name) .. ": its socket is not in Path of Building's tree")
    elseif not itemsTab:IsItemValidForSlot(item, "Jewel " .. id) then
      warn(item.name .. " cannot go in the socket it is in, so it is not counted")
    else
      itemsTab:AddItem(item, true)
      socketed[id] = item.id
      spec.jewels[id] = item.id
    end
  end
  if missing > 0 then warn(missing .. " passive(s) are not in Path of Building's tree") end
  local who = req.ascendancy ~= "" and req.ascendancy or req.className
  local ok, err = pcall(function()
    spec:ImportFromNodeList(who, nil, nil, 0, hashes, weaponSets, picked, {}, latestTreeVersion)
    -- attribute passives: what the player chose on each (one without a choice grants nothing)
    if next(attributes) then
      for id, name in pairs(attributes) do
        local index = spec:GetAttributeIndexForNodeId(id, name)
        if index > 0 then spec:SwitchAttributeNode(id, index) end
      end
      spec:BuildAllDependsAndPaths()
    end
  end)
  if not ok then warn("Passive tree: " .. tostring(err)) end
  build.treeTab:SetActiveSpec(build.treeTab.activeSpec)
  -- SetActiveSpec emptied the sockets. All of them back before the tree is rebuilt: with only some in, a tree that
  -- starts at Split Personality falls off
  for id, itemId in pairs(socketed) do spec.jewels[id], itemsTab.sockets[id].selItemId = itemId, itemId end
  if next(socketed) then spec:BuildClusterJewelGraphs() end

  -- skills: .build gem ids are PoB's gem ids
  local skillsTab = build.skillsTab
  -- PoB keys some gems by its own id; the game's id is their gameId
  local byGameId = {}
  for key, d in pairs(data.gems) do byGameId[d.gameId or key] = byGameId[d.gameId or key] or key end
  local function gem(g, defLevel)
    -- the game itself spells some ids ".../Gem/..." and others ".../Gems/..."; unique gems drop "Unique"
    local raw = tostring(g.id or "")
    local key
    for _, gid in ipairs({ raw, (raw:gsub("/Items/Gem/", "/Items/Gems/")), (raw:gsub("/Items/Gems/", "/Items/Gem/")), (raw:gsub("/UniqueSkillGem", "/SkillGem")) }) do
      key = key or byGameId[gid] or (data.gems[gid] and gid)
    end
    local d = key and data.gems[key]
    if not d then warn("Unknown gem " .. tostring(g.id)); return nil end
    return { nameSpec = d.name, gemId = key, level = tonumber(g.level) or defLevel, quality = tonumber(g.quality) or 0,
      enabled = g.enabled ~= false, count = 1, enableGlobal1 = true, enableGlobal2 = true }
  end
  for _, sk in ipairs(req.skills or {}) do
    local group = { label = "", enabled = true, gemList = {}, set1 = true, set2 = true }
    local first = gem(sk, 20)
    if first then
      group.gemList[1] = first
      for _, sup in ipairs(sk.supports or {}) do
        local g = gem(sup, 1)
        if g then group.gemList[#group.gemList + 1] = g end
      end
      skillsTab:ProcessSocketGroup(group)
      table.insert(skillsTab.socketGroupList, group)
    end
  end

  -- gear: item text as the game copies it (Ctrl+C), in PoB's slot names
  for _, it in ipairs(req.items or {}) do
    local slot = itemsTab.slots[it.slot]
    if not slot then warn("Unknown slot " .. tostring(it.slot))
    else
      local okItem, item = pcall(function() return new("Item"):Item(it.text) end)
      if okItem and item and item.base then
        item:NormaliseQuality()
        itemsTab:AddItem(item, true)
        slot:SetSelItemId(item.id)
      else
        warn(it.slot .. ": Path of Building could not read this item")
      end
    end
  end
  itemsTab:PopulateSlots()

  local res
  if req.spiritOnly then
    build.buildFlag = true
    frame()
    res = handlers.stats()
  else
    res = handlers.scan(tonumber(req.mainSkill), req.buffs)
  end
  local env = build.calcsTab.mainEnv
  for _, name in ipairs(env and env.itemWarnings and env.itemWarnings.jewelLimitWarning or {}) do
    warn("Only so many " .. tostring(name) .. " jewels can work at once: the extra ones are not counted")
  end
  res.warnings = warnings
  return res
end

-- ---------------------------------------------------------------- modifier tags, for affinities
-- "+(5-8) to Strength" and "+7 to Strength" are the same modifier
local function shape(line)
  return (StripEscapes(line):gsub("%b{}", ""):gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%-?%d[%d%.]*", "#"):gsub("%s+$", ""):lower())
end
local tagsByShape
local function readTags()
  local seen = {} -- shape -> { rank, how often each set of tags was found }
  local function add(line, tags, rank, m)
    if type(line) ~= "string" or line == "" then return end
    local key = shape(line)
    local s = seen[key]
    if not s or rank < s.rank then s = { rank = rank, sets = {} }; seen[key] = s end
    if rank > s.rank then return end
    local name = table.concat(tags, ",")
    local e = s.sets[name] or { n = 0, tags = tags, name = name, mods = {} }
    e.n = e.n + 1
    e.mods[#e.mods + 1] = m
    s.sets[name] = e
  end
  -- the plain modifiers know best; a line of a modifier with several lines shares its tags with the others
  for rank, kind in ipairs({ "Item", "Desecrated", "Corruption", "IncursionLimb", "Bloodmarked", "Exclusive" }) do
    for _, m in pairs(data.itemMods[kind] or {}) do
      local tags = m.modTags or {}
      if #tags > 0 or kind == "Item" then for _, line in ipairs(m) do add(line, tags, rank * 2 + (m[2] and 1 or 0), m) end end
    end
  end
  for _, list in pairs(data.uniques) do
    for _, raw in pairs(type(list) == "table" and list or {}) do
      if type(raw) == "string" then
        for line in raw:gmatch("[^\r\n]+") do
          local found = line:match("{tags:([^}]*)}")
          if found then
            local tags = {}
            for t in found:gmatch("[%a_]+") do tags[#tags + 1] = t end
            add(line, tags, 100)
          end
        end
      end
    end
  end
  for _, base in pairs(data.itemBases) do
    local i = 0
    for line in tostring(base.implicit or ""):gmatch("[^\n]+") do
      i = i + 1
      add(line, base.implicitModTypes and base.implicitModTypes[i] or {}, 101)
    end
  end
  tagsByShape = {}
  for key, s in pairs(seen) do
    local list = {}
    for _, e in pairs(s.sets) do list[#list + 1] = e end
    table.sort(list, function(a, b) if a.n ~= b.n then return a.n > b.n end return a.name < b.name end)
    tagsByShape[key] = list
  end
end
local none = {}
--- The tags of an item's modifier, and whether it is known at all. The same words can be different modifiers
--- (critical hit chance on a weapon and on a ring): then it is the one that can be on this item.
function companion_tags(modLine, item)
  if modLine.modTags and #modLine.modTags > 0 then return modLine.modTags, true end
  if not tagsByShape then readTags() end
  local list = tagsByShape[shape(modLine.line)]
  if not list then return none, false end
  if list[2] and item and item.base then
    for _, e in ipairs(list) do
      for _, m in ipairs(e.mods) do
        local ok, weight = pcall(item.GetModSpawnWeight, item, m)
        if ok and (weight or 0) > 0 then return e.tags, true end
      end
    end
  end
  return list[1].tags, true
end

--- Every affinity the game has, and which tags each item's modifiers carry. An item counts once per tag; like
--- Path of Building, only its own modifiers count, not its runes or enchantments.
function handlers.affinities(req)
  local out = { list = {}, items = {} }
  for name, a in pairs(data.affinities) do
    local lines = {}
    for i, line in ipairs(a) do lines[i] = line end
    out.list[#out.list + 1] = { name = name, tag = a.tag, lines = lines }
  end
  table.sort(out.list, function(a, b) return a.name < b.name end)
  for i, text in ipairs(req.texts or {}) do
    local okItem, item = pcall(function() return new("Item"):Item(text) end)
    if not (okItem and item and item.base) then out.items[i] = { ok = false, mods = {} }
    else
      local mods = {}
      for _, list in ipairs({ item.implicitModLines, item.explicitModLines }) do
        for _, ml in ipairs(list or {}) do
          if item:CheckModLineVariant(ml) then
            local tags, known = companion_tags(ml, item)
            local copy = {}
            for n, t in ipairs(tags) do copy[n] = t end
            mods[#mods + 1] = { line = ml.range and itemLib.applyRange(ml.line, ml.range, ml.valueScalar) or ml.line, tags = table.concat(copy, " "), known = known }
          end
        end
      end
      out.items[i] = { ok = true, mods = mods }
    end
  end
  return out
end

-- What jewels are and do, for the tree window: texts in, one answer each.
local function legionNode(id)
  for _, n in ipairs(build.spec.tree.legion.nodes) do
    if n.id == id then return { name = n.dn, stats = n.sd, icon = n.icon } end
  end
end
function handlers.jewels(req)
  local out = {}
  for i, text in ipairs(req.texts or {}) do
    local okItem, item = pcall(function() return new("Item"):Item(text) end)
    if not (okItem and item and item.base and item.type == "Jewel") then out[i] = { ok = false }
    else
      local j = { ok = true, name = item.title or item.name, base = item.baseName, rarity = item.rarity, subType = item.base.subType, limit = item.limit, lines = {}, unknown = {} }
      for _, list in ipairs({ item.implicitModLines, item.explicitModLines }) do
        for _, ml in ipairs(list or {}) do
          if item:CheckModLineVariant(ml) then
            local line = ml.range and itemLib.applyRange(ml.line, ml.range, ml.valueScalar) or ml.line
            j.lines[#j.lines + 1] = line
            if ml.extra then j.unknown[#j.unknown + 1] = line end
          end
        end
      end
      local rad = item.jewelRadiusIndex and data.jewelRadius[item.jewelRadiusIndex]
      if rad then
        local k = data.gameConstants["PassiveTreeJewelDistanceMultiplier"]
        j.radius = { inner = rad.inner * k, outer = rad.outer * k }
      end
      local jd = item.jewelData or {}
      j.free = jd.intuitiveLeapLike or nil
      j.start = jd.alternateClassStart
      if jd.fromNothingKeystone then -- around keystones instead of around the socket
        j.free, j.around = true, {}
        for name in pairs(jd.fromNothingKeystones or {}) do j.around[#j.around + 1] = name end
      end
      local by = jd.conqueredBy and jd.conqueredBy.conqueror
      if by then
        j.conquered = { by = by.type, keystone = legionNode(by.type .. "_keystone_" .. by.id), notables = {} }
        for _, n in ipairs(build.spec.tree.legion.nodes) do
          if n.id:find(by.type .. "_notable", 1, true) == 1 then j.conquered.notables[n.id] = { name = n.dn, stats = n.sd, icon = n.icon } end
        end
        if by.type == "abyss" then
          j.conquered.small = legionNode("abyss_small_tribute")
          j.conquered.attribute = "+3 to Tribute"
        end
      end
      out[i] = j
    end
  end
  return out
end

-- Buff skills (Charged Staff, marks, heralds…): which there are, and which charges each one needs.
local CHARGES = { Power = "usePowerCharges", Frenzy = "useFrenzyCharges", Endurance = "useEnduranceCharges" }
local function chargesIn(v, found, depth)
  if type(v) == "string" then
    if v == "TotalCharges" then for c in pairs(CHARGES) do found[c] = true end end
    for c in pairs(CHARGES) do if v:find(c .. "Charge", 1, true) then found[c] = true end end
  elseif type(v) == "table" and depth < 6 then
    for _, x in pairs(v) do chargesIn(x, found, depth + 1) end
  end
end
local function buffSkills(groups)
  local index, byName, list = {}, {}, {}
  for i, g in ipairs(groups) do index[g] = i end
  local env = build.calcsTab.mainEnv
  for _, s in ipairs(env and env.player.activeSkillList or {}) do
    local i = s.socketGroup and index[s.socketGroup]
    local ge = s.activeEffect and s.activeEffect.grantedEffect
    if i and ge and s.buffList and s.buffList[1] then
      local b = byName[ge.name]
      if not b then
        b = { name = ge.name, groups = {}, charges = {} }
        byName[ge.name] = b
        list[#list + 1] = b
      end
      b.groups[i] = true
      for _, buff in ipairs(s.buffList) do
        chargesIn(buff.cond, b.charges, 0)
        for _, mod in ipairs(buff.modList or {}) do for _, tag in ipairs(mod) do chargesIn(tag, b.charges, 0) end end
      end
    end
  end
  return list
end

-- "StoneWardActivePlayer" as words, for skills Path of Building gives no name of their own
local function idWords(id)
  return (id:gsub("Player$", ""):gsub("(%l)(%u)", "%1 %2"))
end

-- What the skill list offers: every skill of every group, and every part (Path of Building's stat sets) of each.
-- index = group + 100 x which skill (0 when the group has one) + 10000 x which part (0 for the first), so a choice
-- saved before parts were listed still means the same. Second result: the index a bare group number stands for.
-- After an update of Path of Building, run npm run check:pob (scripts/check-pob-skills.cjs): it tests all this on every unique.
function skillEntries(groups)
  local entries, own, picked = {}, {}, {}
  for i, g in ipairs(groups) do
    picked[i] = g.mainActiveSkill
    local list = g.displaySkillList or {}
    local main = math.max(1, math.min(#list, tonumber(g.mainActiveSkill) or 1))
    local named, count = nil, {}
    for _, s in ipairs(list) do
      local name = s.activeEffect.grantedEffect.name or ""
      count[name] = (count[name] or 0) + 1
      if name ~= "" then named = named or name end
    end
    if #list == 0 or i >= 100 then entries[#entries + 1] = { index = i, group = i } end
    for n, s in ipairs(i < 100 and list or {}) do
      local ge, src = s.activeEffect.grantedEffect, s.activeEffect.srcInstance
      local label = ge.name or ""
      if label == "" or count[label] > 1 then
        local words = idWords(ge.id or "")
        local base = label ~= "" and label or named
        label = (not base or words:find(base, 1, true)) and words or (base .. " (" .. words .. ")")
      end
      local sets = src and ge.id and ge.statSets or {}
      local was = src and type(src.statSet) == "table" and src.statSet[ge.id] or nil
      for k = 1, math.max(1, #sets) do
        local e = { index = i + (#list > 1 and 100 * n or 0) + 10000 * (k - 1), group = i, part = n, label = #list > 1 and label or nil }
        if #sets > 1 then
          e.set, e.src, e.id, e.wasSet = k, src, ge.id, was
          local part = sets[k].label
          if not part or part == "" then part = "part " .. k end
          e.label = part == ge.name and label or (label .. ": " .. part)
        end
        entries[#entries + 1] = e
        if n == main and k == (tonumber(was) or 1) then own[i] = e.index end
      end
    end
  end
  return entries, own, picked
end

-- Work out every skill's damage, then settle on the asked-for main skill (or the strongest).
-- wanted = { [buff skill's name] = true/false }: the player's ticks. A buff they never touched counts
-- when Path of Building would count it: not switched off, and not waiting for charges.
function handlers.scan(want, wanted)
  wanted = type(wanted) == "table" and wanted or {}
  local groups = build.skillsTab.socketGroupList
  local input = build.configTab.input
  local function recalc()
    build.buildFlag = true
    frame()
    local o = build.calcsTab.mainOutput or {}
    return tonumber(o.CombinedDPS) or tonumber(o.TotalDPS) or 0, tonumber(o.TotalDotDPS) or 0
  end
  -- skills granted by items and the ascendancy join the list on the first calculation
  recalc()
  local wasOn, hadCharges = {}, {}
  for i, g in ipairs(groups) do wasOn[i] = g.enabled ~= false; g.enabled = true end
  for c, var in pairs(CHARGES) do hadCharges[c] = input[var] or false end
  recalc()
  local buffs = buffSkills(groups)
  for _, b in ipairs(buffs) do
    b.on = true
    for i in pairs(b.groups) do b.on = b.on and wasOn[i] end
    for c in pairs(b.charges) do b.on = b.on and hadCharges[c] end
    if type(wanted[b.name]) == "boolean" then b.on = wanted[b.name] end
  end
  -- main: this skill is worked out, so it's never switched off. charge: a buff whose charges are on whatever its tick.
  local function apply(main, charge)
    for i, g in ipairs(groups) do g.enabled = wasOn[i] or i == main end
    local on = {}
    for c, had in pairs(hadCharges) do on[c] = had end
    for _, b in ipairs(buffs) do
      for i in pairs(b.groups) do groups[i].enabled = b.on or i == main end
      if b.on or b == charge then for c in pairs(b.charges) do on[c] = true end end
    end
    local changed = false
    for c, var in pairs(CHARGES) do
      if (input[var] or false) ~= on[c] then input[var] = on[c] or nil; changed = true end
    end
    if changed then build.configTab:BuildModList() end
  end

  -- One gem can grant several skills (Soaring Midnight: also Embrace the Fall), and a skill can have several parts
  -- (Agnar: slam, crystal, swing). Each is worked out and listed on its own, see skillEntries.
  local entries, own, picked = skillEntries(groups)
  local function choose(e)
    build.mainSocketGroup = e.group
    if e.part then groups[e.group].mainActiveSkill = e.part end
    if e.set then
      e.src.statSet = e.src.statSet or {}
      e.src.statSet[e.id] = e.set
    end
  end
  local function restore() -- as the build had them
    for i, g in ipairs(groups) do g.mainActiveSkill = picked[i] end
    for _, e in ipairs(entries) do if e.set and e.src.statSet then e.src.statSet[e.id] = e.wasSet end end
  end
  want = own[want] or want -- a bare group number: the skill picked inside that group
  local chosen, best, bestDps = nil, nil, -1
  for _, e in ipairs(entries) do
    choose(e)
    apply(e.group)
    e.dps = recalc()
    local ms = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player.mainSkill
    e.problem = ms and ms.disableReason or nil
    if e.dps > bestDps then best, bestDps = e, e.dps end
    if e.index == want then chosen = e end
    restore()
  end
  chosen = chosen or best or { index = 1, group = 1 }
  choose(chosen)
  local main = chosen.group

  -- offer the buffs that change this skill's damage: compare it with each one on and off
  local offer = {}
  for _, b in ipairs(buffs) do
    if not b.groups[main] then
      local tick = b.on
      b.on = true
      apply(main, b)
      local d1, t1 = recalc()
      b.on = false
      apply(main, b)
      local d0, t0 = recalc()
      b.on = tick
      if math.abs(d1 - d0) + math.abs(t1 - t0) > 0.5 then
        local names = {}
        for _, c in ipairs({ "Power", "Frenzy", "Endurance" }) do if b.charges[c] then names[#names + 1] = c end end
        offer[#offer + 1] = { name = b.name, on = tick, charges = names }
      end
    end
  end
  table.sort(offer, function(a, b) return a.name < b.name end)

  apply(main)
  recalc()
  local res = handlers.stats()
  local skills = {}
  for _, e in ipairs(entries) do
    local sk = res.skills[e.group]
    skills[#skills + 1] = { index = e.index, label = e.label or sk.label, active = sk.active, dps = e.dps, problem = e.problem, enabled = wasOn[e.group] }
  end
  res.skills, res.mainSkill = skills, chosen.index
  res.buffs = offer
  return res
end

-- A build with a timeless jewel in it, worked out with other notables than that jewel gives. req is simulate's, and
-- each = { notable ids }: what one passive is worth as each of them, the other changed ones giving nothing
-- sets = { { [passive] = notable id } }: every changed passive at once
function handlers.timelessSets(req)
  handlers.simulate(req)
  local spec = build.spec
  local legion = {}
  for _, n in ipairs(spec.tree.legion.nodes) do legion[n.id] = n end
  local turned, removed, keystones = {}, {}, 0
  for _, node in pairs(spec.allocNodes) do
    if node.conqueredBy and node.type == "Notable" then
      turned[#turned + 1] = node
      removed[node] = true
    elseif node.conqueredBy and node.type == "Keystone" then keystones = keystones + 1 end
  end
  table.sort(turned, function(a, b) return a.id < b.id end)
  local res = { passives = {}, keystones = keystones, each = {}, sets = {} }
  for i, node in ipairs(turned) do res.passives[i] = node.id end
  if #turned == 0 then return res end
  local calc = build.calcsTab.calcs.getMiscCalculator(build)
  local function try(set)
    local add = {}
    for _, node in ipairs(turned) do
      local to = legion[set[tostring(node.id)] or ""]
      if to then add[setmetatable({ dn = to.dn, sd = to.sd, mods = to.mods, modKey = to.modKey, modList = to.modList, keystoneMod = to.keystoneMod }, { __index = node })] = true end
    end
    local o = calc({ addNodes = add, removeNodes = removed }, false)
    return { dps = tonumber(o.CombinedDPS) or tonumber(o.TotalDPS) or 0, ehp = tonumber(o.TotalEHP) or 0 }
  end
  local first = turned[1]
  for _, node in ipairs(turned) do if (node.allocMode or 0) == 0 then first = node break end end
  if req.each then
    res.none = try({})
    for i, id in ipairs(req.each) do res.each[i] = try({ [tostring(first.id)] = id }) end
  end
  for i, set in ipairs(req.sets or {}) do res.sets[i] = try(set) end
  return res
end

-- Change the main skill of the loaded build and recalculate.
function handlers.mainSkill(req)
  build.mainSocketGroup = tonumber(req.index) or 1
  build.buildFlag = true
  frame()
  return handlers.stats()
end

-- Unique items by name (PoB's unique list), for filling a slot.
function handlers.uniques(req)
  local out = {}
  local q = (req.query or ""):lower()
  for kind, list in pairs(data.uniques) do
    if kind ~= "race" and type(list) == "table" then
      for _, raw in ipairs(list) do
        local name, base = raw:match("^%s*([^\r\n]+)[\r\n]+%s*([^\r\n]+)")
        if name and (q == "" or name:lower():find(q, 1, true)) then
          -- as PoB's own unique list does, then back to item text PoB reads again later
          local okItem, item = pcall(function() return new("Item"):Item(raw, "UNIQUE", true) end)
          if okItem and item and item.base then
            out[#out + 1] = { name = name, base = base, type = kind, text = item:BuildRaw() }
          end
        end
      end
    end
  end
  table.sort(out, function(a, b) return a.name < b.name end)
  return out
end

-- ---------------------------------------------------------------- item creator
local SLOT_TYPES = {
  ["Helmet"] = { Helmet = true }, ["Body Armour"] = { ["Body Armour"] = true }, ["Gloves"] = { Gloves = true },
  ["Boots"] = { Boots = true }, ["Amulet"] = { Amulet = true }, ["Ring 1"] = { Ring = true }, ["Ring 2"] = { Ring = true },
  ["Belt"] = { Belt = true }, ["Flask 1"] = { Flask = true }, ["Flask 2"] = { Flask = true },
  ["Charm 1"] = { Charm = true }, ["Charm 2"] = { Charm = true }, ["Charm 3"] = { Charm = true },
}
local OFFHAND = { Buckler = true, Targe = true, ["Tower Shield"] = true, ["Crest Shield"] = true, Focus = true, Quiver = true }
local function fitsSlot(base, slot)
  if base.hidden then return false end
  if slot == "Jewel" then return base.type == "Jewel" end
  if slot:match("^Weapon 1") then return base.weapon ~= nil end
  if slot:match("^Weapon 2") then return OFFHAND[base.type] or (base.weapon ~= nil and base.type:match("^One Hand") ~= nil) or base.type == "Claw" or base.type == "Dagger" or base.type == "Wand" or base.type == "Sceptre" end
  local t = SLOT_TYPES[slot]
  return t and t[base.type] or false
end

-- Armour and shields: which attributes the base is for, from its tags (str_dex_armour…).
local ATTR_TAGS = {
  { "str_dex_int", "Str/Dex/Int" }, { "str_dex", "Str/Dex" }, { "str_int", "Str/Int" }, { "dex_int", "Dex/Int" },
  { "str", "Str" }, { "dex", "Dex" }, { "int", "Int" },
}
local function baseAttr(base)
  local t = base.tags or {}
  for _, a in ipairs(ATTR_TAGS) do
    if t[a[1] .. "_armour"] or t[a[1] .. "_shield"] then return a[2] end
  end
  return nil
end

-- Bases that fit a slot: name, type, level, implicit.
function handlers.bases(req)
  local out, seen = {}, {}
  for key, base in pairs(data.itemBases) do
    local name = base.name or key
    if not seen[name] and fitsSlot(base, req.slot or "") and (base.type == "Jewel" or not (base.tags and base.tags.not_for_sale)) then
      seen[name] = true
      out[#out + 1] = { name = name, type = base.type, attr = baseAttr(base), subType = base.subType, level = base.req and base.req.level or 1, implicit = base.implicit }
    end
  end
  table.sort(out, function(a, b) if a.type ~= b.type then return a.type < b.type end if a.level ~= b.level then return a.level < b.level end return a.name < b.name end)
  return out
end

-- Prefixes and suffixes that can roll on a base, each with its tiers (best first).
function handlers.mods(req)
  local okItem, item = pcall(function() return new("Item"):Item("Rarity: Rare\nCompanion\n" .. tostring(req.base)) end)
  if not okItem or not item or not item.base then error("Unknown base " .. tostring(req.base)) end
  local ilvl = tonumber(req.ilvl) or 82
  local groups, order = {}, {}
  for id, mod in pairs(item.base.type == "Jewel" and data.itemMods.Jewel or data.itemMods.Item) do
    if (mod.type == "Prefix" or mod.type == "Suffix") and (mod.level or 1) <= ilvl and item:GetModSpawnWeight(mod) > 0 then
      local key = mod.type .. ":" .. (mod.group or id)
      local g = groups[key]
      if not g then
        g = { key = key, type = mod.type, group = mod.group or id, order = mod.statOrder and mod.statOrder[1] or 0, tiers = {} }
        groups[key] = g
        order[#order + 1] = g
      end
      local lines = {}
      for _, line in ipairs(mod) do lines[#lines + 1] = line end
      g.tiers[#g.tiers + 1] = { id = id, level = mod.level or 1, affix = mod.affix, lines = lines }
    end
  end
  for _, g in ipairs(order) do
    table.sort(g.tiers, function(a, b) return a.level > b.level end)
    g.label = g.tiers[#g.tiers].lines[1] or g.group -- lowest tier's wording, e.g. "+(5-8) to Strength"
  end
  table.sort(order, function(a, b) if a.type ~= b.type then return a.type < b.type end return a.order < b.order end)
  return { base = item.base.type, implicit = item.base.implicit, groups = order }
end

-- Check item text the way the simulator will read it: name, base, and every line PoB understood.
function handlers.checkItem(req)
  local okItem, item = pcall(function() return new("Item"):Item(req.text) end)
  if not okItem or not item or not item.base then return { ok = false } end
  local unknown = {}
  for _, list in ipairs({ item.implicitModLines, item.explicitModLines }) do
    for _, ml in ipairs(list or {}) do
      if ml.extra then unknown[#unknown + 1] = ml.line end
    end
  end
  return { ok = true, name = item.name, rarity = item.rarity, base = item.baseName, unknown = unknown }
end

function handlers.save()
  return { xml = build:SaveDB("companion") }
end

function companion_call(text)
  local req = json.decode(text)
  local fn = handlers[req.op]
  if not fn then return json.encode({ error = "unknown request " .. tostring(req.op) }) end
  local ok, res = pcall(fn, req)
  if not ok then return json.encode({ error = tostring(res) }) end
  return json.encode({ ok = true, data = res })
end
