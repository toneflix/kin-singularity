import {
  Calendar,
  clockText,
  dayOf,
  isNight,
  weekday,
  weatherWords,
  type Brewing,
  type CityGlance,
  type FromClient,
  type NewLife,
  type PersonDetail,
  type PlaceId,
  type StoryEvent,
} from '@singularity/shared'
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { AsksPage } from './Asks.tsx'
import { returned } from './away.ts'
import { Button, EventRow, Face, NEEDS, Need, Sheet, number } from './bits.tsx'
import { CityMap } from './CityMap.tsx'
import { Curtain } from './Curtain.tsx'
import { Creator } from './create/Creator.tsx'
import { capital } from './create/words.ts'
import { ViewKeeper } from './city/lastView.ts'
import type { Found } from './follow.ts'
import { Gate, Waiting } from './Gate.tsx'
import { HomesPage } from './Homes.tsx'
import { FellowPageOf, FellowsPage, RequestsButton } from './Fellows.tsx'
import { Host } from './HandlerFace.tsx'
import { Icon } from './icons.tsx'
import { LeadersPage } from './Leaders.tsx'
import { PeoplePage, PlacePage } from './People.tsx'
import { PlansPage } from './Plans.tsx'
import { ProfilePage } from './Profile.tsx'
import { ShopPage } from './Shop.tsx'
import { PersonBody, type Tab } from './PersonSheet.tsx'
import { ADMIN_PATH, adminParts, goTo, usePath } from './route.ts'
import { SiteLinks } from './site/links.tsx'
import { sitePage } from './site/pages.ts'
import { SignInMethods } from './SignInMethods.tsx'
import { skyIcon } from './Sky.tsx'
import { ContentPage } from './ContentPage.tsx'
import { Shown, Told } from './Told.tsx'
import { useSettings, type Settings } from './settings.ts'
import { THEMES, wear, type ThemeName } from './themes.ts'
import { VehiclesPage } from './Vehicles.tsx'
import { Welcome } from './Welcome.tsx'
import { Wheel, type Slice } from './Wheel.tsx'
import { useWorld, type World } from './world.ts'

const Admin = lazy(() => import('./admin/Admin.tsx'))
const Site = lazy(() => import('./site/Site.tsx'))

type Page =
  | 'story'
  | 'people'
  | 'place'
  | 'city'
  | 'homes'
  | 'vehicles'
  | 'theme'
  | 'settings'
  | 'content'
  | 'plans'
  | 'shop'
  | 'away'
  | 'create'
  | 'welcome'
  | 'asks'
  | 'fellows'
  | 'fellow'
  | 'leaders'
  | 'profile'
  | null

/** Wide enough for a page to sit next to the map instead of on top of it. */
const WIDE = '(min-width: 900px)'

const SEEN = 'singularity-never-seen'

export function App() {
  const [settings, change] = useSettings()
  const site = sitePage(usePath())

  useEffect(() => wear(settings.theme), [settings.theme])

  if (site)
    return (
      <Suspense fallback={null}>
        <Site page={site} />
      </Suspense>
    )

  return settings.token ? (
    <Host value={settings.server}>
      <Play key={`${settings.server} ${settings.token}`} settings={settings} change={change} />
    </Host>
  ) : (
    <Gate settings={settings} change={change} />
  )
}

/** The game itself, for one handler in one world. */
function Play({ settings, change }: { settings: Settings; change: (s: Partial<Settings>) => void }) {
  const { world, note, send, open, look, peek, wonder, clock } = useWorld(settings.server, settings.token)
  const [page, setPage] = useState<Page>(null)
  const path = usePath()
  const [person, setPerson] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('life')
  const [menu, setMenu] = useState(false)
  const [found, setFound] = useState<Found | null>(null)
  const [star, setStar] = useState<PersonDetail | null>(null)
  const [away, setAway] = useState<StoryEvent[]>([])

  const mine = world.crowd.people.filter((p) => p.yours)
  const starred = mine.find((p) => p.id === settings.star) ?? mine.find((p) => p.alive) ?? mine[0]
  const starId = starred?.id ?? ''
  const wanted = person ?? (starId || null)

  useEffect(() => open(wanted), [wanted, open, world.state])
  useEffect(() => {
    if (world.person?.id === starId) setStar(world.person)
  }, [world.person, starId])
  useEffect(() => setStar((s) => (s?.id === starId ? s : null)), [starId])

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

  // Finishes adding another way to sign in.
  const [trouble, setTrouble] = useState('')

  useEffect(() => {
    if (world.state !== 'live' || !returned?.connecting) return

    const { ticket, key, problem } = returned

    returned.connecting = false
    setPage('settings')
    setTrouble(problem)
    if (ticket) send({ t: 'connect', ticket, key })
  }, [world.state])

  // Points a handler with nobody towards someone to watch over.
  const welcomed = useRef(false)

  useEffect(() => {
    if (world.state !== 'live' || welcomed.current) return

    welcomed.current = true
    if (!world.crowd.people.some((p) => p.yours && p.alive)) setPage((now) => (now === 'settings' ? now : 'welcome'))
  }, [world.state])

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

  const [fellow, setFellow] = useState('')
  const [profile, setProfile] = useState('')
  /** What to go back to from a profile. */
  const [before, setBefore] = useState<{ page: Page; person: string | null }>({ page: null, person: null })
  const [buyFor, setBuyFor] = useState('')
  const [place, setPlace] = useState<PlaceId>('square')
  const [loaded, setLoaded] = useState(0)
  const [opening, setOpening] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [draft, setDraft] = useState<NewLife | null>(null)

  // Shows a handler their question once it's been asked.
  useEffect(() => {
    if (note?.what === 'ask' || (note?.what === 'create' && page === 'create')) (setPerson(null), setPage('asks'))
  }, [note])

  useEffect(() => {
    if (world.draft) (setDraft(world.draft), setPerson(null), setPage('create'))
  }, [world.draft])
  useEffect(() => {
    if (page !== 'create') setDraft(null)
  }, [page])

  const keeper = useMemo(
    () => (settings.resume ? new ViewKeeper(`${settings.server} ${world.handler}`) : null),
    [settings.resume, settings.server, world.handler],
  )
  const names = useMemo(() => new Map([...world.known].map(([id, p]) => [id, p.name])), [world.known])

  if (world.state === 'door') return <Gate problem={world.problem} settings={settings} change={change} />
  if (!world.city) return <Waiting lost={world.state === 'lost'} onLeave={() => change({ server: '', token: '' })} />

  const office = adminParts(path)

  if (office)
    return (
      <Suspense fallback={null}>
        <Admin parts={office} world={world} note={note} send={send} />
      </Suspense>
    )

  const now = world.city!.time
  const calendar = new Calendar(world.city!.baseYear)
  const starName = starred?.name ?? ''
  const show = (id: string, t: Tab = 'life') => {
    setPage(null)
    setPerson(id)
    setTab(t)
  }

  const resume = (who: Found | null) => {
    if (who) look({ find: who.id })
    setFound(who)
  }

  const find = (id: string) => {
    if (!matchMedia(WIDE).matches) setPerson(null)
    look({ find: id })
    setFound({ id })
  }

  const pick = (s: Slice) => {
    setMenu(false)

    if (!starred && (s === 'mind' || s === 'whisper' || s === 'money')) {
      setPerson(null)

      return setPage('welcome')
    }

    if (s === 'mind') return show(starId, 'mind')

    if (s === 'whisper' || s === 'money') {
      show(starId)

      return void setTimeout(
        () => document.getElementById(s === 'whisper' ? 'whisper-text' : 'gift-amount')?.focus(),
        350,
      )
    }

    setPerson(null)
    setPage(s)
  }

  const waiting = world.city!.asks.filter((a) => a.incoming).length
  const ask = () => (setPerson(null), setPage('asks'))
  const plans = () => (setPerson(null), setPage('plans'))
  const shopFor = (id: string) => (setPerson(null), setBuyFor(id), setPage('shop'))
  const fellows = () => (setPerson(null), setPage('fellows'))
  const showPlace = (at: PlaceId) => (setPerson(null), setPlace(at), setPage('place'))
  const showFellow = (name: string) => (setPerson(null), setFellow(name), setPage('fellow'))
  const showProfile = (name: string) => {
    setBefore({ page, person })
    setProfile(name)
    setPerson(null)
    setPage('profile')
  }
  const shut = () => (setPage(null), setPerson(null))
  const opened = person && world.person?.id === person ? world.person : null

  return (
    <Shown looks={world.known} content={world.content} wonder={wonder}>
      <Curtain share={loaded} state={opening} />
      <main className={person || page ? 'with-sheet' : ''} inert={opening !== 'ready'}>
        <CityMap
          crowd={world.crowd}
          time={now}
          weather={world.city!.weather}
          bubbles={settings.bubbles}
          controls={settings.controls}
          chosen={person}
          focus={starred?.place ?? 'square'}
          found={found}
          keeper={keeper}
          onResume={resume}
          beside={!!person && matchMedia(WIDE).matches}
          onOpen={show}
          onLook={look}
          indoors={world.indoors}
          onPeek={peek}
          onCrowd={showPlace}
          onProgress={setLoaded}
          clock={clock}
          onReady={setOpening}
        />
        {settings.overlay && (
          <>
            {starred ? (
              <button type="button" className="me" onClick={() => show(starId)}>
                <Face id={starId} name={starName} size={64} />
                <span>
                  <strong>{starName}</strong>
                  {starred.alive ? starred.doing : 'Rest in peace'}
                </span>
              </button>
            ) : (
              <Button main icon="eye" className="find" onClick={() => setPage('welcome')}>
                Find someone to watch over
              </Button>
            )}
            <div className="asked">
              {waiting > 0 && (
                <Button main icon="talk" onClick={ask}>
                  {waiting === 1 ? 'A question for you' : `${waiting} questions for you`}
                </Button>
              )}
              {world.requests > 0 && <RequestsButton requests={world.requests} onClick={fellows} />}
            </div>
            <div className="corner">
              {star && (
                <div className="cash">
                  <i>H</i>
                  {number(star.bank + star.cash)}
                </div>
              )}
              <div className="time clock">
                {weekday(now).slice(0, 3)}, {clockText(now)}
                <span>{calendar.year(now)}</span>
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
          <Sheet
            key={person}
            title={opened?.name ?? names.get(person) ?? ''}
            onClose={shut}
            extra={
              opened?.alive && (
                <Button icon="pin" onClick={() => find(person)}>
                  Show on map
                </Button>
              )
            }
          >
            {opened ? (
              <PersonBody
                p={opened}
                now={now}
                tab={tab}
                setTab={setTab}
                send={send}
                onOpen={show}
                star={starId === person}
                onStar={() => change({ star: person })}
                slots={world.city!.slots}
                funds={world.city!.handlerCash}
                speed={world.city!.speed}
                mine={mine.filter((p) => p.alive)}
                asks={world.city!.asks}
                onAsks={ask}
                watcher={world.watcher?.of === person ? world.watcher.watcher : null}
                onFellow={showFellow}
                onProfile={showProfile}
                onPlans={plans}
                onShop={() => shopFor(person)}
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
            calendar={calendar}
            onOpen={show}
            onClose={shut}
            older={() => send({ t: 'story', before: world.events[0]?.id ?? 0 })}
          />
        )}
        {page === 'away' && (
          <Sheet title="While you were away" onClose={shut}>
            <ul className="list">
              {away.map((e) => (
                <EventRow key={e.id} event={e} now={now} calendar={calendar} names={names} onOpen={show} />
              ))}
            </ul>
            <Button main className="wide" onClick={shut}>
              Back to Saltmere
            </Button>
          </Sheet>
        )}
        {page === 'people' && (
          <PeoplePage
            listing={world.listing}
            latest={world.events.at(-1)?.id ?? 0}
            asks={world.city!.asks.length}
            send={send}
            onOpen={show}
            onClose={shut}
            onCreate={() => setPage('create')}
            onAsks={ask}
            requests={world.requests}
            onFellows={fellows}
            onLeaders={() => setPage('leaders')}
          />
        )}
        {page === 'place' && (
          <PlacePage
            key={place}
            place={place}
            listing={world.listing}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            onOpen={show}
            onClose={shut}
          />
        )}
        {page === 'fellows' && (
          <FellowsPage
            pages={world.fellows}
            changes={world.tiesChanged}
            names={names}
            send={send}
            onOpen={show}
            onFellow={showFellow}
            onProfile={showProfile}
            onClose={shut}
          />
        )}
        {page === 'fellow' && (
          <FellowPageOf
            key={fellow}
            name={fellow}
            life={world.fellow}
            changes={world.tiesChanged}
            known={world.known}
            latest={world.events}
            now={now}
            calendar={calendar}
            names={names}
            send={send}
            onOpen={show}
            onProfile={showProfile}
            onBack={fellows}
          />
        )}
        {page === 'leaders' && (
          <LeadersPage
            board={world.leaders}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            onProfile={showProfile}
            onClose={() => setPage('people')}
          />
        )}
        {page === 'profile' && (
          <ProfilePage
            key={profile}
            name={profile}
            profile={world.profile}
            changes={world.tiesChanged}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            onOpen={show}
            onFellow={showFellow}
            onLeaders={() => setPage('leaders')}
            onBack={() => (setPage(before.page), setPerson(before.person))}
          />
        )}
        {page === 'asks' && <AsksPage asks={world.city!.asks} send={send} onOpen={show} onClose={shut} />}
        {page === 'welcome' && (
          <Welcome
            handler={world.handler}
            listing={world.listing}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            city={world.city!}
            onOpen={show}
            onCreate={() => setPage('create')}
            onClose={shut}
          />
        )}
        {page === 'create' && (
          <Creator
            known={world.known}
            listing={world.listing}
            city={world.city!}
            send={send}
            problem={note?.bad ? note.id : null}
            start={draft}
            onPlans={plans}
            onClose={shut}
          />
        )}
        {page === 'city' && (
          <City
            world={world}
            calendar={calendar}
            onClose={shut}
            onHomes={() => setPage('homes')}
            onVehicles={() => setPage('vehicles')}
            onShop={() => shopFor(starId)}
          />
        )}
        {page === 'homes' && (
          <HomesPage
            homes={world.homes}
            latest={world.events.at(-1)?.id ?? 0}
            send={send}
            onOpen={show}
            onClose={shut}
          />
        )}
        {page === 'vehicles' && (
          <VehiclesPage
            vehicles={world.vehicles}
            latest={world.events.at(-1)?.id ?? 0}
            mine={mine.filter((p) => p.alive && p.age >= 18)}
            star={starId}
            funds={world.city!.handlerCash}
            send={send}
            onOpen={show}
            onClose={shut}
          />
        )}
        {page === 'plans' && (
          <PlansPage
            world={world}
            watching={mine.filter((p) => p.alive).length}
            problem={note?.bad ? note.id : null}
            send={send}
            onClose={shut}
          />
        )}
        {page === 'shop' && (
          <ShopPage
            world={world}
            mine={mine.filter((p) => p.alive && p.age >= 3)}
            first={buyFor}
            problem={note?.bad ? note.id : null}
            send={send}
            onClose={shut}
          />
        )}
        {page === 'theme' && <Themes now={settings.theme} pick={(theme) => change({ theme })} onClose={shut} />}
        {page === 'content' && (
          <ContentPage content={world.content} pick={(content) => send({ t: 'content', content })} onClose={shut} />
        )}
        {page === 'settings' && (
          <SettingsPage
            world={world}
            trouble={trouble}
            send={send}
            settings={settings}
            change={change}
            onClose={shut}
            onTheme={() => setPage('theme')}
            onContent={() => setPage('content')}
            onProfile={() => showProfile(world.handler)}
            onPlans={plans}
            onSignOut={() => (send({ t: 'signout' }), change({ token: '' }))}
          />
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
    </Shown>
  )
}

function Story({
  world,
  names,
  now,
  calendar,
  onOpen,
  onClose,
  older,
}: {
  world: World
  names: Map<string, string>
  now: number
  calendar: Calendar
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
            <EventRow key={e.id} event={e} now={now} calendar={calendar} names={names} onOpen={onOpen} />
          ))}
        </ul>
      ) : (
        <p className="card dim">It’s quiet so far.</p>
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
  if (!list.length) return <p className="card dim">Nothing’s about to blow up.</p>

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
            <p>
              <Told text={b.text} />
            </p>
          </div>
        </li>
      ))}
    </ul>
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

function City({
  world,
  calendar,
  onClose,
  onHomes,
  onVehicles,
  onShop,
}: {
  world: World
  calendar: Calendar
  onClose: () => void
  onHomes: () => void
  onVehicles: () => void
  onShop: () => void
}) {
  const c = world.city!
  const share = c.ai.limit ? Math.min(100, (c.ai.used / c.ai.limit) * 100) : 0

  return (
    <Sheet title="Saltmere" onClose={onClose}>
      <Forecast city={c} />
      <div className="pair">
        <div className="card">
          <Icon name="sun" />
          <span>Day {calendar.dayOfYear(c.time)} of</span>
          <strong>{calendar.year(c.time)}</strong>
        </div>
        <div className="card">
          <Icon name="ppl" />
          <span>Living here</span>
          <strong>{number(c.living)}</strong>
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
      <Button main icon="wheels" className="wide" onClick={onVehicles}>
        Bikes, cars and boats
      </Button>
      <Button main icon="gift" className="wide" onClick={onShop}>
        Shop
      </Button>
      <p className="card">
        There will only ever be <strong>{number(c.supply)}</strong> handsels in this world.
      </p>
      <div className="card">
        <h3>Their minds</h3>
        {c.ai.provider === 'none' ? (
          <p>AI is off. Add your Cloudflare details on the server to switch it on.</p>
        ) : (
          <>
            <p className="dim">{c.ai.model}</p>
            <div className="bar" role="img" aria-label={`${Math.round(share)}% of today’s AI allowance used`}>
              <s style={{ width: `${share}%` }} />
            </div>
            <p>
              {c.ai.resting
                ? 'The free allowance is resting for now.'
                : `${number(c.ai.used)} of today’s ${number(c.ai.limit)} Neurons used.`}
            </p>
          </>
        )}
      </div>
      <p className="card">
        {c.speed === 0
          ? 'Time is paused.'
          : c.speed === 1
            ? 'A day here takes two hours, and a year takes one of your days.'
            : `Time’s running ${c.speed} times faster than normal.`}
      </p>
    </Sheet>
  )
}

function Themes({ now, pick, onClose }: { now: ThemeName; pick: (t: ThemeName) => void; onClose: () => void }) {
  return (
    <Sheet title="Theme" onClose={onClose}>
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
  world,
  trouble,
  send,
  settings,
  change,
  onClose,
  onTheme,
  onContent,
  onProfile,
  onPlans,
  onSignOut,
}: {
  world: World
  trouble: string
  send: (m: FromClient) => void
  settings: Settings
  change: (s: Partial<Settings>) => void
  onClose: () => void
  onTheme: () => void
  onContent: () => void
  onProfile: () => void
  onPlans: () => void
  onSignOut: () => void
}) {
  const [server, setServer] = useState(settings.server)

  return (
    <Sheet title="Settings" onClose={onClose}>
      <div className="card row">
        <p>
          You’re signed in as <strong>{world.handler}</strong>
        </p>
        <Button icon="key" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
      <Button icon="edit" className="wide" onClick={onProfile}>
        Your profile
      </Button>
      {trouble && <p className="problem">{trouble}</p>}
      <SignInMethods methods={world.methods} server={settings.server} dark={THEMES[settings.theme].dark} send={send} />
      {world.account && (
        <div className="card row">
          <p>
            You’re on the <strong>{world.account.membership.plan.name}</strong> plan
          </p>
          <Button icon="star" onClick={onPlans}>
            Plans
          </Button>
        </div>
      )}
      {!!world.account?.permissions.length && (
        <Button icon="bank" className="wide" onClick={() => (onClose(), goTo(ADMIN_PATH))}>
          Open admin
        </Button>
      )}
      <Button icon="brush" className="wide" onClick={onTheme}>
        Change your theme
      </Button>
      <Button icon="eye" className="wide" onClick={onContent}>
        Choose what you see
      </Button>
      <button
        type="button"
        className="card row sharing"
        aria-pressed={settings.resume}
        onClick={() => change({ resume: !settings.resume })}
      >
        Open the map where you left it
        <i className="switch">
          <u />
        </i>
      </button>
      <form
        className="card"
        onSubmit={(e) => (e.preventDefault(), change({ server: server.trim(), token: '' }), onClose())}
      >
        <h3>Visit another world</h3>
        <p className="dim">You’ll need an account there. Leave this empty to come back home.</p>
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
      <p className="dim small">This is an early version of the game.</p>
      <SiteLinks />
    </Sheet>
  )
}
