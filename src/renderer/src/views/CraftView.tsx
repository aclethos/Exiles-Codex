// Crafting: look up what an item can roll and how likely it is, paste an item to see the odds of the
// modifiers you're after, and practise on a copy of it. The sums are in shared/craft.ts.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import TradeSelect from '../components/TradeSelect'
import { Empty, Notice } from '../components/Ui'
import { modLabel } from '../modLabel'
import { fmt, money } from '../lib'
import {
  blank, blocked, canBeRare, CraftBook, essenceMethods, fillOdds, has, limit, methods, odds, open, pool, readItem, total, use,
  type CItem, type CraftFile, type CType, type Group, type ItemMod, type Method, type OrbTier, type Rarity, type Row, type Side, type Want
} from '../../../shared/craft'

const SIDE = { P: 'prefix', S: 'suffix' } as const
const FROM: Record<string, string> = {
  desecrated: 'Desecrated', bloodmark: 'Bloodmark', breach_otherworldly: 'Otherworldly', breach_minion: 'Genesis Tree (minion)', breach_caster: 'Genesis Tree (caster)',
  chronomancy: 'Uhtred’s Sidereus', marksman: 'Kolr’s Hunt', decay: 'Katla’s Gloom', soul: 'Medved’s Tending', destruction: 'Thrud’s Might', berserking: 'Vorana’s Carnage',
  liquid: 'Liquid Emotion', essence: 'Essence or Alloy'
}
const TIERS: OrbTier[] = ['', 'Greater', 'Perfect']

type Prices = { of: Map<string, number>; div: number }
type Page = 'Odds' | 'Modifiers' | 'Practice'
interface Bench { from: CItem; item: CItem; past: { item: CItem; spent: string[] }[]; log: string[]; spent: string[] }
interface Kept { item: CItem; name: string; wants: Want[]; page: Page; tier: OrbTier; bench: Bench | null }

// kept while the app runs, so changing tabs doesn't lose the item
let kept: Kept = { item: blank('Rings', 'Gold Ring', 'Rare', 82), name: '', wants: [], page: 'Odds', tier: '', bench: null }
let bookOnce: Promise<CraftBook> | null = null
const loadBook = (): Promise<CraftBook> => (bookOnce ??= import('../craft/data.json').then((m) => new CraftBook(m.default as unknown as CraftFile)))

export function percent(p: number): string {
  if (p <= 0) return '0%'
  if (p >= 0.99995) return '100%'
  const n = p * 100
  return n < 0.01 ? '<0.01%' : `${n.toFixed(n < 1 ? 2 : 1)}%`
}
const oneIn = (p: number): string => (p <= 0 ? '—' : p >= 0.99995 ? 'always' : `1 in ${fmt(1 / p, 1 / p < 10 ? 1 : 0)}`)
const label = (g: Group): string => modLabel(g.tiers[0].mod.lines, g.key)
const tierOf = (t: CType, m: { key: string; lvl: number }): number => (t.byKey.get(m.key)?.tiers.findIndex((r) => r.mod.lvl <= m.lvl) ?? -1) + 1

const folded = new Set<string>()
/** A section under the trade window's gold bar. Its tick box shows or hides what's below. */
function Bar({ title, right, children, shut = false }: { title: string; right?: ReactNode; children: ReactNode; shut?: boolean }) {
  // remembered while the app runs; one that starts shut is remembered the other way round
  const [open, setOpen] = useState(folded.has(title) === shut)
  function flip(): void {
    if (open !== shut) folded.add(title)
    else folded.delete(title)
    setOpen(!open)
  }
  return (
    <section className={`cr-sec${open ? '' : ' shut'}`}>
      <div className="cr-bar">
        <h2 data-pad-skip onClick={flip}>{title}</h2>
        {open && right}
        <input type="checkbox" checked={open} onChange={flip} title={open ? `Hide ${title}` : `Show ${title}`} />
      </div>
      {open && <div className="cr-body">{children}</div>}
    </section>
  )
}
const opts = (list: [string | number, string][]) => [{ label: '', options: list.map(([value, label]) => ({ value: String(value), label })) }]

/** What the odds and weights are for: the practice item once you've started one, else the item above. */
const liveItem = (s: Kept): CItem => s.bench?.item ?? s.item

/** The next orb that adds a modifier to the item, the item as that orb sees it, and what it could add. */
function nextAdd(t: CType, it: CItem, tier: OrbTier): { orb: Method; item: CItem; can: Set<Row>; sum: number; why: string | null } {
  const id = it.rarity === 'Normal' ? 'transmute' : it.rarity === 'Rare' ? 'exalt' : canBeRare(it.type) && !open(it, 'P') && !open(it, 'S') ? 'regal' : 'augment'
  const orb = methods(tier).find((m) => m.id === id)!
  const item = { ...it, rarity: orb.to ?? it.rarity }
  const why = blocked(t, it, orb)
  const can = why ? [] : pool(t, item, { min: orb.min })
  return { orb, item, can: new Set(can), sum: total(can), why }
}

export default function CraftView() {
  const [book, setBook] = useState<CraftBook | null>(null)
  const [s, set] = useState<Kept>(kept)
  const [err, setErr] = useState<string | null>(null)
  const [prices, setPrices] = useState<Prices | null>(null)
  const put = (p: Partial<Kept>): void => set((old) => (kept = { ...old, ...p }))

  useEffect(() => {
    loadBook().then(setBook, (e) => setErr(String(e)))
    Promise.all(['Currency', 'Ritual', 'Essences', 'Verisium'].map((c) => window.poe.ninja.category('', c))).then((all) => {
      const of = new Map<string, number>([['Exalted Orb', 1]])
      let div = 0
      for (const r of all) {
        if (!r.ok) continue
        div ||= r.data.divineInExalted
        for (const l of r.data.lines) if (l.name !== 'Exalted Orb') of.set(l.name, l.exaltedValue)
      }
      setPrices(div ? { of, div } : null)
    })
  }, [])

  if (!book) return err ? <Notice kind="error">{err}</Notice> : <Empty>Loading…</Empty>
  const t = book.types.get(s.item.type)!

  /** A changed item starts a new practice run. */
  const setItem = (item: CItem, more: Partial<Kept> = {}): void => put({ item, bench: null, ...more })
  async function paste(): Promise<void> {
    const c = await window.poe.sim.clipboard()
    const r = c.ok ? readItem(book!, c.data) : { ok: false as const, why: c.error }
    if (!r.ok) return setErr(r.why)
    setErr(null)
    const same = r.item.type === s.item.type
    setItem(r.item, { name: r.name === r.item.base ? '' : r.name, wants: same ? s.wants : [] })
  }
  function want(w: Want): void {
    const was = s.wants.find((x) => x.key === w.key)
    const rest = s.wants.filter((x) => x.key !== w.key)
    put({ wants: was?.lvl === w.lvl ? rest : was ? s.wants.map((x) => (x === was ? w : x)) : [...s.wants, w] })
  }

  return (
    <div className="craft">
      <ItemPanel book={book} t={t} s={s} err={err} onPaste={paste} setItem={setItem} />
      <Wants t={t} s={s} put={put} />
      <div className="cr-tabs">
        {(['Odds', 'Modifiers', 'Practice'] as Page[]).map((p) => (
          <button key={p} className={`cr-tab${s.page === p ? ' active' : ''}`} onClick={() => put({ page: p })}>{p}</button>
        ))}
      </div>
      <Sure t={t} />
      <div className="cr-tiers">
        <span className="stat-label">Orbs</span>
        {TIERS.map((x) => (
          <button key={x} className={`btn small ${s.tier === x ? 'primary' : ''}`} onClick={() => put({ tier: x })} title={x ? `${x} orbs only add higher-level modifiers` : 'Ordinary orbs'}>{x || 'Normal'}</button>
        ))}
      </div>
      {s.bench && s.page !== 'Practice' && <div className="cr-live">Following your practice item: {plural(s.bench.item.mods.length, 'modifier', 'modifiers')}, {plural(open(s.bench.item, 'P'), 'open prefix', 'open prefixes')} and {plural(open(s.bench.item, 'S'), 'open suffix', 'open suffixes')}. Start over in Practice to go back to your real one.</div>}
      {s.page === 'Odds' && <OddsPage t={t} s={s} prices={prices} />}
      {s.page === 'Modifiers' && <ModsPage t={t} s={s} want={want} />}
      {s.page === 'Practice' && <BenchPage t={t} s={s} put={put} prices={prices} />}
      <div className="muted small cr-credit">
        Weights are community estimates collected by poe2db.tw ({book.file.date}, CC BY-NC-SA). The game doesn’t publish the real ones, so treat odds as a good guide, not a promise. Prices from poe.ninja.
      </div>
    </div>
  )
}

/** How far this item type's weights can be trusted. */
function Sure({ t }: { t: CType }) {
  const sum = total(t.rows)
  const part = (g: number): number => total(t.rows.filter((r) => r.grade === g)) / sum
  if (t.equal) return <Notice kind="stub">Nobody has measured weights for {t.title}. Every tier counts as equally likely here, so these odds are rough.</Notice>
  if (part(1) > 0.5) return <Notice kind="stub">{t.title} haven’t been measured. Their weights are borrowed from the same modifiers on similar items, so these odds are rough.</Notice>
  if (part(2) > 0.1) return <Notice kind="stub">Some modifiers here are too new to be measured. They’re marked ? and counted as ordinary ones.</Notice>
  return null
}

// ---------------------------------------------------------------- the item

function ModLine({ t, m, children, wanted }: { t: CType; m: ItemMod; children?: ReactNode; wanted?: boolean }) {
  const tier = tierOf(t, m)
  return (
    <div className={`cr-mod${wanted ? ' wanted' : ''}`}>
      <span className={`gd-mod-kind ${SIDE[m.side]}`} title={m.side === 'P' ? 'Prefix' : 'Suffix'}>{m.side}</span>
      <span className="cr-mod-text">
        {m.lines.map((l, i) => <span key={i}>{l}</span>)}
        {(m.fractured || m.from || m.unknown || m.near) && (
          <span className="muted small">
            {[m.fractured && 'Fractured', m.from && (FROM[m.from] ?? m.from), m.unknown && 'Not recognised: it only takes up a place', m.near && 'Nearest tier'].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      {tier > 0 && !m.from && <span className="cr-tier" title={`Modifier level ${m.lvl}`}>T{tier}</span>}
      {children}
    </div>
  )
}

function ItemPanel({ book, t, s, err, onPaste, setItem }: { book: CraftBook; t: CType; s: Kept; err: string | null; onPaste: () => void; setItem: (i: CItem, more?: Partial<Kept>) => void }) {
  const it = s.item
  const groups = useMemo(
    () => [...book.types.values()].filter((x) => x.bases.length).sort((a, b) => a.title.localeCompare(b.title)).map((x) => ({ label: x.title, options: x.bases.map((b) => ({ value: b.name, label: b.name, note: b.level > 1 ? `level ${b.level}` : undefined })) })),
    [book]
  )
  const rarities: Rarity[] = canBeRare(it.type) ? ['Normal', 'Magic', 'Rare'] : ['Normal', 'Magic']
  function base(name: string): void {
    const type = book.baseType.get(name)
    if (!type) return
    if (type === it.type) return setItem({ ...it, base: name })
    setItem(blank(type, name, canBeRare(type) ? it.rarity : it.rarity === 'Normal' ? 'Normal' : 'Magic', it.ilvl), { name: '', wants: [] })
  }
  const sorted = [...it.mods].sort((a, b) => a.side.localeCompare(b.side))
  return (
    <Bar
      title="Item"
      right={
        <>
          {(it.mods.length > 0 || it.corrupted) && <button className="btn small" onClick={() => setItem(blank(it.type, it.base, it.rarity, it.ilvl), { name: '' })}>Clear modifiers</button>}
          <button className="btn small primary" onClick={onPaste} title="Copy an item in game with Ctrl+C (Ctrl+Alt+C reads best), then press this">Paste item</button>
        </>
      }
    >
      {err && <Notice kind="error">{err}</Notice>}
      <div className="cr-row2 long">
        <span>Base type</span>
        <TradeSelect value={it.base} title="Base type" placeholder="Choose a base type" groups={groups} onChange={base} />
      </div>
      <div className="cr-two">
        <div className="cr-row2">
          <span>Rarity</span>
          <TradeSelect
            value={it.rarity}
            title="Rarity"
            placeholder="Any"
            groups={opts(rarities.map((r) => [r, r]))}
            onChange={(v) => {
              const rarity = v as Rarity
              const most = limit(it.type, rarity)
              setItem({ ...it, rarity, mods: it.mods.filter((m, i) => it.mods.slice(0, i + 1).filter((x) => x.side === m.side).length <= most) })
            }}
          />
        </div>
        <div className="cr-row2">
          <span>Item level</span>
          <TradeSelect value={String(it.ilvl)} title="Item level" placeholder="Any" groups={opts(Array.from({ length: 100 }, (_, i) => [100 - i, String(100 - i)]))} onChange={(v) => setItem({ ...it, ilvl: Number(v) })} />
        </div>
      </div>
      {s.name && <div className={`cr-name r-${it.rarity}`}>{s.name}</div>}
      {sorted.map((m, i) => (
        <ModLine key={i} t={t} m={m} wanted={s.wants.some((w) => w.key === m.key && m.lvl >= w.lvl)}>
          {m.unknown && <button className="btn small" title="Change between prefix and suffix" onClick={() => setItem({ ...it, mods: it.mods.map((x) => (x === m ? { ...x, side: x.side === 'P' ? 'S' : 'P' } : x)) })}>Swap side</button>}
          <button className="cr-x" title="Take it off" onClick={() => setItem({ ...it, mods: it.mods.filter((x) => x !== m) })}>×</button>
        </ModLine>
      ))}
      <div className="muted small cr-room">
        {it.corrupted ? 'Corrupted: it can’t be crafted any more.' : it.rarity === 'Normal' ? 'A normal item: no modifiers yet.' : `Open: ${plural(open(it, 'P'), 'prefix', 'prefixes')}, ${plural(open(it, 'S'), 'suffix', 'suffixes')}`}
      </div>
    </Bar>
  )
}
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

// ---------------------------------------------------------------- what you're after

function Wants({ t, s, put }: { t: CType; s: Kept; put: (p: Partial<Kept>) => void }) {
  const options = (side: Side) =>
    t.groups
      .filter((g) => g.side === side && g.tiers.some((r) => r.mod.lvl <= s.item.ilvl) && !s.wants.some((w) => w.key === g.key))
      .map((g) => ({ value: g.key, label: label(g), note: plural(g.tiers.filter((r) => r.mod.lvl <= s.item.ilvl).length, 'tier', 'tiers') }))
  const live = liveItem(s)
  const next = useMemo(() => nextAdd(t, live, s.tier), [t, live, s.tier])
  /** The chance the next orb adds it at the tier you'd take, or why it can't. */
  function chance(w: Want, g: Group): { p: number; why: string } {
    const p = next.sum ? total(g.tiers.filter((r) => r.mod.lvl >= w.lvl && next.can.has(r))) / next.sum : 0
    if (p || has(live, w)) return { p, why: '' }
    const fams = g.tiers.flatMap((r) => r.mod.fams)
    const rival = live.mods.find((m) => m.fams.some((f) => fams.includes(f)))
    const side = SIDE[g.side]
    return { p, why: live.corrupted ? 'The item is corrupted' : rival ? (rival.key === g.key ? 'A lower tier is on the item' : `Blocked by ${rival.lines.join(', ')}`) : !open(next.item, g.side) ? `No open ${side}` : (next.why ?? '') }
  }
  return (
    <Bar title="Wanted modifiers">
      {s.wants.map((w) => {
        const g = t.byKey.get(w.key)
        if (!g) return null
        const can = g.tiers.filter((r) => r.mod.lvl <= s.item.ilvl)
        const c = chance(w, g)
        return (
          <div key={w.key} className="cr-mod">
            <span className={`gd-mod-kind ${SIDE[g.side]}`}>{g.side}</span>
            <span className={`cr-odds${c.p ? '' : ' none'}`} title={c.p ? `Chance that one ${next.orb.name} adds it (${oneIn(c.p)})` : c.why || undefined}>{c.p ? percent(c.p) : has(live, w) ? '✓' : '0%'}</span>
            <span className="cr-mod-text"><span>{label(g)}</span>{c.why && can.some((r) => r.mod.lvl >= w.lvl) && <span className="muted small">{c.why}</span>}{has(liveItem(s), w) && <span className="good small">Already on the {s.bench ? 'practice item' : 'item'}</span>}{!can.some((r) => r.mod.lvl >= w.lvl) && <span className="bad small">Needs item level {w.lvl}</span>}</span>
            <div className="cr-least">
              <TradeSelect
                value={String(w.lvl)}
                title="The lowest tier you'd take"
                placeholder="Any tier"
                groups={opts(g.tiers.flatMap((r, i): [number, string][] => (r.mod.lvl <= s.item.ilvl || r.mod.lvl === w.lvl ? [[r.mod.lvl, i === g.tiers.length - 1 ? 'Any tier' : i === 0 ? 'T1' : `T${i + 1} or better`]] : [])))}
                onChange={(v) => put({ wants: s.wants.map((x) => (x === w ? { ...w, lvl: Number(v) } : x)) })}
              />
            </div>
            <button className="cr-x" title="Remove from the list" onClick={() => put({ wants: s.wants.filter((x) => x !== w) })}>×</button>
          </div>
        )
      })}
      <TradeSelect
        value=""
        title="Add a modifier you want"
        plus
        placeholder="+ Add wanted modifier"
        groups={[{ label: 'Prefixes', options: options('P') }, { label: 'Suffixes', options: options('S') }]}
        onChange={(key) => key && put({ wants: [...s.wants, { key, lvl: t.byKey.get(key)!.tiers.at(-1)!.mod.lvl }] })}
      />
    </Bar>
  )
}

// ---------------------------------------------------------------- odds

function costOf(m: Method, p: Prices | null): number | null {
  if (!p) return null
  let n = 0
  for (const u of m.uses) {
    const v = p.of.get(u)
    if (v === undefined) return null
    n += v
  }
  return n
}
const cash = (n: number | null, p: Prices | null): string => (n === null || !p ? 'no price' : money(n, p.div))

function OddsPage({ t, s, prices }: { t: CType; s: Kept; prices: Prices | null }) {
  const { wants, tier } = s
  const item = liveItem(s)
  const miss = wants.filter((w) => !has(item, w))
  const rows = useMemo(
    () => (wants.length ? methods(tier).filter((m) => !blocked(t, item, m)).map((m) => ({ m, o: odds(t, item, m, wants) })) : []),
    [t, item, wants, tier]
  )
  const sure = useMemo(() => essenceMethods(t).filter((m) => miss.some((w) => m.essence!.mod.key === w.key && m.essence!.mod.lvl >= w.lvl) && !blocked(t, item, m)).map((m) => ({ m, o: odds(t, item, m, wants) })), [t, item, wants])
  const ex = methods(tier).find((m) => m.id === 'exalt')!
  const room = open(item, 'P') + open(item, 'S')
  const fill = useMemo(() => (miss.length && item.rarity === 'Rare' && room > 1 && !blocked(t, item, ex) ? fillOdds(t, item, ex.min, wants) : null), [t, item, wants, tier])

  if (item.corrupted) return <Empty>This item is corrupted, so nothing more can be crafted on it.</Empty>
  if (!wants.length) return <Empty>Choose the modifiers you want above, and the odds of hitting them show here.</Empty>
  const kind = (k: Method['kind']) => rows.filter((r) => r.m.kind === k)
  const adds = kind('add').filter((r) => r.o.hit > 0 || !r.m.omen), swaps = kind('swap').filter((r) => r.o.hit > 0), takes = kind('remove').filter((r) => r.o.hit > 0), locks = kind('lock').filter((r) => r.o.hit > 0)
  const both = miss.length > 1
  const line = ({ m, o }: { m: Method; o: ReturnType<typeof odds> }, extra?: ReactNode) => (
    <tr key={m.id}>
      <td>
        <div>{m.name}</div>
        {m.omen && <div className="muted small">{m.omen}</div>}
        {o.lose > 0 && m.kind !== 'remove' && <div className="bad small">{percent(o.lose)} to lose one you want</div>}
        {both && o.all > 0 && <div className="good small">{percent(o.all)} to have them all</div>}
        {extra}
      </td>
      <td className="num">{percent(o.hit)}</td>
      <td className="num muted">{oneIn(o.hit)}</td>
      <td className="num">{cash(costOf(m, prices), prices)}</td>
    </tr>
  )
  const head = (what: string) => <thead><tr><th>{what}</th><th className="num">Chance</th><th className="num" /><th className="num">Each</th></tr></thead>
  return (
    <>
      {miss.length === 0 && <Notice>Everything you want is on the item already.</Notice>}
      {miss.length > 0 && adds.length > 0 && (
        <Bar title="Adding a modifier">
          <table className="table">{head(both ? 'Chance to hit any you’re missing' : 'Chance to hit it')}<tbody>{adds.map((r) => line(r))}</tbody></table>
          {fill && (
            <div className="cr-fill">
              Filling all {fill.n} open places with {ex.name}s{costOf(ex, prices) !== null && ` (${cash(costOf(ex, prices)! * fill.n, prices)})`}: {fill.about && 'about '}<b>{percent(fill.hit)}</b> to hit {both ? 'at least one' : 'it'}
              {both && <>, <b>{percent(fill.all)}</b> to hit all {miss.length}</>}.
            </div>
          )}
        </Bar>
      )}
      {miss.length > 0 && sure.length > 0 && (
        <Bar title="Guaranteed">
          <table className="table">
            <thead><tr><th>Always adds one you want</th><th className="num" /><th className="num">Each</th></tr></thead>
            <tbody>
              {sure.map(({ m, o }) => (
                <tr key={m.id}>
                  <td><div>{m.name}</div>{m.omen && <div className="muted small">{m.omen}</div>}<div className="cr-gives">{m.essence!.mod.lines.join(', ')}</div>{o.lose > 0 && <div className="bad small">{percent(o.lose)} to lose one you want</div>}</td>
                  <td className="num muted">{m.essence!.removes ? 'removes one first' : 'makes it rare'}</td>
                  <td className="num">{cash(costOf(m, prices), prices)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Bar>
      )}
      {miss.length > 0 && swaps.length > 0 && (
        <Bar title="Swapping a modifier">
          <table className="table">
            {head('Removes one, then adds one')}
            <tbody>
              {swaps.map((r) => {
                const c = costOf(r.m, prices)
                return line(r, r.o.hit > 0 && <div className="muted small">About {fmt(1 / r.o.hit, 0)} uses to hit one{c !== null && `, ${cash(c / r.o.hit, prices)}`}</div>)
              })}
            </tbody>
          </table>
        </Bar>
      )}
      {takes.length > 0 && (
        <Bar title="Removing a modifier">
          <table className="table">{head('Chance to remove one you don’t want')}<tbody>{takes.map((r) => line(r))}</tbody></table>
        </Bar>
      )}
      {locks.length > 0 && (
        <Bar title="Locking a modifier">
          <table className="table">{head('Chance to lock one you want')}<tbody>{locks.map((r) => line({ ...r, o: { ...r.o, all: 0 } }))}</tbody></table>
        </Bar>
      )}
      <div className="muted small">Not included, because nobody knows their odds: desecration, Forgemarks, Bloodmarks and the Catalysing Exaltation omen.</div>
    </>
  )
}

// ---------------------------------------------------------------- every modifier and its weight

function ModsPage({ t, s, want }: { t: CType; s: Kept; want: (w: Want) => void }) {
  const [q, setQ] = useState('')
  const [openKey, setOpenKey] = useState<string | null>(null)
  // everything the item type has, and of that, what the next orb could add to the item as it is now
  const item = liveItem(s)
  const { orb, item: next, can, sum } = useMemo(() => nextAdd(t, item, s.tier), [t, item, s.tier])
  const rows = useMemo(() => pool(t, { ...item, rarity: canBeRare(t.id) ? 'Rare' : 'Magic', mods: [] }, { min: orb.min }), [t, item.ilvl, orb.min])
  const taken = useMemo(() => new Set(item.mods.flatMap((m) => m.fams)), [item])
  const hit = (text: string, tags: string[]): boolean => q.toLowerCase().split(/\s+/).every((w) => `${text} ${tags.join(' ')}`.toLowerCase().includes(w))
  const side = (x: Side) => {
    const mine = rows.filter((r) => r.mod.side === x)
    const full = !open(next, x)
    const by = new Map<string, Row[]>()
    for (const r of mine) by.set(r.mod.key, [...(by.get(r.mod.key) ?? []), r])
    const list = [...by]
      .map(([key, own]) => ({ g: t.byKey.get(key)!, own, w: total(own), live: total(own.filter((r) => can.has(r))) }))
      .filter(({ g }) => hit(label(g), g.tiers[0].mod.tags))
      .sort((a, b) => Number(b.live > 0) - Number(a.live > 0) || b.w - a.w || label(a.g).localeCompare(label(b.g)))
    return (
      <Bar title={x === 'P' ? 'Prefixes' : 'Suffixes'}>
        {full && <div className="cr-live">No open {SIDE[x]} on the item, so none of these can roll.</div>}
        {!list.length && <Empty>No matches.</Empty>}
        {list.length > 0 && (
          <div className="cr-list">
            <div className="cr-row cr-head"><span>Modifier</span><span>Weight</span><span title="Chance that the next orb adds it">Chance</span></div>
            {list.map(({ g, own, w, live }) => {
              const w0 = s.wants.find((y) => y.key === g.key)
              const on = openKey === g.key
              const why = live ? '' : item.mods.some((m) => m.key === g.key) ? 'on the item' : own.some((r) => r.mod.fams.some((f) => taken.has(f))) ? 'same kind on the item' : ''
              return (
                <div key={g.key} className={`cr-group${on ? ' open' : ''}`}>
                  <button className={`cr-row${w0 ? ' wanted' : ''}${live ? '' : ' cant'}`} aria-expanded={on} onClick={() => setOpenKey(on ? null : g.key)}>
                    <span>{label(g)}{why && <small> {why}</small>}{own.some((r) => r.grade === 2) && <i title="Nobody has measured this one"> ?</i>}</span>
                    <span>{fmt(w, 0)}</span>
                    <span>{live ? percent(live / sum) : '—'}</span>
                  </button>
                  {on &&
                    g.tiers.map((r, i) => {
                      return (
                        <button key={i} className={`cr-row cr-tierrow${w0?.lvl === r.mod.lvl ? ' wanted' : ''}`} disabled={r.mod.lvl > s.item.ilvl} title={r.mod.lvl > s.item.ilvl ? `Needs item level ${r.mod.lvl}` : 'Want this tier or better'} onClick={() => want({ key: g.key, lvl: r.mod.lvl })}>
                          <span><b>T{i + 1}</b> {r.mod.lines.join(', ')} <small>level {r.mod.lvl}</small></span>
                          <span>{own.includes(r) ? fmt(r.w, 0) : '—'}</span>
                          <span>{can.has(r) ? percent(r.w / sum) : '—'}</span>
                        </button>
                      )
                    })}
                </div>
              )
            })}
          </div>
        )}
      </Bar>
    )
  }
  const special = t.special.filter((x) => hit(x.mod.lines.join(' '), [FROM[x.from] ?? x.from, ...x.mod.tags]))
  return (
    <>
      <input className="cr-search" placeholder="Search modifiers (life, fire, speed…)" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="muted small cr-hint">What {t.title.toLowerCase()} can roll at item level {item.ilvl}, and the chance the next orb adds it to {s.bench ? 'your practice item' : 'the item above'}. Open a modifier and pick a tier to add it to your wanted list.</div>
      {side('P')}
      {side('S')}
      {t.special.length > 0 && (
        <Bar title="From other sources" shut>
          <div className="muted small">Orbs can’t roll these, and nobody knows their weights.</div>
          <div className="cr-list">
            {special.slice(0, 250).map((x, i) => (
              <div key={i} className="cr-row cr-other"><span className={`gd-mod-kind ${SIDE[x.mod.side]}`}>{x.mod.side}</span><span>{x.mod.lines.join(', ')}</span><span className="muted">{FROM[x.from] ?? x.from}</span></div>
            ))}
          </div>
        </Bar>
      )}
    </>
  )
}

// ---------------------------------------------------------------- practice

const MOST = 5000

function BenchPage({ t, s, put, prices }: { t: CType; s: Kept; put: (p: Partial<Kept>) => void; prices: Prices | null }) {
  const [ess, setEss] = useState('')
  const b: Bench = s.bench ?? { from: s.item, item: s.item, past: [], log: [], spent: [] }
  const it = b.item
  const wanted = (m: ItemMod): boolean => s.wants.some((w) => w.key === m.key && m.lvl >= w.lvl)
  const all = methods(s.tier).filter((m) => m.from.includes(it.rarity) && !(m.to === 'Rare' && !canBeRare(it.type)))
  const essences = useMemo(() => essenceMethods(t), [t])
  const e = essences.find((m) => m.id === ess)

  function go(m: Method, until = false): void {
    let item = it
    let n = 0
    const spent = [...b.spent]
    let last = use(t, item, m)
    for (;;) {
      n++
      spent.push(...m.uses)
      item = last.item
      if (!until || n >= MOST || last.added.some((x) => wanted(x)) || blocked(t, item, m)) break
      last = use(t, item, m)
    }
    const what = [...last.removed.map((x) => `lost ${x.lines.join(', ')}`), ...last.added.map((x) => `gained ${x.lines.join(', ')}`), ...(m.kind === 'lock' ? [`locked ${item.mods.find((x) => x.fractured)?.lines.join(', ')}`] : [])]
    const hit = last.added.some((x) => wanted(x))
    const times = until ? ` × ${fmt(n, 0)}${hit ? '' : ' (no luck)'}` : ''
    put({ bench: { ...b, item, spent, past: [...b.past, { item: it, spent: b.spent }].slice(-50), log: [`${m.name}${m.omen ? ` with ${m.omen}` : ''}${times}: ${what.join('; ')}`, ...b.log].slice(0, 40) } })
  }
  const count = new Map<string, number>()
  for (const u of b.spent) count.set(u, (count.get(u) ?? 0) + 1)
  const cost = prices ? [...count].reduce((n, [u, k]) => n + (prices.of.get(u) ?? 0) * k, 0) : null
  const unpriced = prices ? [...count.keys()].filter((u) => !prices.of.has(u)) : []
  const row = (m: Method) => {
    const why = blocked(t, it, m)
    return (
      <div key={m.id} className={`cr-use${why ? ' off' : ''}`}>
        <span className="cr-mod-text"><span>{m.name}</span>{m.omen && <span className="muted small">{m.omen}</span>}{why && <span className="muted small">{why}</span>}</span>
        <span className="muted small">{cash(costOf(m, prices), prices)}</span>
        {m.kind === 'swap' && s.wants.length > 0 && <button className="btn small" disabled={Boolean(why)} title={`Keep using it until one you want lands (${fmt(MOST, 0)} at most)`} onClick={() => go(m, true)}>Until hit</button>}
        <button className="btn small primary" disabled={Boolean(why)} onClick={() => go(m)}>Use</button>
      </div>
    )
  }
  return (
    <>
      <Bar
        title="Practice item"
        right={
          <>
            <button className="btn small" disabled={!b.past.length} onClick={() => { const p = b.past[b.past.length - 1]; put({ bench: b.log.length > 1 ? { ...b, item: p.item, spent: p.spent, past: b.past.slice(0, -1), log: b.log.slice(1) } : null }) }}>Undo</button>
            <button className="btn small" disabled={!s.bench} onClick={() => put({ bench: null })}>Start over</button>
          </>
        }
      >
        <div className={`cr-name r-${it.rarity}`}>{it.rarity} {it.base}</div>
        {[...it.mods].sort((x, y) => x.side.localeCompare(y.side)).map((m, i) => <ModLine key={i} t={t} m={m} wanted={wanted(m)} />)}
        {!it.mods.length && <div className="muted small cr-room">No modifiers yet.</div>}
        {b.spent.length > 0 && (
          <div className="cr-fill">
            Spent {cost !== null && <b>{cash(cost, prices)}</b>}{unpriced.length > 0 && ' plus what has no price'}: {[...count].map(([u, k]) => `${fmt(k, 0)} ${u}`).join(', ')}
          </div>
        )}
        {b.log.length > 0 && <div className="cr-log">{b.log.slice(0, 6).map((l, i) => <div key={b.log.length - i}>{l}</div>)}</div>}
      </Bar>
      <Bar title="Currency">
        <div className="muted small cr-hint">Nothing here touches your real item. It rolls with the same weights as the odds.</div>
        {it.corrupted ? <Empty>This item is corrupted.</Empty> : all.map(row)}
        {!it.corrupted && essences.some((m) => m.from.includes(it.rarity)) && (
          <>
            <TradeSelect
              value={ess}
              title="Essence or Alloy"
              plus
              placeholder="+ Choose an Essence or Alloy"
              groups={[{ label: '', options: essences.filter((m) => m.from.includes(it.rarity)).map((m) => ({ value: m.id, label: m.omen ? `${m.name} (${m.removes!.side === 'P' ? 'Sinistral' : 'Dextral'})` : m.name, note: m.essence!.mod.lines.join(', ') })) }]}
              onChange={setEss}
            />
            {e && e.from.includes(it.rarity) && row(e)}
          </>
        )}
      </Bar>
    </>
  )
}
