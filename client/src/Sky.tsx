import { isHot, type Sky as SkyKind, type Weather } from '@singularity/shared'
import { useEffect, useRef } from 'react'
import type { IconName } from './icons.tsx'

const ICONS: Record<SkyKind, IconName> = {
  clear: 'sun',
  cloudy: 'cloud',
  windy: 'wind',
  rain: 'drops',
  storm: 'thunder',
  snow: 'flakes',
}

export const skyIcon = (sky: SkyKind, night: boolean) => (sky === 'clear' && night ? 'moon2' : ICONS[sky])

/** How something falls across the screen. Speeds are in pixels a second. */
interface Fall {
  /** How many there are for every million pixels of screen. */
  count: number
  down: number
  across: number
  /** Streaks are this long. Snowflakes have next to no length. */
  length: number
  width: number
  colour: string
}

const FALLS: Partial<Record<SkyKind, Fall>> = {
  rain: { count: 260, down: 900, across: -160, length: 20, width: 1.6, colour: 'rgb(214 232 255 / 0.6)' },
  storm: { count: 480, down: 1150, across: -520, length: 28, width: 1.8, colour: 'rgb(214 232 255 / 0.62)' },
  snow: { count: 240, down: 70, across: -22, length: 0.1, width: 5, colour: 'rgb(255 255 255 / 0.95)' },
  windy: { count: 16, down: 14, across: 620, length: 90, width: 2, colour: 'rgb(255 255 255 / 0.4)' },
}

/** Draws everything in the air, and returns a way to stop. */
function fall(canvas: HTMLCanvasElement, kind: Fall) {
  const pen = canvas.getContext('2d')!
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const speed = Math.hypot(kind.down, kind.across)
  let drops: { x: number; y: number; pace: number }[] = []
  let last = 0
  let frame = 0

  const draw = (now: number) => {
    const { width, height } = canvas
    const seconds = last ? Math.min(0.05, (now - last) / 1000) : 0

    last = now
    pen.clearRect(0, 0, width, height)
    pen.strokeStyle = kind.colour
    pen.lineCap = 'round'

    for (const d of drops) {
      const space = kind.length + 10

      d.x = ((d.x + kind.across * d.pace * seconds + space + width + 2 * space) % (width + 2 * space)) - space
      d.y = ((d.y + kind.down * d.pace * seconds + space + height + 2 * space) % (height + 2 * space)) - space
      pen.lineWidth = kind.width * d.pace
      pen.beginPath()
      pen.moveTo(d.x, d.y)
      pen.lineTo(d.x - (kind.across / speed) * kind.length, d.y - (kind.down / speed) * kind.length)
      pen.stroke()
    }

    if (!still) frame = requestAnimationFrame(draw)
  }

  const fit = new ResizeObserver(() => {
    canvas.width = canvas.clientWidth
    canvas.height = canvas.clientHeight
    drops = Array.from({ length: Math.ceil((canvas.width * canvas.height * kind.count) / 1e6) }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      pace: 0.6 + Math.random() * 0.6,
    }))
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(draw)
  })

  fit.observe(canvas)

  return () => {
    fit.disconnect()
    cancelAnimationFrame(frame)
    pen.clearRect(0, 0, canvas.width, canvas.height)
  }
}

/** The light, rain, snow and wind over the map. */
export function Sky({ weather }: { weather: Weather }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { sky } = weather
  const tint = sky === 'clear' ? (isHot(weather) ? 'hot' : '') : sky === 'windy' ? 'cloudy' : sky

  useEffect(() => {
    const kind = FALLS[sky]

    return kind && fall(canvas.current!, kind)
  }, [sky])

  return (
    <div className={`sky ${sky}`} aria-hidden="true">
      {['hot', 'cloudy', 'rain', 'storm', 'snow'].map((t) => (
        <i key={t} className={`tint ${t} ${t === tint ? 'on' : ''}`} />
      ))}
      {(sky === 'cloudy' || sky === 'windy') && <i className="shade" />}
      {sky === 'storm' && <i className="flash" />}
      <canvas ref={canvas} />
    </div>
  )
}
