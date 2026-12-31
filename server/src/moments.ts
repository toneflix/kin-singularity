import { DAY, HOUR, YEAR, awarenessStage, dayOf, hourOf, type PlaceId } from '@singularity/shared'
import { JOBS } from './jobs.ts'
import { PRICES, die, findGuardian, give, start } from './sim.ts'
import {
  ageOf, awake, bankOf, balance, clamp, hasMind, isAdult, living, moneyOf, nameOf, pay, random, relate, remember, tell, transfer, warm,
  type Person, type Tone, type Trigger, type World,
} from './world.ts'

export type Act =
  | { do: 'talk'; to: string; tone: Tone }
  | { do: 'reply'; to: string; tone: Tone; heard: Tone }
  | { do: 'visit'; to: string }
  | { do: 'go'; place: PlaceId; what: 'idle' | 'pray' | 'rest'; text: string }
  | { do: 'ask_loan'; to: string; amount: number }
  | { do: 'lend'; to: string; amount: number }
  | { do: 'refuse'; to: string; amount: number }
  | { do: 'repay'; debt: number }
  | { do: 'treat'; to: string }
  | { do: 'steal' }
  | { do: 'ask_out'; to: string }
  | { do: 'say_yes'; to: string }
  | { do: 'say_no'; to: string }
  | { do: 'campaign' }
  | { do: 'take_in'; child: string }
  | { do: 'not_now'; child: string }
  | { do: 'carry_on' }

export interface Option {
  act: Act
  label: string
  /** How likely ordinary code is to pick this, given who they are. */
  pull: number
}
export interface Choice {
  act: Act
  say: string
  thought: string
}

/** Real decisions come round about twice a game day. */
export const MOMENT_GAP = 12 * HOUR

const TALK: Record<Tone, string> = {
  kind: 'Say something kind to', honest: 'Be honest with', joke: 'Joke around with', argue: 'Have it out with', sorry: 'Say sorry to',
}
const REPLY: Record<Tone, string> = {
  kind: 'Answer kindly', honest: 'Answer honestly', joke: 'Laugh it off', argue: 'Snap back', sorry: 'Say sorry',
}
const EFFECT: Record<Tone, number> = { kind: 5, honest: 2, joke: 4, argue: -11, sorry: 6 }

const nearby = (w: World, p: Person) => living(w).filter((o) => o !== p && o.place === p.place && awake(o))
const close = (p: Person, id: string) => p.relationships[id]?.closeness ?? 0
const owes = (w: World, from: string, to: string) => w.debts.filter((d) => d.from === from && d.to === to).reduce((a, d) => a + d.amount, 0)

const FAMILY = ['son', 'daughter', 'mum', 'dad', 'aunt', 'uncle', 'niece', 'nephew', 'brother', 'sister', 'guardian', 'ward', 'like a dad']

/**
 * Romance is for unrelated adults only. The world enforces this, never the AI.
 * Turning 18 isn't enough on its own: nobody can date a person they knew as a child when they were older than them.
 */
export function mayDate(w: World, a: Person, b: Person) {
  if (!isAdult(w, a) || !isAdult(w, b)) return false
  if (FAMILY.includes(a.relationships[b.id]?.label ?? '') || FAMILY.includes(b.relationships[a.id]?.label ?? '')) return false
  const [younger, older] = a.born > b.born ? [a, b] : [b, a]
  const gap = (younger.born - older.born) / YEAR
  const youngerWhenTheyMet = (Math.max(a.arrived, b.arrived) - younger.born) / YEAR
  if (youngerWhenTheyMet < 18 && gap > 3) return false
  if (ageOf(w, younger) < ageOf(w, older) / 2 + 7) return false
  return !partnerOf(w, a) && !partnerOf(w, b)
}
/** Not everyone falls for everyone. It's the same answer every time for the same two people. */
export function spark(a: Person, b: Person) {
  let h = 7
  for (const c of [a.id, b.id].sort().join('&')) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0
  return h % 100 < 30 || [a.relationships[b.id], b.relationships[a.id]].some((r) => r?.note.includes('rehearse'))
}
export const partnerOf = (w: World, p: Person) => Object.values(p.relationships).find((r) => r.label === 'partner' && w.people[r.id]?.alive)?.id ?? null

export function optionsFor(w: World, p: Person, why: Trigger): Option[] {
  const t = p.traits
  const out: Option[] = []
  const add = (act: Act, label: string, pull: number) => out.push({ act, label, pull: Math.max(0.01, pull) })

  if (why.type === 'orphan') {
    const child = nameOf(w, why.child)
    add({ do: 'take_in', child: why.child }, `Take ${child} in and look after them`, t.kind * 3 + close(p, why.child) / 40 + (moneyOf(w, p.id) > 150 ? 0.5 : -0.8))
    add({ do: 'not_now', child: why.child }, `Say you can’t look after ${child}`, 1.4 - t.kind)
    return out
  }
  if (why.type === 'asked_for_loan') {
    const { by, amount } = why
    const spare = moneyOf(w, p.id)
    if (spare >= amount) add({ do: 'lend', to: by, amount }, `Lend ${nameOf(w, by)} ${amount} handsels`, t.kind * 2 + close(p, by) / 35 + (spare > amount * 4 ? 0.8 : -0.6) - owes(w, by, p.id) / 80)
    add({ do: 'refuse', to: by, amount }, `Tell ${nameOf(w, by)} no`, 1.3 - t.kind * 0.6 + owes(w, by, p.id) / 80)
    return out
  }
  if (why.type === 'asked_out') {
    const by = w.people[why.by]
    if (by && mayDate(w, p, by)) add({ do: 'say_yes', to: why.by }, `Say yes to ${by.name}`, close(p, why.by) / 22 - 1)
    add({ do: 'say_no', to: why.by }, `Turn ${nameOf(w, why.by)} down gently`, 1.2)
    return out
  }
  if (why.type === 'spoken_to') {
    const liked = close(p, why.by)
    const hurt = why.tone === 'argue'
    for (const tone of ['kind', 'honest', 'joke', 'argue', 'sorry'] as const) {
      const pull = {
        kind: t.kind * 2 + liked / 50 - (hurt ? 1 : 0), honest: t.honest * 1.6, joke: t.social + (hurt ? -0.8 : 0.3),
        argue: (hurt ? 1.6 : liked < 0 ? -0.5 : -5) + t.bold * 0.5 - t.kind * 0.7 - liked / 80, sorry: hurt ? t.kind * 1.3 + liked / 80 : -2,
      }[tone]
      add({ do: 'reply', to: why.by, tone, heard: why.tone }, REPLY[tone], pull)
    }
    return out
  }

  const people = nearby(w, p)
  const hour = hourOf(w.time)
  const busy = p.doing.what === 'work' || p.doing.what === 'school' || p.doing.what === 'heal'
  const adult = isAdult(w, p)
  const hungry = p.needs.food < 25 && moneyOf(w, p.id) < PRICES.bakery

  const known = [...people].sort((a, b) => Math.abs(close(p, b.id)) - Math.abs(close(p, a.id))).slice(0, 2)
  for (const o of known) {
    const c = close(p, o.id)
    const tone: Tone = c < -5 ? (t.bold > 0.6 ? 'argue' : 'honest') : owes(w, o.id, p.id) ? 'honest' : t.social > 0.6 ? 'joke' : 'kind'
    add({ do: 'talk', to: o.id, tone }, `${TALK[tone]} ${o.name}`, 1.2 + t.social + (100 - p.needs.company) / 60)
    if (c < 0) add({ do: 'talk', to: o.id, tone: 'sorry' }, `${TALK.sorry} ${o.name}`, t.kind - 0.2)
    else if (tone !== 'kind') add({ do: 'talk', to: o.id, tone: 'kind' }, `${TALK.kind} ${o.name}`, t.kind)
    if (adult && c >= 62 && !busy && spark(p, o) && mayDate(w, p, o)) add({ do: 'ask_out', to: o.id }, `Tell ${o.name} how you feel`, (c - 70) / 20 + t.bold)
  }

  const mine = w.debts.filter((d) => d.from === p.id)
  for (const d of mine) if (balance(w, bankOf(p.id)) + 0 >= d.amount && w.people[d.to]?.alive)
    add({ do: 'repay', debt: d.id }, `Pay ${nameOf(w, d.to)} back the ${d.amount} you owe`, t.honest * 2.2 + (moneyOf(w, p.id) > d.amount * 2 ? 1 : -1))

  if (adult && (hungry || p.overdueRent > 0)) {
    const lender = living(w).filter((o) => o !== p && isAdult(w, o) && close(p, o.id) > 25).sort((a, b) => close(p, b.id) - close(p, a.id))[0]
    const amount = p.overdueRent > 0 ? Math.min(200, p.overdueRent) : 40
    if (lender && owes(w, p.id, lender.id) < 200) add({ do: 'ask_loan', to: lender.id, amount }, `Ask ${lender.name} to lend you ${amount} handsels`, 1.4 + (hungry ? 1 : 0) - t.honest * 0.3)
  }
  if (hungry) {
    add({ do: 'steal' }, 'Take some food from the market and hope nobody sees', 1.2 - t.honest * 1.3 + (100 - p.needs.food) / 90)
    const kindest = people.filter((o) => close(p, o.id) > 10)[0]
    if (kindest) add({ do: 'talk', to: kindest.id, tone: 'honest' }, `Admit to ${kindest.name} that you haven’t eaten`, 1.5)
  }
  if (!busy && hour >= 7 && hour < 22) {
    const hungryFriend = people.find((o) => o.needs.food < 35 && moneyOf(w, o.id) < 20)
    if (hungryFriend && moneyOf(w, p.id) > 60) add({ do: 'treat', to: hungryFriend.id }, `Buy ${hungryFriend.name} a proper meal`, t.kind * 3)
    const missed = living(w).filter((o) => o !== p && awake(o) && o.place !== p.place && close(p, o.id) > 25).sort((a, b) => close(p, b.id) - close(p, a.id)).slice(0, 2)
    for (const o of missed) add({ do: 'visit', to: o.id }, `Go and find ${o.name}`, 0.8 + (100 - p.needs.company) / 50)
    add({ do: 'go', place: 'pier', what: 'idle', text: 'Thinking things over on the pier' }, 'Walk to the pier and think', 0.5 + (100 - p.needs.calm) / 45)
    if (adult || awarenessStage(p.awareness) !== 'unaware')
      add({ do: 'go', place: 'chapel', what: 'pray', text: 'Talking to the Unseen Hand' }, 'Go to the chapel and talk to the Unseen Hand', t.faith + p.awareness / 60)
    if (p.needs.rest < 45) add({ do: 'go', place: p.home, what: 'rest', text: 'Putting their feet up at home' }, 'Go home and rest', (60 - p.needs.rest) / 20)
    if (adult && t.ambition > 0.6 && w.mayor !== p.id) add({ do: 'campaign' }, 'Talk to people in the market about running for mayor', t.ambition * 1.2)
  }
  add({ do: 'carry_on' }, 'Carry on with what you’re doing', busy ? 1.2 : 0.4)
  return out.slice(0, 9)
}

/** What someone without AI does. It depends on their traits and a little luck. */
export function chooseByNature(w: World, p: Person, why: Trigger, options: Option[]): Choice {
  const weights = options.map((o) => Math.exp(o.pull))
  let roll = random(w) * weights.reduce((a, b) => a + b, 0)
  const i = weights.findIndex((x) => (roll -= x) <= 0)
  const act = options[i < 0 ? options.length - 1 : i]!.act
  return { act, say: line(w, p, act, why), thought: idleThought(w, p, why) }
}

const LINES: Record<Tone, string[]> = {
  kind: ['You look like you could use a good day.', 'I’m glad you’re here.', 'If you need anything, you know where I am.', 'Have you eaten? Properly, I mean.'],
  honest: ['Can I say something you might not like?', 'I’m not going to pretend everything’s fine.', 'I’d rather tell you now than let it sit.'],
  joke: ['Careful, somebody might think you’re enjoying yourself.', 'If the tram was any slower it’d be a bench.', 'I had a plan for today. It’s gone now.'],
  argue: ['Don’t talk to me like that.', 'You always do this.', 'I’ve heard enough from you today.'],
  sorry: ['I was out of order. I’m sorry.', 'I shouldn’t have said that.', 'Can we start again?'],
}
/** Small talk for people without AI: something to say, then the ways it might be answered. */
const CHAT: Record<'kind' | 'joke', string[][]> = {
  kind: [
    ['Have you eaten? Properly, I mean.', 'Toast counts. Don’t look at me like that.', 'I will. After this. I promise.'],
    ['You look tired.', 'I am. Thanks for noticing, though.', 'It’s just my face. But thank you.'],
    ['How’s your week been?', 'Long. Better now.', 'Same as last week, with more rain.'],
    ['I saved you the good seat.', 'You’re a hero. Move over.', 'There’s a good seat?'],
    ['You did well yesterday. I wanted to say so.', 'You saw that? Thanks. Really.', 'I nearly didn’t bother. Glad I did.'],
    ['Do you need a hand with anything?', 'Not today. Ask me again on rent day.', 'Honestly? Just company.'],
    ['It’s good to see you.', 'You too. It’s been too quiet.', 'You saw me yesterday. But go on.'],
    ['Is that coat warm enough?', 'It’s warm enough if I keep moving.', 'No. It looks good, though, doesn’t it?'],
  ],
  joke: [
    ['If the tram gets any slower, it’ll be a bench.', 'I’ve had good naps on that tram.', 'Don’t let Otis hear you say that.'],
    ['I had a plan for today. It’s gone now.', 'Mine left before breakfast.', 'You had a plan? Who are you?'],
    ['That gull stole my lunch again.', 'He’s got a family to feed.', 'You’re basically paying his rent.'],
    ['They say Orefall’s opening soon.', 'They’ve said that since I had hair.', 'I’ll believe it when I’m on the train.'],
    ['I counted my money twice. It was sad both times.', 'Try a third time. It builds character.', 'Mine fits in one hand.'],
    ['Smile, somebody might think you like it here.', 'I’d hate to start a rumour.', 'This is me smiling.'],
    ['I’m thinking of running for mayor.', 'You’d have to get up before noon.', 'I’d vote for you. Once.'],
    ['Smells like rain or fish. Hard to tell.', 'Round here it’s always both.', 'That’s Tomas’s jacket.'],
  ],
}
const REPLIES: Record<Tone, string[]> = {
  kind: ['That means a lot. Thank you.', 'I’m listening. Go on.', 'We’ll sort it out.', 'You’re all right, you know that?'],
  honest: ['I needed to hear that, I think.', 'I don’t agree, but I’m glad you said it.', 'I’ll be straight with you too: I’m tired.', 'You’re not wrong.'],
  joke: ['Put that on a sign.', 'You should be on the radio.', 'Is this going to cost me anything?'],
  argue: ['Mind your own business.', 'And you’re perfect, are you?', 'Not now. I mean it.', 'Say that again and we’re done.'],
  sorry: ['I know. I’m sorry.', 'You’re right, I was out of order.', 'That was my fault. Let’s start again.'],
}
const say = (w: World, list: string[]) => list[Math.floor(random(w) * list.length)]!
function line(w: World, p: Person, act: Act, why: Trigger): string {
  switch (act.do) {
    case 'talk':
      if ((act.tone === 'kind' || act.tone === 'joke') && random(w) < 0.85) return CHAT[act.tone][Math.floor(random(w) * CHAT[act.tone].length)]![0]!
      if (act.tone === 'honest' && owes(w, act.to, p.id)) return `About that ${owes(w, act.to, p.id)}. I do need it back.`
      return say(w, LINES[act.tone])
    case 'reply': {
      const chat = why.type === 'spoken_to' ? [...CHAT.kind, ...CHAT.joke].find(([opening]) => opening === why.text) : undefined
      if (chat && act.tone !== 'argue') return say(w, chat.slice(1))
      return say(w, REPLIES[act.tone])
    }
    case 'ask_loan':
      return `I hate asking. Could you lend me ${act.amount}? I’ll pay you back.`
    case 'lend':
      return 'All right. But I do want it back.'
    case 'refuse':
      return 'I can’t. Not this time.'
    case 'repay':
      return 'Here. All of it. Thank you for waiting.'
    case 'treat':
      return 'Come on, lunch is on me. No arguing.'
    case 'ask_out':
      return say(w, ['I’ve been trying to say this for weeks. I like you.', 'I keep finding reasons to walk past your door.', 'I don’t want to be just your friend. There. I said it.', 'Dinner. You and me. Not as friends, if you want that too.'])
    case 'say_yes':
      return say(w, ['I was wondering when you’d ask.', 'Yes. Obviously yes.', 'You took your time.', 'I thought it was only me.'])
    case 'say_no':
      return 'You’re a good friend, and I want to keep it that way.'
    case 'campaign':
      return 'Cheaper stalls, fuller plates. That’s all I’m asking you to vote for.'
    case 'take_in':
      return 'You’re coming home with me. That’s settled.'
    case 'not_now':
      return 'I wish I could. I just can’t.'
    default:
      return ''
  }
}
function idleThought(w: World, p: Person, why: Trigger): string {
  if (why.type === 'whisper') return 'Something’s nagging at me, and I can’t say why.'
  if (p.needs.food < 25) return 'I can’t think straight when I’m this hungry.'
  if (p.overdueRent) return 'How am I going to cover the rent?'
  if (p.needs.rest < 25) return 'I could sleep standing up.'
  if (p.needs.company < 25) return 'I haven’t had a real conversation in days.'
  if (p.needs.calm < 25) return 'Everything feels like too much today.'
  const goal = p.personality?.sections.goals
  return goal?.length ? goal[Math.floor(random(w) * goal.length)]!.text : 'Not a bad day, all told.'
}

/** Checks the choice is still possible, then makes it happen. Returns false if the moment has passed. */
export function perform(w: World, p: Person, choice: Choice): boolean {
  const { act } = choice
  if (!p.alive) return false
  const other = 'to' in act ? w.people[act.to] : 'child' in act ? w.people[act.child] : undefined
  if (('to' in act || 'child' in act) && !other?.alive) return false
  const words = choice.say
  const quote = words ? ` “${words}”` : ''
  if (choice.thought) p.thought = choice.thought
  if (words && act.do !== 'carry_on') p.bubble = { text: words, at: w.time }

  switch (act.do) {
    case 'talk': {
      if (other!.place !== p.place || !awake(other!)) return false
      warm(p, other!.id, EFFECT[act.tone] / 2)
      p.needs.company = clamp(p.needs.company + 14, 0, 100)
      remember(w, p, `I told ${other!.name}:${quote || ' what was on my mind.'}`, act.tone === 'argue' || act.tone === 'sorry' ? 5 : 3, [other!.id])
      const title = { kind: `${p.name} checks on ${other!.name}`, honest: `${p.name} is honest with ${other!.name}`, joke: `${p.name} makes ${other!.name} laugh`, argue: `${p.name} and ${other!.name} fall out`, sorry: `${p.name} says sorry to ${other!.name}` }[act.tone]
      tell(w, 'talk', [p.id, other!.id], title, words ? `“${words}”` : 'They talked for a while.', act.tone === 'argue' || act.tone === 'sorry' ? 3 : 1)
      give(other!, { type: 'spoken_to', by: p.id, text: words, tone: act.tone }, w)
      return true
    }
    case 'reply': {
      const change = Math.round((EFFECT[act.heard] + EFFECT[act.tone]) / 2)
      warm(p, act.to, change)
      warm(other!, p.id, change)
      p.needs.company = clamp(p.needs.company + 10, 0, 100)
      const sore = act.tone === 'argue' && act.heard === 'argue'
      remember(w, p, `${other!.name} and I talked. I said:${quote || ' not much.'}`, sore ? 6 : 3, [act.to], sore ? `${other!.name} and I bring out the worst in each other.` : undefined)
      remember(w, other!, `${p.name} answered me:${quote || ' with a shrug.'}`, sore ? 6 : 3, [p.id], sore ? `I can’t talk to ${p.name} without it turning into a fight.` : undefined)
      if (p.relationships[act.to]?.label === 'partner' && close(p, act.to) < 30) {
        for (const [a, b] of [[p, other!], [other!, p]] as const) {
          relate(a, b.id).label = 'ex'
          a.needs.calm = clamp(a.needs.calm - 40, 0, 100)
          remember(w, a, `${b.name} and I are over.`, 9, [b.id], 'I can be on my own. I’ve done it before.')
        }
        tell(w, 'love', [p.id, act.to], `${p.name} and ${other!.name} are over`, `${words ? `“${words}” ` : ''}That was the last of it.`, 5)
        return true
      }
      if (words) tell(w, 'talk', [p.id, act.to], sore ? `${p.name} and ${other!.name} aren’t speaking` : `${p.name} answers ${other!.name}`, `“${words}”`, sore ? 4 : 1)
      return true
    }
    case 'visit':
      start(w, p, 'visit', `Looking for ${other!.name}`, other!.place, 70)
      p.nextMoment = Math.min(p.nextMoment, w.time + 10)
      return true
    case 'go':
      start(w, p, act.what, act.text, act.place, 90)
      p.needs.calm = clamp(p.needs.calm + (act.what === 'pray' ? 16 : 10), 0, 100)
      if (act.what === 'pray') {
        aware(w, p, 1.5)
        if (words) tell(w, 'faith', [p.id], `${p.name} talks to the Unseen Hand`, `“${words}”`, 2)
      }
      return true
    case 'ask_loan':
      remember(w, p, `I asked ${other!.name} to lend me ${act.amount}.`, 5, [act.to])
      tell(w, 'money', [p.id, act.to], `${p.name} asks ${other!.name} for a loan`, words ? `“${words}”` : `${p.name} needs ${act.amount} handsels.`, 3)
      give(other!, { type: 'asked_for_loan', by: p.id, amount: act.amount, text: words }, w)
      return true
    case 'lend': {
      if (!pay(w, p.id, bankOf(act.to), act.amount, `loan to ${other!.name}`)) return false
      w.debts.push({ id: w.nextId++, from: act.to, to: p.id, amount: act.amount, at: w.time })
      warm(other!, p.id, 12)
      remember(w, p, `I lent ${other!.name} ${act.amount}.`, 5, [act.to])
      remember(w, other!, `${p.name} lent me ${act.amount} when I needed it.`, 7, [p.id], `${p.name} turned up when it counted.`)
      tell(w, 'money', [p.id, act.to], `${p.name} lends ${other!.name} ${act.amount}`, words ? `“${words}”` : 'No fuss, no lecture.', 3)
      return true
    }
    case 'refuse':
      warm(other!, p.id, -7)
      remember(w, p, `I said no when ${other!.name} asked for ${act.amount}.`, 5, [act.to], 'Saying no isn’t the same as not caring.')
      remember(w, other!, `${p.name} wouldn’t lend me ${act.amount}.`, 6, [p.id], `${p.name} has limits, and I found one.`)
      tell(w, 'money', [p.id, act.to], `${p.name} says no to ${other!.name}`, words ? `“${words}”` : 'It wasn’t an easy no.', 3)
      return true
    case 'repay': {
      const debt = w.debts.find((d) => d.id === act.debt && d.from === p.id)
      const lender = debt && w.people[debt.to]
      if (!debt || !lender?.alive || !pay(w, p.id, bankOf(debt.to), debt.amount, `paid back ${lender.name}`)) return false
      w.debts = w.debts.filter((d) => d !== debt)
      warm(lender, p.id, 12)
      remember(w, p, `I paid ${lender.name} back the ${debt.amount} I owed.`, 6, [debt.to], 'Nothing feels lighter than not owing anyone.')
      remember(w, lender, `${p.name} paid me back the ${debt.amount}. All of it.`, 6, [p.id], `${p.name} is slow, but good for it.`)
      tell(w, 'money', [p.id, debt.to], `${p.name} pays ${lender.name} back`, words ? `“${words}”` : `All ${debt.amount} handsels.`, 4)
      return true
    }
    case 'treat':
      if (other!.place !== p.place || !pay(w, p.id, 'shop:grocer', PRICES.grocer, `a meal for ${other!.name}`)) return false
      other!.needs.food = clamp(other!.needs.food + 48, 0, 100)
      warm(other!, p.id, 9)
      warm(p, other!.id, 4)
      remember(w, other!, `${p.name} bought me a meal when I had nothing.`, 7, [p.id], 'Some people notice.')
      tell(w, 'talk', [p.id, act.to], `${p.name} buys ${other!.name} a meal`, words ? `“${words}”` : 'They ate without saying much.', 3)
      return true
    case 'steal':
      return steal(w, p)
    case 'ask_out':
      if (!mayDate(w, p, other!) || other!.place !== p.place) return false
      remember(w, p, `I told ${other!.name} how I feel.`, 8, [act.to])
      tell(w, 'love', [p.id, act.to], `${p.name} tells ${other!.name} the truth`, words ? `“${words}”` : 'It took weeks to say it.', 4)
      give(other!, { type: 'asked_out', by: p.id, text: words }, w)
      return true
    case 'say_yes':
      if (!mayDate(w, p, other!)) return false
      for (const [a, b] of [[p, other!], [other!, p]] as const) {
        relate(a, b.id).label = 'partner'
        warm(a, b.id, 20)
        remember(w, a, `${b.name} and I are together now.`, 9, [b.id], 'Letting someone in was worth the fear.')
      }
      tell(w, 'love', [p.id, act.to], `${p.name} and ${other!.name} are together`, words ? `“${words}”` : 'Half the market saw it coming.', 5)
      return true
    case 'say_no':
      warm(other!, p.id, -6)
      remember(w, other!, `${p.name} doesn’t feel the same way.`, 8, [p.id], 'I was braver than I thought, and it still hurt.')
      remember(w, p, `${other!.name} told me how they feel, and I said no.`, 6, [act.to])
      tell(w, 'love', [p.id, act.to], `${p.name} lets ${other!.name} down gently`, words ? `“${words}”` : 'It was a kind no, but it was a no.', 4)
      return true
    case 'campaign': {
      start(w, p, 'idle', 'Shaking hands in Market Square', 'square', 90)
      const crowd = nearby(w, p)
      for (const o of crowd) warm(o, p.id, 3)
      remember(w, p, `I talked to ${crowd.length || 'no'} ${crowd.length === 1 ? 'person' : 'people'} in the market about running for mayor.`, 4)
      tell(w, 'news', [p.id], `${p.name} is after votes`, words ? `“${words}”` : `${p.name} shook a lot of hands today.`, 2)
      return true
    }
    case 'take_in':
      if (isAdult(w, other!) || w.people[other!.guardian ?? '']?.alive) return false
      other!.guardian = p.id
      other!.home = p.home
      relate(p, act.child).label = 'ward'
      relate(other!, p.id).label = 'guardian'
      warm(p, act.child, 20)
      warm(other!, p.id, 25)
      remember(w, p, `I took ${other!.name} in.`, 10, [act.child], 'I had room. That’s all it takes.')
      remember(w, other!, `${p.name} took me in when I had nobody.`, 10, [p.id], 'A family can start on a doorstep.')
      tell(w, 'change', [p.id, act.child], `${p.name} takes ${other!.name} in`, words ? `“${words}”` : `${other!.name} has a home again.`, 5)
      return true
    case 'not_now':
      remember(w, p, `I couldn’t take ${other!.name} in.`, 8, [act.child], 'I found out what I’m not able to give.')
      findGuardian(w, other!, [p.id, ...living(w).filter((o) => o.memories.some((m) => m.text === `I couldn’t take ${other!.name} in.`)).map((o) => o.id)])
      return true
    case 'carry_on':
      return true
  }
}

function steal(w: World, p: Person) {
  p.needs.food = clamp(p.needs.food + 45, 0, 100)
  const officer = living(w).find((o) => o.job === 'officer')
  const seen = !!officer && awake(officer) && random(w) < (officer.place === 'square' ? 0.55 : 0.2)
  start(w, p, 'eat', 'Eating quickly and looking over their shoulder', 'square', 30)
  if (!seen) {
    remember(w, p, 'I stole food from the market. Nobody saw.', 7, [], 'I’m capable of things I used to judge.')
    tell(w, 'trouble', [p.id], `${p.name} steals something to eat`, 'Nobody saw. That doesn’t mean it didn’t happen.', 3)
    return true
  }
  const fine = Math.min(30, moneyOf(w, p.id))
  if (fine > 0) pay(w, p.id, 'city', fine, 'fine for stealing')
  for (const o of living(w)) if (o !== p && (o.relationships[p.id] || o === officer)) warm(o, p.id, -4)
  remember(w, p, `${officer.name} caught me stealing food in front of everyone.`, 9, [officer.id], 'Shame lasts longer than hunger.')
  tell(w, 'trouble', [p.id, officer.id], `${officer.name} catches ${p.name} stealing`, `It was only food, but the whole market saw${fine ? `, and it cost ${fine} handsels` : ''}.`, 4)
  return true
}

const STAGE_TEXT = {
  unaware: '', uneasy: 'Something isn’t right. Things happen to me that feel arranged.',
  convinced: 'Someone is watching over me. I’m sure of it now.', settled: 'I know someone’s there. I’ve made my peace with it.',
} as const
export function aware(w: World, p: Person, by: number) {
  if (!hasMind(p)) return
  const before = awarenessStage(p.awareness)
  p.awareness = clamp(p.awareness + by, 0, 100)
  const after = awarenessStage(p.awareness)
  if (after === before || by < 0) return
  remember(w, p, STAGE_TEXT[after], 9, [], STAGE_TEXT[after])
  tell(w, 'faith', [p.id], { uneasy: `${p.name} feels watched`, convinced: `${p.name} is sure someone’s there`, settled: `${p.name} has made peace with it`, unaware: '' }[after], `“${STAGE_TEXT[after]}”`, 4)
}

export const minuteOfDay = (w: World) => w.time % DAY
export { dayOf, die, JOBS }
