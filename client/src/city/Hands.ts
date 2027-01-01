import type { Eye } from './Eye.ts'

interface Touch {
  x: number
  y: number
  /** Where the finger was when there were last two. */
  from: { x: number; y: number }
}

/** How far a finger has to go before it's dragging, in pixels. */
const SLACK = 4

const TURN = 0.006
const TILT = 0.005

/** Keys, and how far each one slides, turns, tilts or zooms. */
const KEYS: Record<string, { right?: number; down?: number; turn?: number; tilt?: number; zoom?: number }> = {
  ArrowLeft: { right: -1 },
  ArrowRight: { right: 1 },
  ArrowUp: { down: -1 },
  ArrowDown: { down: 1 },
  q: { turn: 1 },
  e: { turn: -1 },
  PageUp: { tilt: 1 },
  PageDown: { tilt: -1 },
  '+': { zoom: 1.35 },
  '=': { zoom: 1.35 },
  '-': { zoom: 1 / 1.35 },
}

/** Moves the view with fingers, a mouse or the keyboard. */
export class Hands {
  private readonly touches = new Map<number, Touch>()
  private readonly stop = new AbortController()
  private dragged = false
  private swinging = false
  /** What two fingers are doing, once it's clear. */
  private pair: 'tilt' | 'turn' | null = null

  constructor(
    private readonly box: HTMLElement,
    private readonly eye: Eye,
    private readonly moved: () => void,
  ) {
    const { signal } = this.stop
    const lift = (e: PointerEvent) => this.lift(e)

    box.addEventListener('pointerdown', (e) => this.touch(e), { signal })
    box.addEventListener('pointermove', (e) => this.move(e), { signal })
    for (const end of ['pointerup', 'pointercancel', 'pointerleave'] as const) box.addEventListener(end, lift, { signal })

    box.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    box.addEventListener('keydown', (e) => this.key(e), { signal })
    box.addEventListener('wheel', (e) => this.roll(e), { signal, passive: false })
    box.addEventListener(
      'click',
      (e) => {
        if (this.dragged) e.stopImmediatePropagation()
      },
      { signal, capture: true },
    )
  }

  dispose() {
    this.stop.abort()
  }

  private touch(e: PointerEvent) {
    if (!this.touches.size) this.dragged = false

    this.swinging = e.button === 2 || e.ctrlKey || e.shiftKey
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY, from: { x: e.clientX, y: e.clientY } })
    this.pair = null
    for (const t of this.touches.values()) t.from = { x: t.x, y: t.y }
  }

  private lift(e: PointerEvent) {
    this.touches.delete(e.pointerId)
    this.pair = null
  }

  private move(e: PointerEvent) {
    const touch = this.touches.get(e.pointerId)

    if (!touch) return

    const [before, now] = [
      { x: touch.x, y: touch.y },
      { x: e.clientX, y: e.clientY },
    ]

    if (!this.dragged && Math.hypot(now.x - before.x, now.y - before.y) < SLACK) return

    if (!this.dragged) this.box.setPointerCapture(e.pointerId)

    this.dragged = true
    this.moved()
    Object.assign(touch, now)

    const other = [...this.touches.values()].find((t) => t !== touch)

    if (other) this.both(touch, before, other)
    else if (this.swinging) this.eye.swing((before.x - now.x) * TURN, (now.y - before.y) * TILT)
    else this.eye.drag(before, now)
  }

  /** Two fingers going up or down together tilt. Otherwise, they pinch to zoom and twist to turn. */
  private both(touch: Touch, before: { x: number; y: number }, other: Touch) {
    this.pair ??= this.meaning(touch, other)
    if (!this.pair) return

    if (this.pair === 'tilt') return this.eye.swing(0, (touch.y - before.y) * 0.5 * TILT)

    const [was, is] = [before, touch].map(({ x, y }) => ({
      long: Math.hypot(x - other.x, y - other.y),
      way: Math.atan2(y - other.y, x - other.x),
    }))

    if (was!.long < 10) return

    const turned = is!.way - was!.way

    this.eye.zoom(is!.long / was!.long, (touch.x + other.x) / 2, (touch.y + other.y) / 2)
    this.eye.swing(Math.atan2(Math.sin(turned), Math.cos(turned)))
  }

  private meaning(a: Touch, b: Touch) {
    const gone = [a, b].map((t) => ({ x: t.x - t.from.x, y: t.y - t.from.y }))
    const [one, two] = gone as [Touch['from'], Touch['from']]
    const far = gone.map(({ x, y }) => Math.hypot(x, y))
    const level = gone.every(({ x, y }) => Math.abs(y) > Math.abs(x) * 1.5)

    if (Math.max(...far) < 10) return null

    if (level && one.y * two.y > 0) return 'tilt'

    return Math.min(...far) > 4 || Math.max(...far) > 22 ? 'turn' : null
  }

  private roll(e: WheelEvent) {
    e.preventDefault()
    this.moved()
    this.eye.zoom(Math.exp(-e.deltaY / (e.ctrlKey ? 120 : 500)), e.clientX, e.clientY)
  }

  private key(e: KeyboardEvent) {
    const does = KEYS[e.key]

    if (!does || e.ctrlKey || e.metaKey || e.altKey) return

    const { right = 0, down = 0, turn = 0, tilt = 0, zoom = 1 } = does
    const step = this.eye.goal.far * 0.12

    e.preventDefault()
    this.moved()
    if (right || down) this.eye.slide(right * step, down * step)

    if (turn || tilt) this.eye.swing(turn * 0.26, tilt * 0.12)

    if (zoom !== 1) this.eye.zoom(zoom)
  }
}
