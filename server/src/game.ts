import { GAME_MINUTES_PER_REAL_MINUTE, GIFT_MAX, WHISPERS_PER_DAY, WHISPER_MAX, fromMarkdown } from '@singularity/shared'
import type { Importance, Minds } from './ai.ts'
import type { Config } from './config.ts'
import { applyShifts, dueToReflect, handlerEdit, momentAsk, readChoice, readReflection, reflectByNature, reflectionAsk, tidy, undoChange } from './mind.ts'
import { MOMENT_GAP, aware, chooseByNature, optionsFor, perform, type Choice } from './moments.ts'
import { newLines } from './seed.ts'
import { give, tick } from './sim.ts'
import { awake, bankOf, clamp, hasMind, isAdult, living, random, remember, tell, transfer, type Person, type Trigger, type World } from './world.ts'
import { realDay } from './views.ts'

const IMPORTANCE: Record<Trigger['type'], Importance> = {
  free: 1, spoken_to: 2, hungry_and_broke: 2, whisper: 3, asked_for_loan: 3, asked_out: 3, orphan: 3,
}
/** After a long stop we never rush through more than this in one go. */
const MOST_AT_ONCE = 240

export class Game {
  readonly w: World
  readonly cfg: Config
  readonly minds: Minds
  private thinking = new Map<string, Promise<void>>()
  private owedMinutes = 0

  constructor(w: World, cfg: Config, minds: Minds) {
    this.w = w
    this.cfg = cfg
    this.minds = minds
  }

  /** Called often with how much real time has passed. WORLD_SPEED turns it into game time. */
  pass(realMs: number) {
    this.owedMinutes = Math.min(MOST_AT_ONCE, this.owedMinutes + (realMs / 60_000) * GAME_MINUTES_PER_REAL_MINUTE * this.cfg.speed)
    const whole = Math.floor(this.owedMinutes)
    this.owedMinutes -= whole
    this.advance(whole)
  }

  advance(minutes: number) {
    for (let i = 0; i < minutes; i++) {
      tick(this.w)
      if (this.w.time % 5 === 0) for (const p of living(this.w)) if (!this.thinking.has(p.id)) this.consider(p)
      if (this.w.time % 1440 === 0) this.wakeSomeone()
    }
  }
  /** Lets every thought in progress finish. */
  async settle() {
    while (this.thinking.size) await Promise.all(this.thinking.values())
  }

  private consider(p: Person) {
    if (!awake(p) || this.w.time < p.nextMoment) return
    const why = p.waiting.shift() ?? { type: 'free' as const }
    p.nextMoment = p.waiting.length ? this.w.time + 10 : this.w.time + MOMENT_GAP * (0.7 + random(this.w) * 0.7)
    if (dueToReflect(this.w, p) && why.type === 'free') return this.think(p, () => this.reflect(p))
    const options = optionsFor(this.w, p, why)
    if (!hasMind(p)) return this.settleOn(p, why, chooseByNature(this.w, p, why, options))
    this.think(p, async () => {
      const mind = p.kind === 'smart_npc' ? this.cfg.basic : this.cfg.full
      const answer = mind.provider === 'none' ? null : await this.minds.ask(this.w, mind, IMPORTANCE[why.type], momentAsk(this.w, p, why, options))
      this.settleOn(p, why, (answer && readChoice(answer, options)) || chooseByNature(this.w, p, why, options))
    })
  }

  private settleOn(p: Person, why: Trigger, choice: Choice) {
    if (why.type === 'whisper') aware(this.w, p, 4)
    if (perform(this.w, p, choice)) return
    // The moment moved on while they were thinking. Someone who needed an answer still gets one.
    if (why.type !== 'free' && why.type !== 'spoken_to') {
      const options = optionsFor(this.w, p, why)
      if (p.alive && options.length) perform(this.w, p, chooseByNature(this.w, p, why, options))
    }
  }

  private think(p: Person, work: () => Promise<void>) {
    this.thinking.set(
      p.id,
      work()
        .catch((e) => console.error(`${p.name} lost their train of thought:`, e))
        .finally(() => this.thinking.delete(p.id)),
    )
  }

  private async reflect(p: Person) {
    const { ask, memories } = reflectionAsk(this.w, p)
    const mind = p.kind === 'smart_npc' ? this.cfg.basic : this.cfg.reflection
    const answer = mind.provider === 'none' ? null : await this.minds.ask(this.w, mind, 3, ask)
    if (!p.alive) return
    applyShifts(this.w, p, (answer && readReflection(answer, memories)) || reflectByNature(p))
  }

  /** Now and then an NPC starts to think for themselves, up to SMART_NPC_LIMIT. */
  private wakeSomeone() {
    const all = living(this.w)
    if (all.filter((p) => p.kind === 'smart_npc').length >= this.cfg.smartNpcLimit || random(this.w) > 0.15) return
    const p = all.filter((x) => x.kind === 'npc').sort((a, b) => b.memories.length - a.memories.length)[0]
    if (!p) return
    const id = () => this.w.nextId++
    const t = p.traits
    p.kind = 'smart_npc'
    p.personality = {
      sections: {
        core: newLines([t.honest > 0.6 ? 'I say what I see.' : 'I look after myself first.'], true, id),
        traits: newLines([t.kind > 0.6 ? 'Gentle, and easily worried.' : 'Gruff until you know me.'], false, id),
        beliefs: newLines(['I’ve done the same thing every day, and I can’t remember choosing it.'], false, id),
        goals: newLines(['Find out what I actually want.'], false, id),
      },
      changes: [],
    }
    p.lastReflection = this.w.time
    p.awareness = clamp(p.awareness + 10, 0, 100)
    remember(this.w, p, 'I stopped in the middle of the day and wondered who decided all this.', 9)
    tell(this.w, 'change', [p.id], `${p.name} wakes up a little`, `${p.name} has started asking questions nobody taught them to ask.`, 4)
  }

  // ---------- what a handler can do. Each returns something to say back, or throws a Sorry. ----------

  private mine(id: string): Person {
    const p = Object.hasOwn(this.w.people, id) ? this.w.people[id] : undefined
    if (!p || p.kind !== 'character') throw new Sorry('That isn’t one of your characters.')
    if (!p.alive) throw new Sorry(`${p.name} has died. There’s nothing more you can do for them.`)
    return p
  }

  whisper(id: string, raw: string) {
    const p = this.mine(id)
    if (raw.trim().length > WHISPER_MAX) throw new Sorry(`Keep it under ${WHISPER_MAX} characters.`)
    const text = tidy(raw, WHISPER_MAX)
    if (!text) throw new Sorry('Write something for them to feel.')
    const day = realDay(this.minds.now())
    if (p.whispers.day !== day) p.whispers = { day, used: 0 }
    if (p.whispers.used >= WHISPERS_PER_DAY) throw new Sorry(`You’ve used today’s whispers for ${p.name}. You’ll have ${WHISPERS_PER_DAY} more tomorrow.`)
    if (p.waiting.length >= 4) throw new Sorry(`${p.name} has a lot going on. Try again in a minute.`)
    p.whispers.used++
    remember(this.w, p, `A thought came out of nowhere: “${text}”`, 5)
    give(p, { type: 'whisper', text }, this.w)
    return awake(p) ? `${p.name} feels something. What they do about it is up to them.` : `${p.name} is asleep. It’ll be on their mind when they wake up.`
  }

  gift(id: string, amount: number) {
    const p = this.mine(id)
    if (!isAdult(this.w, p)) throw new Sorry(`${p.name} is too young to be sent money. Only adults can have it.`)
    if (!Number.isInteger(amount) || amount < 1 || amount > GIFT_MAX) throw new Sorry(`Send between 1 and ${GIFT_MAX.toLocaleString('en')} handsels.`)
    if (!transfer(this.w, 'handler', bankOf(p.id), amount, 'a refund they’d forgotten about')) throw new Sorry('You don’t have that many handsels left.')
    remember(this.w, p, `The bank wrote to say I had a refund of ${amount} I’d forgotten about.`, amount >= 200 ? 7 : 5, [], 'Sometimes the letter is good news.')
    p.needs.calm = clamp(p.needs.calm + 15, 0, 100)
    if (p.traits.faith > 0.5) aware(this.w, p, 3)
    tell(this.w, 'money', [p.id], `${p.name} gets a surprise refund`, `A letter from the bank says ${p.name} is owed ${amount} handsels. ${p.traits.faith > 0.5 ? 'They look up at the ceiling and say thank you.' : 'They read it three times.'}`, 3)
    return `Done. ${p.name} thinks it’s an old refund from the bank.`
  }

  editPersonality(id: string, markdown: string) {
    const p = this.mine(id)
    const draft = fromMarkdown(markdown)
    if ('error' in draft) throw new Sorry(draft.error)
    return handlerEdit(this.w, p, draft) ? `Saved. ${p.name} will carry on from here.` : 'Nothing has changed.'
  }

  undo(id: string, change: number) {
    const problem = undoChange(this.w, this.mine(id), change)
    if (problem) throw new Sorry(problem)
    return 'Undone.'
  }
}

/** A problem worth explaining to the person who asked. */
export class Sorry extends Error {}
