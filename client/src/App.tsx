import {
  clockText,
  dayOf,
  isNight,
  weekday,
  weatherWords,
  type Brewing,
  type CityGlance,
  type PersonDetail,
  type StoryEvent,
} from '@singularity/shared'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Button, EventRow, Face, Looks, NEEDS, Need, Sheet, number } from './bits.tsx'
import { CityMap } from './CityMap.tsx'
import { Creator } from './create/Creator.tsx'
import { capital } from './create/words.ts'
import { HomesPage } from './Homes.tsx'
import { Icon } from './icons.tsx'
import { PersonBody, type Tab } from './PersonSheet.tsx'
import { skyIcon } from './Sky.tsx'
import { useSettings, type Settings } from './settings.ts'
import { THEMES, wear, type ThemeName } from './themes.ts'
import { Wheel, type Slice } from './Wheel.tsx'
import { useWorld, type World } from './world.ts'

type Page = 'story' | 'people' | 'city' | 'homes' | 'theme' | 'settings' | 'away' | 'create' | null

const SEEN = 'singularity-never-seen'

export function App() {
  const [settings, change] = useSettings()
  const [attempt, setAttempt] = useState(0)
  const { world, note, send, open } = useWorld(settings.server, settings.code, attempt)
  const [page, setPage] = useState<Page>(null)
  const [person, setPerson] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('life')
  const [menu, setMenu] = useState(false)
  const [star, setStar] = useState<PersonDetail | null>(null)
  const [away, setAway] = useState<StoryEvent[]>([])

  useEffect(() => wear(settings.theme), [settings.theme])

  const wanted = person ?? settings.star

  useEffect(() => open(wanted), [wanted, open, world.state])
  useEffect(() => {
    if (world.person?.id === settings.star) setStar(world.person)
  }, [world.person, settings.star])
  useEffect(() => setStar((s) => (s?.id === settings.star ? s : null)), [settings.star])

  // Shows what mattered since the last visit.
  const greeted = useRef(false)

  useEffect(() => {
    const last = world.events.at(-1)

    if (world.state !== 'live' || !last) return

    try {
      if (!greeted.current) {
        greeted.current = true

        const seen = Number(localStorage.getItem(SEEN) ?? 0)
        const missed = world.events.filter((e) => e.id > seen && e.weight >= 3)

        if (seen && missed.length >= 3) {
          setAway(missed.slice(-12).reverse())
          setPage('away')
        }
      }

      localStorage.setItem(SEEN, String(last.id))
    } catch {
      return
    }
  }, [world.state, world.events])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.matches('input,textarea')) return
      if (e.key === 'm') setMenu((x) => !x)
      if (e.key === 'Escape') (setMenu(false), setPage(null), setPerson(null))
    }

    addEventListener('keydown', key)

    return () => removeEventListener('keydown', key)
  }, [])

  useEffect(() => {
    if (!world.born) return
    change({ star: world.born })
    setPage(null)
    setPerson(world.born)
    setTab('life')
  }, [world.born])

  const looks = useMemo(() => new Map(world.people.map((p) => [p.id, p])), [world.people])

  const names = useMemo(() => new Map(world.people.map((p) => [p.id, p.name])), [world.people])

  if (world.state === 'code' || (world.state !== 'live' && !world.city))
    return <Gate world={world} settings={settings} change={change} retry={() => setAttempt((n) => n + 1)} />

  const now = world.city!.time
  const starName = names.get(settings.star) ?? 'Ada'
  const show = (id: string, t: Tab = 'life') => {
    setPage(null)
    setPerson(id)
    setTab(t)
  }

  const pick = (s: Slice) => {
    setMenu(false)
    if (s === 'mind') return show(settings.star, 'mind')

    if (s === 'whisper' || s === 'money') {
      show(settings.star)

      return void setTimeout(
        () => document.getElementById(s === 'whisper' ? 'whisper-text' : 'gift-amount')?.focus(),
        350,
      )
    }

    setPerson(null)
    setPage(s)
  }

  const shut = () => (setPage(null), setPerson(null))
  const opened = person && world.person?.id === person ? world.person : null

  return (
    <Looks value={looks}>
      <main className={person || page ? 'with-sheet' : ''}>
        <CityMap
          people={world.people}
          time={now}
          weather={world.city!.weather}
          bubbles={settings.bubbles}
          chosen={person}
          focus={world.people.find((p) => p.id === settings.star)?.place ?? 'square'}
          onOpen={show}
        />
        {settings.overlay && (
          <>
            <button type="button" className="me" onClick={() => show(settings.star)}>
              <Face id={settings.star} name={starName} size={64} />
              <span>
                <strong>{starName}</strong>
                {star?.alive === false ? 'Rest in peace' : star?.doing}
              </span>
            </button>
            <div className="corner">
              {star && (
                <div className="cash">
                  <i>H</i>
                  {number(star.bank + star.cash)}
                </div>
              )}
              <div className="time">
                {weekday(now).slice(0, 3)}, {clockText(now)}
              </div>
              <button type="button" className="time" onClick={() => (setPerson(null), setPage('city'))}>
                <Icon name={skyIcon(world.city!.weather.sky, isNight(now))} size={16} />
                <span className="sr">{capital(weatherWords(world.city!.weather))}, </span>
                {world.city!.weather.temperature}°C
              </button>
            </div>
            {star?.alive && (
              <div className="needs">
                {NEEDS.map((n) => (
                  <Need key={n.key} need={n} value={star.needs[n.key]} />
                ))}
              </div>
            )}
          </>
        )}
        {settings.hints && !person && !page && (
          <p className="hint">
            <Icon name="hint" size={17} />
            Drag to look around, tap anyone
          </p>
        )}
        <button type="button" className="menu" aria-label="Open the menu" onClick={() => setMenu(true)}>
          <Icon name="star" size={34} />
        </button>
        {menu && (
          <Wheel star={starName} settings={settings} change={change} onPick={pick} onClose={() => setMenu(false)} />
        )}

        {person && (
          <Sheet key={person} title={names.get(person) ?? ''} onClose={shut}>
            {opened ? (
              <PersonBody
                p={opened}
                now={now}
                tab={tab}
                setTab={setTab}
                send={send}
                onOpen={show}
                star={settings.star === person}
                onStar={() => change({ star: person })}
                funds={world.city!.handlerCash}
                speed={world.city!.speed}
              />
            ) : (
              <p className="dim">One moment…</p>
            )}
          </Sheet>
        )}
        {page === 'story' && (
          <Story
            world={world}
            names={names}
            now={now}
            onOpen={show}
            onClose={shut}
            older={() => send({ t: 'story', before: world.events[0]?.id ?? 0 })}
          />
        )}
        {page === 'away' && (
          <Sheet title="While you were away" onClose={shut}>
            <ul className="list">
              {away.map((e) => (
                <EventRow key={e.id} event={e} now={now} names={names} onOpen={show} />
              ))}
            </ul>
            <Button main className="wide" onClick={shut}>
              Back to Saltmere
            </Button>
          </Sheet>
        )}
        {page === 'people' && <People world={world} onOpen={show} onClose={shut} onCreate={() => setPage('create')} />}
        {page === 'create' && (
          <Creator
            people={world.people}
            city={world.city!}
            send={send}
            problem={note?.bad ? note.id : null}
            onClose={shut}
          />
        )}
        {page === 'city' && <City world={world} onClose={shut} onHomes={() => setPage('homes')} />}
        {page === 'homes' && (
          <HomesPage
            homes={world.homes}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            onOpen={show}
            onClose={shut}
          />
        )}
        {page === 'theme' && <Themes now={settings.theme} pick={(theme) => change({ theme })} onClose={shut} />}
        {page === 'settings' && (
          <SettingsPage settings={settings} change={change} onClose={shut} onTheme={() => setPage('theme')} />
        )}

        <div className="note-place" role="status">
          {note && (
            <p key={note.id} className={`note ${note.bad ? 'bad' : ''}`}>
              {note.text}
            </p>
          )}
        </div>
        {world.state === 'lost' && <p className="lost">We’ve lost Saltmere for a moment. Reconnecting…</p>}
      </main>
    </Looks>
  )
}

function Gate({
  world,
  settings,
  change,
  retry,
}: {
  world: World
  settings: Settings
  change: (s: Partial<Settings>) => void
  retry: () => void
}) {
  const [code, setCode] = useState(settings.code)
  const [server, setServer] = useState(settings.server)
  const waiting = world.state !== 'code'
  const go = (e: FormEvent) => {
    e.preventDefault()
    change({ server: server.trim(), code: code.trim() })
    retry()
  }

  return (
    <main className="gate">
      <img src="/art/saltmere-night.webp" alt="" />
      <div className="gate-box">
        <h1>Singularity Never</h1>
        <p className="tagline">An alternate life. They live it. You watch over them.</p>
        {waiting ? (
          <div className="card">
            <p>
              {world.state === 'lost'
                ? 'We can’t reach this world right now. We’ll keep trying.'
                : 'Opening the gates…'}
            </p>
            {world.state === 'lost' && (
              <Button onClick={() => change({ server: '', code: '' })}>Try another world</Button>
            )}
          </div>
        ) : (
          <form className="card" onSubmit={go}>
            <label htmlFor="code">Your access code</label>
            <input
              id="code"
              type="password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="current-password"
              autoFocus
            />
            <label htmlFor="server">Got an address for another world?</label>
            <input
              id="server"
              value={server}
              onChange={(e) => setServer(e.target.value)}
              placeholder="play.example.com"
              autoCapitalize="none"
              autoComplete="off"
            />
            {world.problem && <p className="problem">{world.problem}</p>}
            <Button main type="submit" className="wide">
              Step inside
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}

function Story({
  world,
  names,
  now,
  onOpen,
  onClose,
  older,
}: {
  world: World
  names: Map<string, string>
  now: number
  onOpen: (id: string) => void
  onClose: () => void
  older: () => void
}) {
  const [view, setView] = useState<'brewing' | 'matters' | 'all'>('matters')
  const events = world.events.filter((e) => view === 'all' || e.weight >= 3).reverse()

  return (
    <Sheet title="Story" onClose={onClose}>
      <div className="tabs" role="tablist">
        {(
          [
            ['matters', 'What matters'],
            ['brewing', 'Brewing'],
            ['all', 'Everything'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}>
            {label}
          </button>
        ))}
      </div>
      {view === 'brewing' ? (
        <BrewingList list={world.city!.brewing} names={names} onOpen={onOpen} />
      ) : events.length ? (
        <ul className="list">
          {events.map((e) => (
            <EventRow key={e.id} event={e} now={now} names={names} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="card dim">It’s quiet so far. Give them a little time.</p>
      )}
      {view !== 'brewing' && !world.beginning && (
        <Button className="wide" onClick={older}>
          Further back
        </Button>
      )}
    </Sheet>
  )
}

function BrewingList({
  list,
  names,
  onOpen,
}: {
  list: Brewing[]
  names: Map<string, string>
  onOpen: (id: string) => void
}) {
  if (!list.length) return <p className="card dim">Nothing’s about to blow up. Give it a day.</p>

  return (
    <ul className="list">
      {list.map((b) => (
        <li key={b.id}>
          <span className="duo">
            {b.who.slice(0, 2).map((id) => (
              <button
                key={id}
                type="button"
                className="plain"
                aria-label={`Open ${names.get(id)}`}
                onClick={() => onOpen(id)}
              >
                <Face id={id} name={names.get(id) ?? '?'} />
              </button>
            ))}
          </span>
          <div>
            <strong>{b.title}</strong>
            <p>{b.text}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

function People({
  world,
  onOpen,
  onClose,
  onCreate,
}: {
  world: World
  onOpen: (id: string) => void
  onClose: () => void
  onCreate: () => void
}) {
  const group = (title: string, list: World['people']) =>
    list.length > 0 && (
      <>
        <h3 className="head">{title}</h3>
        <ul className="list">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" className="person-row" onClick={() => onOpen(p.id)}>
                <Face id={p.id} name={p.name} />
                <span>
                  <strong>
                    {p.name}, {p.age || 'newborn'}
                  </strong>
                  <span>{p.alive ? p.doing : 'Rest in peace'}</span>
                </span>
                {p.alive && p.alone && <em className="chip hot">Has nobody</em>}
                {p.alive && !p.alone && p.low && <em className="chip hot">Low on {p.low}</em>}
              </button>
            </li>
          ))}
        </ul>
      </>
    )

  const alive = world.people.filter((p) => p.alive)

  return (
    <Sheet title="People" onClose={onClose}>
      <Button main icon="plus" className="wide" onClick={onCreate}>
        Bring someone new into the world
      </Button>
      {group(
        'Your characters',
        alive.filter((p) => p.yours),
      )}
      {group(
        'Smart NPCs',
        alive.filter((p) => p.kind === 'smart_npc'),
      )}
      {group(
        'NPCs',
        alive.filter((p) => p.kind === 'npc'),
      )}
      {group(
        'Gone, not forgotten',
        world.people.filter((p) => !p.alive),
      )}
    </Sheet>
  )
}

function Forecast({ city: { weather, time } }: { city: CityGlance }) {
  return (
    <div className="card forecast">
      <Icon name={skyIcon(weather.sky, isNight(time))} size={44} />
      <div>
        <span>{capital(weather.season)} in Saltmere</span>
        <strong>
          {weather.temperature}°C, {weatherWords(weather)}
        </strong>
      </div>
      <ul>
        {weather.outlook.map((o) => (
          <li key={o.at}>
            <span>{dayOf(o.at) === dayOf(time) ? 'Later' : weekday(o.at)}</span>
            <Icon name={skyIcon(o.sky, isNight(o.at))} size={24} />
            <b>{o.temperature}°C</b>
            <span className="sr">{weatherWords(o)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function City({ world, onClose, onHomes }: { world: World; onClose: () => void; onHomes: () => void }) {
  const c = world.city!
  const share = c.ai.limit ? Math.min(100, (c.ai.used / c.ai.limit) * 100) : 0

  return (
    <Sheet title="Saltmere" onClose={onClose}>
      <Forecast city={c} />
      <div className="pair">
        <div className="card">
          <Icon name="sun" />
          <span>It’s day</span>
          <strong>{number(dayOf(c.time))}</strong>
        </div>
        <div className="card">
          <Icon name="ppl" />
          <span>Living here</span>
          <strong>{world.people.filter((p) => p.alive).length}</strong>
        </div>
        <div className="card">
          <Icon name="bank" />
          <span>City purse</span>
          <strong>{number(c.treasury)}</strong>
        </div>
        <div className="card">
          <Icon name="wallet" />
          <span>Yours to give</span>
          <strong>{number(c.handlerCash)}</strong>
        </div>
      </div>
      <Button main icon="home" className="wide" onClick={onHomes}>
        Homes to rent and buy
      </Button>
      <p className="card">
        There are <strong>{number(c.supply)}</strong> handsels in this world, and there always will be. Money only moves
        from one person to another.
      </p>
      <div className="card">
        <h3>Their minds</h3>
        {c.ai.provider === 'none' ? (
          <p>
            AI is off, so everyone’s following simple rules. Add your Cloudflare details on the server to switch it on.
          </p>
        ) : (
          <>
            <p className="dim">{c.ai.model}</p>
            <div className="bar" role="img" aria-label={`${Math.round(share)}% of today’s AI allowance used`}>
              <s style={{ width: `${share}%` }} />
            </div>
            <p>
              {c.ai.resting
                ? 'The free allowance is resting. Until it’s back, they’ll follow simple rules.'
                : `${number(c.ai.used)} of today’s ${number(c.ai.limit)} Neurons used.`}
            </p>
          </>
        )}
      </div>
      <p className="card">
        {c.speed === 0
          ? 'Time is paused.'
          : c.speed === 1
            ? 'Time’s at normal speed. A day here takes two hours, and a year takes one of your days.'
            : `Time’s running ${c.speed} times faster than normal.`}
      </p>
    </Sheet>
  )
}

function Themes({ now, pick, onClose }: { now: ThemeName; pick: (t: ThemeName) => void; onClose: () => void }) {
  return (
    <Sheet title="Theme" onClose={onClose}>
      <p className="dim">Pick whichever you like. Only you will see it.</p>
      <div className="themes">
        {(Object.keys(THEMES) as ThemeName[]).map((t) => {
          const { name, about, colours: c } = THEMES[t]

          return (
            <button
              key={t}
              type="button"
              aria-pressed={t === now}
              onClick={() => pick(t)}
              style={{ background: c.panel, color: c.ink, borderColor: c.line }}
            >
              <span style={{ background: `linear-gradient(${c.s1},${c.s2})` }}>
                <i style={{ background: c.pri, borderColor: c.line }} />
                <i style={{ background: c.acc, borderColor: c.line }} />
              </span>
              <strong>{name}</strong>
              <em style={{ color: c.mut }}>{t === now ? 'On now' : about}</em>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

function SettingsPage({
  settings,
  change,
  onClose,
  onTheme,
}: {
  settings: Settings
  change: (s: Partial<Settings>) => void
  onClose: () => void
  onTheme: () => void
}) {
  const [server, setServer] = useState(settings.server)

  return (
    <Sheet title="Settings" onClose={onClose}>
      <Button icon="brush" className="wide" onClick={onTheme}>
        Change your theme
      </Button>
      <form
        className="card"
        onSubmit={(e) => (e.preventDefault(), change({ server: server.trim(), code: '' }), onClose())}
      >
        <h3>Visit another world</h3>
        <p className="dim">Every world has its own people, rules and money. Leave this empty to come back home.</p>
        <label className="sr" htmlFor="address">
          World address
        </label>
        <input
          id="address"
          value={server}
          onChange={(e) => setServer(e.target.value)}
          placeholder="play.example.com"
          autoCapitalize="none"
          autoComplete="off"
        />
        <Button main type="submit" className="wide">
          Go there
        </Button>
      </form>
      <Button icon="key" className="wide" onClick={() => change({ code: '' })}>
        Forget my access code
      </Button>
      <p className="dim small">
        This is an early version of the game. Ten characters were here before you, and you can add your own.
      </p>
    </Sheet>
  )
}
