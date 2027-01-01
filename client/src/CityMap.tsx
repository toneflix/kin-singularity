import {
  CITY_HEIGHT,
  CITY_WIDTH,
  PLACES,
  hourOf,
  isCovered,
  isWet,
  pictured,
  stageOf,
  type PersonGlance,
  type PlaceId,
  type Weather,
} from '@singularity/shared'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { StreetLife } from './city/StreetLife.ts'
import { OVERHEAD, Streets, still } from './city/Streets.tsx'
import { useFollow, type Found } from './follow.ts'
import { Told } from './Told.tsx'
import { Face } from './bits.tsx'
import { Icon } from './icons.tsx'
import { Sky } from './Sky.tsx'
import { VehiclePicture } from './Vehicles.tsx'
import { Umbrella } from './Umbrella.tsx'

interface View {
  x: number
  y: number
  zoom: number
}

/** How close the map can get. */
const CLOSEST = 3.2

/** How close the map goes to show someone. */
const CLOSE_UP = 1.6

/** How much of a wide screen an open page covers. Its rounded corners still show a little of the map. */
const PAGE = 440
const CORNER = 34

/** 0 is full day, 1 is full night, with an hour or two of dusk and dawn between. */
function darkness(time: number) {
  const h = hourOf(time) + (time % 60) / 60

  if (h < 5 || h >= 21) return 1
  if (h < 7) return (7 - h) / 2
  if (h >= 19) return (h - 19) / 2

  return 0
}

export function CityMap({
  people,
  time,
  weather,
  bubbles,
  chosen,
  focus,
  found,
  beside,
  onOpen,
}: {
  people: PersonGlance[]
  time: number
  weather: Weather
  bubbles: boolean
  chosen: string | null
  focus: PlaceId
  found: Found | null
  /** Whether a page is open next to the map. */
  beside: boolean
  onOpen: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View | null>(null)
  const [first] = useState(focus)
  const hands = useRef(new Map<number, { x: number; y: number }>())
  const moved = useRef(false)
  const labels = useRef(new Map<string, HTMLElement>())
  const [travelling, setTravelling] = useState<ReadonlySet<string>>(new Set())
  const [life] = useState(() => new StreetLife(setTravelling))
  const [sharp, setSharp] = useState(false)

  useLayoutEffect(() => {
    const el = box.current!
    const watch = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))

    watch.observe(el)

    return () => watch.disconnect()
  }, [])

  const least = Math.max(size.w / CITY_WIDTH, size.h / CITY_HEIGHT)
  const covered = beside ? PAGE : 0
  const keep = (v: View): View => {
    const zoom = Math.min(Math.max(v.zoom, least), Math.max(least, CLOSEST))

    return {
      zoom,
      x: Math.min(0, Math.max(size.w - Math.max(0, covered - CORNER) - CITY_WIDTH * zoom, v.x)),
      y: Math.min(0, Math.max(size.h - CITY_HEIGHT * zoom, v.y)),
    }
  }

  const v = size.w
    ? keep(view ?? { zoom: least, x: size.w / 2 - PLACES[first].x * least, y: 0 })
    : { x: 0, y: 0, zoom: 1 }

  const close = v.zoom * devicePixelRatio > 1.3

  useEffect(() => {
    if (close) setSharp(true)
  }, [close])

  const zoomAt = (cx: number, cy: number, by: number) =>
    setView((old) => {
      const from = keep(old ?? v)
      const zoom = keep({ ...from, zoom: from.zoom * by }).zoom

      return keep({ zoom, x: cx - ((cx - from.x) * zoom) / from.zoom, y: cy - ((cy - from.y) * zoom) / from.zoom })
    })

  /** Moves the map towards someone, and says whether it's there yet. */
  const approach = (id: string, seconds: number) => {
    const person = people.find((p) => p.id === id)

    if (!person || !size.w) return true

    const at = life.whereabouts(id)
    const spot = at ? pictured(at, OVERHEAD) : PLACES[person.place]
    const closer = Math.max(v.zoom, CLOSE_UP)
    const goal = keep({
      zoom: closer,
      x: (size.w - covered) / 2 - spot.x * closer,
      y: size.h / 2 - spot.y * closer,
    })
    const there = Math.hypot(goal.x - v.x, goal.y - v.y) < 1 && Math.abs(goal.zoom - v.zoom) < 0.002
    const share = there || still() ? 1 : 1 - Math.exp(-seconds * 5)
    const ease = (from: number, to: number) => from + (to - from) * share

    if (goal.x !== v.x || goal.y !== v.y || goal.zoom !== v.zoom)
      setView({ x: ease(v.x, goal.x), y: ease(v.y, goal.y), zoom: ease(v.zoom, goal.zoom) })

    return there
  }

  const { marked, letGo } = useFollow(found, { approach, travelling: (id) => life.whereabouts(id) !== null })

  const zoomBy = (cx: number, cy: number, by: number) => {
    letGo()
    zoomAt(cx, cy, by)
  }

  const zoomRef = useRef(zoomBy)

  zoomRef.current = zoomBy
  useEffect(() => {
    const el = box.current!
    const roll = (e: WheelEvent) => {
      e.preventDefault()
      zoomRef.current(e.clientX, e.clientY, Math.exp(-e.deltaY / 500))
    }

    el.addEventListener('wheel', roll, { passive: false })

    return () => el.removeEventListener('wheel', roll)
  }, [])

  const move = (e: React.PointerEvent) => {
    const old = hands.current.get(e.pointerId)

    if (!old) return

    const other = [...hands.current].find(([id]) => id !== e.pointerId)?.[1]
    const now = { x: e.clientX, y: e.clientY }

    if (Math.hypot(now.x - old.x, now.y - old.y) < 4 && !moved.current) return
    moved.current = true
    letGo()
    hands.current.set(e.pointerId, now)
    if (other) {
      const before = Math.hypot(old.x - other.x, old.y - other.y)
      const after = Math.hypot(now.x - other.x, now.y - other.y)

      if (before > 10) zoomAt((now.x + other.x) / 2, (now.y + other.y) / 2, after / before)
    } else setView(keep({ ...v, x: v.x + now.x - old.x, y: v.y + now.y - old.y }))
  }

  const lift = (e: React.PointerEvent) => hands.current.delete(e.pointerId)

  const groups = useMemo(() => {
    const at = new Map<PlaceId, PersonGlance[]>()

    for (const p of people) if (p.alive && !travelling.has(p.id)) at.set(p.place, [...(at.get(p.place) ?? []), p])

    return at
  }, [people, travelling])

  const holder = marked && life.holderOf(marked)
  const night = darkness(time)
  const pin = Math.min(1.15, Math.max(0.8, v.zoom * 1.1))

  return (
    <div
      ref={box}
      className="map"
      onPointerDown={(e) => {
        moved.current = false
        hands.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      }}
      onPointerMove={move}
      onPointerUp={lift}
      onPointerCancel={lift}
      onPointerLeave={lift}
      onClickCapture={(e) => moved.current && (e.stopPropagation(), e.preventDefault())}
    >
      <div
        className="land"
        style={{ width: CITY_WIDTH, height: CITY_HEIGHT, transform: `translate(${v.x}px,${v.y}px) scale(${v.zoom})` }}
      >
        <img src="/art/saltmere-day.webp" alt="Saltmere, a harbour city, seen from above" draggable={false} />
        {sharp && <img src="/art/saltmere-day-large.webp" alt="" draggable={false} />}
        <img src="/art/saltmere-night.webp" alt="" draggable={false} style={{ opacity: night }} />
        {sharp && night > 0 && (
          <img src="/art/saltmere-night-large.webp" alt="" draggable={false} style={{ opacity: night }} />
        )}
      </div>
      <Streets
        life={life}
        people={people}
        view={v}
        time={time}
        night={night}
        weather={weather}
        labels={labels}
      />
      <Sky weather={weather} />
      {[...groups].map(([place, here]) => {
        const spot = PLACES[place]
        const columns = here.length > 4 ? 3 : 2
        const speaking = bubbles
          ? here.filter((p) => p.bubble).sort((a, b) => b.bubble!.at - a.bubble!.at)[0]
          : undefined

        return (
          <div
            key={place}
            className="spot"
            style={{
              transform: `translate(${v.x + spot.x * v.zoom}px,${v.y + spot.y * v.zoom}px) scale(${pin})`,
              zIndex: here.some((p) => p.id === marked) ? 4 : speaking ? 3 : 2,
            }}
          >
            <div className="crowd" style={{ gridTemplateColumns: `repeat(${Math.min(here.length, columns)}, auto)` }}>
              {here.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`pin ${p.yours ? 'yours' : ''} ${p.asleep ? 'asleep' : ''} ${p.alone ? 'alone' : ''} ${p.id === chosen ? 'chosen' : ''} ${p.id === marked ? 'found' : ''}`}
                  onClick={() => onOpen(p.id)}
                  aria-label={`${p.name}. ${p.doing}`}
                >
                  <Face id={p.id} name={p.name} size={40} />
                  {isWet(weather) && !isCovered(place) && p.wearing.umbrella && (
                    <Umbrella colour={p.wearing.umbrella.colour} size={62} />
                  )}
                  {p.riding && !p.asleep && still() && <VehiclePicture {...p.riding} size={42} />}
                  <b>{p.name}</b>
                  {p.low && !p.asleep && <em>!</em>}
                  {p.asleep && <em className="zz">z</em>}
                </button>
              ))}
            </div>
            {speaking && (
              <div
                className="bubble"
                key={speaking.bubble!.at}
                style={{
                  left: `${((here.indexOf(speaking) % columns) - (Math.min(here.length, columns) - 1) / 2) * 52}px`,
                }}
              >
                <Told text={speaking.bubble!.text} still />
              </div>
            )}
          </div>
        )
      })}
      {people
        .filter((p) => travelling.has(p.id) && stageOf(p.age).id !== 'baby')
        .map((p) => (
          <button
            key={p.id}
            ref={(el) => {
              if (el) labels.current.set(p.id, el)
              else labels.current.delete(p.id)
            }}
            type="button"
            className={`walker ${p.yours ? 'yours' : ''} ${p.id === chosen ? 'chosen' : ''} ${p.id === holder ? 'found' : ''}`}
            onClick={() => onOpen(p.id)}
            aria-label={`${p.name}, on the way to ${PLACES[p.place].name}`}
          >
            <Face id={p.id} name={p.name} size={26} />
            <b>{p.name}</b>
          </button>
        ))}
      <div className="zoom">
        <button type="button" aria-label="Zoom in" onClick={() => zoomBy(size.w / 2, size.h / 2, 1.35)}>
          <Icon name="plus" size={18} />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoomBy(size.w / 2, size.h / 2, 1 / 1.35)}>
          <Icon name="minus" size={18} />
        </button>
      </div>
    </div>
  )
}
