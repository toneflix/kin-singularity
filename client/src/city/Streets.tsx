import { pictured, type PersonGlance, type Weather } from '@singularity/shared'
import { useEffect, useRef, type RefObject } from 'react'
import { Hiding } from './Hiding.ts'
import { Painter, type Look } from './Painter.ts'
import { Pictures } from './Pictures.ts'
import { StreetLife } from './StreetLife.ts'

/** Whether someone has asked for less movement, so nobody's shown on the streets. */
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** How far above the ground someone's name goes, in metres. */
const OVERHEAD = 2.6

/** Everyone and everything moving through the city. Names are handed back so they can be tapped. */
export function Streets({
  people,
  view,
  time,
  night,
  weather,
  labels,
  onTravel,
}: {
  people: PersonGlance[]
  view: Look
  time: number
  night: number
  weather: Weather
  labels: RefObject<Map<string, HTMLElement>>
  onTravel: (travelling: ReadonlySet<string>) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const life = useRef<StreetLife>(null)
  const now = useRef({ view, time, night, weather })

  life.current ??= new StreetLife(onTravel)
  now.current = { view, time, night, weather }

  useEffect(() => life.current!.update(people, still() || document.hidden), [people])

  useEffect(() => {
    if (still()) return

    const el = canvas.current!
    const pen = el.getContext('2d')!
    let painter: Painter | null = null
    let last = performance.now()
    let frame = 0
    let over = false

    void import('./outlines.json').then(({ default: outlines }) => {
      if (!over) painter = new Painter(pen, new Pictures(), new Hiding(outlines))
    })

    const draw = (at: number) => {
      const { view, time, night, weather } = now.current
      const sharp = Math.min(devicePixelRatio, 2)
      const [w, h] = [Math.round(el.clientWidth * sharp), Math.round(el.clientHeight * sharp)]

      frame = requestAnimationFrame(draw)
      if (el.width !== w || el.height !== h) [el.width, el.height] = [w, h]

      life.current!.step(Math.min((at - last) / 1000, 0.1), time, weather)
      last = at
      painter?.draw(life.current!, view, sharp, night, weather)

      for (const [id, label] of labels.current) {
        const journey = life.current!.journeys.get(id)

        if (!journey) continue

        const on = pictured(journey.now.at, OVERHEAD)

        label.style.transform = `translate(${view.x + on.x * view.zoom}px,${view.y + on.y * view.zoom}px)`
      }
    }

    frame = requestAnimationFrame(draw)

    return () => {
      over = true
      cancelAnimationFrame(frame)
    }
  }, [labels])

  return <canvas ref={canvas} className="streets" aria-hidden="true" />
}
