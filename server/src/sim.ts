import { DAY, HOUR, YEAR, dayOf, hourOf, type PlaceId } from '@singularity/shared'
import { JOBS } from './jobs.ts'
import { makePerson } from './seed.ts'
import {
  ageOf, awake, balance, bankOf, cashOf, clamp, hasMind, isAdult, living, moneyOf, pay, pick, random, remember, tell,
  transfer, warm, type Doing, type JobId, type Person, type Trigger, type World,
} from './world.ts'

export const RENT = 140
export const RENT_DAYS = 7
export const PRICES = { grocer: 12, bakery: 9, bar: 16, clinic: 25 }
/** What the city would like to keep in its purse. The council nudges the levy to stay near it. */
const TREASURY_TARGET = 20000
const AID_COST = 8

/** Moves the world forward by one game minute. Everything here is plain code: no AI, no waiting. */
export function tick(w: World) {
  w.time++
  if (w.time % 10 === 0) for (const p of living(w)) live(w, p)
  if (w.time % HOUR === 0) hourly(w)
  if (w.time % DAY === 0) daily(w)
}

export function give(p: Person, trigger: Trigger, w: World) {
  if (!p.alive || p.waiting.length >= 4) return
  p.waiting.push(trigger)
  // If they're asleep, it's the first thing they deal with when they wake up.
  p.nextMoment = Math.min(p.nextMoment, w.time)
}

function setDoing(w: World, p: Person, what: Doing['what'], text: string, place: PlaceId, minutes: number) {
  p.doing = { what, text, since: w.time, until: w.time + minutes }
  p.place = place
}
export const start = setDoing

/** Ten minutes of someone's life. */
function live(w: World, p: Person) {
  const asleep = p.doing.what === 'sleep'
  const n = p.needs
  const h = 1 / 6
  n.food = clamp(n.food - (asleep ? 1.6 : 3.4) * h, 0, 100)
  n.rest = clamp(n.rest + (asleep ? 10 : p.doing.what === 'rest' ? 4 : p.doing.what === 'work' ? -7 : -5) * h, 0, 100)
  const company = !asleep && living(w).some((o) => o !== p && o.place === p.place && awake(o) && (p.relationships[o.id]?.closeness ?? 0) > 20)
  n.company = clamp(n.company + (company ? 2.2 : asleep ? -0.8 : -2.4) * h, 0, 100)
  const broke = moneyOf(w, p.id) < 20 && isAdult(w, p)
  n.calm = clamp(n.calm + (asleep ? 1 : broke || p.overdueRent ? -2.5 : n.food < 20 ? -4 : p.doing.what === 'idle' ? 3 : n.company < 25 ? -2 : -1.4) * h, 0, 100)

  const starving = n.food < 4
  p.health = clamp(p.health + (starving ? -1.5 : n.rest < 3 ? -0.4 : 0.35) * h, 0, 100)
  if (p.health <= 0) return die(w, p, starving ? 'hunger' : 'illness')

  if (w.time >= p.doing.until) next(w, p)
}

/** What code decides on its own: the ordinary shape of a day. */
function next(w: World, p: Person) {
  if (p.doing.what === 'work') finishShift(w, p)
  const hour = hourOf(w.time)
  const job = p.job ? JOBS[p.job] : null
  const weekend = (dayOf(w.time) - 1) % 7 >= 5 && !(job?.critical ?? false)
  const working = job && !weekend && hour >= job.from && hour < job.to
  const late = job ? Math.max(23, job.to) : 23
  const bed = hour < 6 || hour >= (isAdult(w, p) ? late : 21)
  const lieIn = Math.floor(random(w) * (job && job.from < 9 ? 45 : 100))

  if (p.health < 40 && hour >= 8 && hour < 17 && p.doing.what !== 'heal') return clinic(w, p)
  if (p.needs.food < 55 && !(bed && p.needs.food > 15) && eat(w, p)) return
  if (bed) return setDoing(w, p, 'sleep', 'Fast asleep', p.home, minutesUntil(w, job && job.from < 9 ? 6 : 7) + lieIn)
  if (working) return setDoing(w, p, 'work', job.doing, job.place, Math.min(240, minutesUntil(w, job.to)))
  if (!isAdult(w, p) && hour >= 8 && hour < 15 && !weekend) return setDoing(w, p, 'school', 'At school', 'school', minutesUntil(w, 15))
  wander(w, p)
}

const minutesUntil = (w: World, hour: number) => {
  const now = w.time % DAY
  const then = hour * HOUR
  return Math.max(10, (then > now ? then : then + DAY) - now)
}

function finishShift(w: World, p: Person) {
  const job = p.job && JOBS[p.job]
  if (!job) return
  const hours = (w.time - p.doing.since) / HOUR
  const wage = Math.round((job.wage * hours) / (job.to - job.from))
  if (wage > 0 && !transfer(w, job.payer, bankOf(p.id), wage, `${job.title} wages`) && p.kind !== 'npc' && random(w) < 0.1)
    remember(w, p, 'My wages didn’t come. There wasn’t enough money to pay me.', 6, [], 'A job is only as good as the purse behind it.')
}

function clinic(w: World, p: Person) {
  setDoing(w, p, 'heal', 'Being looked after at the clinic', 'clinic', 180)
  if (!pay(w, payerFor(w, p), 'city', PRICES.clinic, 'clinic visit')) transfer(w, 'city', 'shop:grocer', 5, 'clinic supplies')
  p.health = clamp(p.health + 22, 0, 100)
  p.needs.food = clamp(p.needs.food + 20, 0, 100)
  remember(w, p, 'I ended up at the clinic, feeling awful.', 6, ['lena'], 'I have to look after myself before I fall over.')
}

/** Children eat with money from whoever looks after them. */
export function payerFor(w: World, p: Person) {
  const g = p.guardian ? w.people[p.guardian] : null
  return g?.alive && !isAdult(w, p) ? g.id : p.id
}

function eat(w: World, p: Person): boolean {
  const payer = payerFor(w, p)
  const money = moneyOf(w, payer)
  const hour = hourOf(w.time)
  if (!isAdult(w, p) && payer === p.id && transfer(w, 'city', 'shop:grocer', PRICES.grocer, 'meals at the children’s home')) {
    setDoing(w, p, 'eat', 'Eating with the others at the children’s home', p.home, 40)
    p.needs.food = clamp(p.needs.food + 48, 0, 100)
    return true
  }
  const shop = hour >= 7 && hour < 15 && random(w) < 0.5 ? 'bakery' : 'grocer'
  if (money >= PRICES[shop] && pay(w, payer, `shop:${shop}`, PRICES[shop], 'food')) {
    const home = random(w) < 0.6
    setDoing(w, p, 'eat', home ? 'Having something to eat' : 'Eating in the square', home ? p.home : 'square', 40)
    p.needs.food = clamp(p.needs.food + 48, 0, 100)
    return true
  }
  return foodAid(w, p) || goHungry(w, p)
}

function foodAid(w: World, p: Person) {
  const today = dayOf(w.time)
  const hour = hourOf(w.time)
  if (p.aidDay === today || hour < 9 || hour >= 18 || !transfer(w, 'city', 'shop:grocer', AID_COST, 'food aid')) return false
  p.aidDay = today
  setDoing(w, p, 'eat', 'Queuing for food aid', 'hall', 60)
  p.needs.food = clamp(p.needs.food + 40, 0, 100)
  if (random(w) < 0.4) remember(w, p, 'I queued at City Hall for food aid again.', 5, [], 'Being poor in this city is a full-time job.')
  return true
}

function goHungry(w: World, p: Person) {
  if (p.needs.food < 25 && !p.waiting.some((t) => t.type === 'hungry_and_broke') && random(w) < 0.15) give(p, { type: 'hungry_and_broke' }, w)
  return false
}

const LEISURE: { place: PlaceId; text: string; pull: (p: Person) => number }[] = [
  { place: 'pier', text: 'Watching the boats from the pier', pull: (p) => 1 + (100 - p.needs.calm) / 40 },
  { place: 'square', text: 'Wandering round the market', pull: (p) => 1 + p.traits.social },
  { place: 'bar', text: 'Having a quiet drink at the Anchor', pull: (p) => p.traits.social * 2.2 },
  { place: 'chapel', text: 'Sitting in the chapel', pull: (p) => p.traits.faith * 2 },
]
function wander(w: World, p: Person) {
  const adult = isAdult(w, p)
  const home = { place: p.home, text: p.needs.rest < 40 ? 'Putting their feet up at home' : 'Pottering about at home', pull: () => 1.6 + (100 - p.needs.rest) / 30 }
  const list = [...LEISURE.filter((l) => adult || (l.place !== 'bar' && l.place !== 'chapel')), home]
  const total = list.reduce((a, l) => a + l.pull(p), 0)
  let roll = random(w) * total
  const to = list.find((l) => (roll -= l.pull(p)) <= 0) ?? home
  setDoing(w, p, to === home && p.needs.rest < 40 ? 'rest' : to.place === 'chapel' ? 'pray' : 'idle', to.text, to.place, 50 + Math.floor(random(w) * 60))
  if (to.place === 'bar' && moneyOf(w, p.id) > 80) pay(w, p.id, 'shop:bar', PRICES.bar, 'a drink and a bite')
}

function hourly(w: World) {
  // Shops restock, pay their own upkeep, and share what's left with whoever runs them.
  if (hourOf(w.time) !== 21) return
  for (const [shop, job] of [['shop:bakery', 'baker'], ['shop:grocer', 'grocer'], ['shop:bar', 'barkeep']] as const) {
    const spare = balance(w, shop) - 900
    if (spare <= 20) continue
    const owner = living(w).find((p) => p.job === job)
    transfer(w, shop, 'city', Math.ceil(spare * 0.6), 'business tax')
    if (owner) transfer(w, shop, bankOf(owner.id), Math.floor(spare * 0.3), 'shop profit')
  }
}

function daily(w: World) {
  const day = dayOf(w.time)
  levy(w)
  for (const p of living(w)) {
    birthday(w, p)
    withdraw(w, p)
    if (p.alive) oldAge(w, p)
  }
  if (day % RENT_DAYS === 1 && day > 1) for (const p of living(w)) rent(w, p)
  if (day % 10 === 0) debts(w)
  for (const p of living(w))
    if (!isAdult(w, p) && !p.guardian && !living(w).some((o) => o.waiting.some((t) => t.type === 'orphan' && t.child === p.id))) findGuardian(w, p, [])
  vacancies(w)
  if (day % 48 === 24) election(w)
}

/** People like to have a little cash on them. */
function withdraw(w: World, p: Person) {
  const want = 40 - balance(w, cashOf(p.id))
  if (isAdult(w, p) && want > 0) transfer(w, bankOf(p.id), cashOf(p.id), Math.min(want, balance(w, bankOf(p.id))), 'cash from the bank')
}

function levy(w: World) {
  const short = TREASURY_TARGET - balance(w, 'city')
  const before = w.levy
  w.levy = clamp(w.levy + clamp(short / 400000, -0.004, 0.004), 0.002, 0.08)
  for (const p of living(w)) {
    const due = Math.floor((balance(w, bankOf(p.id)) - 400) * w.levy)
    if (due > 0) transfer(w, bankOf(p.id), 'city', due, 'city tax')
  }
  if (before < 0.04 && w.levy >= 0.04) tell(w, 'news', [], 'Taxes are going up', 'The council says the city’s purse is running low. Nobody at the market is pleased.', 3)
}

function rent(w: World, p: Person) {
  if (!isAdult(w, p)) return
  // One adult pays for each household.
  const household = living(w).filter((o) => o.home === p.home && o.guardian === p.id)
  const landlord = p.home === 'harbour_row' ? w.people.edda : undefined
  if (landlord === p) return
  const to = landlord?.alive ? bankOf(landlord.id) : 'city'
  const due = RENT + p.overdueRent
  if (pay(w, p.id, to, due, 'rent')) {
    if (p.overdueRent) {
      remember(w, p, 'I caught up on the rent at last.', 5, landlord ? [landlord.id] : [], 'I can dig myself out if I keep going.')
      if (landlord) warm(landlord, p.id, 4)
    }
    p.overdueRent = 0
    return
  }
  p.overdueRent = Math.min(due, RENT * 6)
  p.needs.calm = clamp(p.needs.calm - 25, 0, 100)
  remember(w, p, `I couldn’t pay the rent. I owe ${p.overdueRent} now.`, 7, landlord ? [landlord.id] : [], 'Rent day decides everything else.')
  tell(w, 'money', [p.id, ...(landlord?.alive ? [landlord.id] : [])], `${p.name} is behind on the rent`, `${p.name} owes ${p.overdueRent} handsels${landlord?.alive ? ` to ${landlord.name}` : ' to the city'}${household.length ? `, and there’s ${household[0]!.name} to think about` : ''}.`, 3)
  if (landlord?.alive) {
    remember(w, landlord, `${p.name} didn’t pay the rent. That’s ${p.overdueRent} owed.`, 5, [p.id], `${p.name} can’t be relied on when rent’s due.`)
    warm(landlord, p.id, -5)
  }
}

function debts(w: World) {
  for (const d of w.debts) {
    const lender = w.people[d.to]
    const borrower = w.people[d.from]
    if (!lender?.alive || !borrower?.alive || w.time - d.at < 14 * DAY) continue
    warm(lender, borrower.id, -4)
    remember(w, lender, `${borrower.name} still hasn’t paid back the ${d.amount} I lent.`, 6, [borrower.id], `${borrower.name} means well, but money goes in and never comes out.`)
    remember(w, borrower, `I still owe ${lender.name} ${d.amount}, and we both know it.`, 5, [lender.id], 'Every day I don’t pay makes the next hello harder.')
  }
}

function birthday(w: World, p: Person) {
  const before = Math.floor((w.time - DAY - p.born) / YEAR)
  const age = ageOf(w, p)
  if (age === before) return
  remember(w, p, `I turned ${age}.`, 4)
  if (age === 18) {
    p.guardian = null
    remember(w, p, 'I’m eighteen. Everything from here is up to me.', 9, [], 'Nobody is going to do this for me any more.')
    tell(w, 'change', [p.id], `${p.name} is eighteen`, `${p.name} is an adult now, with their own money to earn and their own mistakes to make.`, 4)
  }
}

function oldAge(w: World, p: Person) {
  const age = ageOf(w, p)
  if (age >= 68) p.health = Math.min(p.health, 100 - (age - 67) * 2)
  if (age > 70 && random(w) < 0.0018 * 1.13 ** (age - 70)) die(w, p, 'old age')
}

export function die(w: World, p: Person, why: 'hunger' | 'illness' | 'old age') {
  if (!p.alive) return
  p.alive = false
  p.doing = { what: 'rest', text: 'At rest', since: w.time, until: Number.MAX_SAFE_INTEGER }
  p.waiting = []
  p.bubble = null
  const cause = { hunger: 'after going without food for too long', illness: 'after a long illness', 'old age': 'peacefully, in their sleep' }[why]
  tell(w, 'news', [p.id], `${p.name} ${p.surname} has died`, `${p.name} was ${ageOf(w, p)}, and died ${cause}. Saltmere feels smaller today.`, 5)

  const close = living(w).filter((o) => (o.relationships[p.id]?.closeness ?? 0) > 15).sort((a, b) => b.relationships[p.id]!.closeness - a.relationships[p.id]!.closeness)
  for (const o of close) {
    remember(w, o, `${p.name} died.`, 10, [p.id], pick(w, [`Time runs out. ${p.name} taught me that.`, `I’d give a lot for one more ordinary day with ${p.name}.`, 'Say it now, while they can hear you.', 'Everyone leaves. You love them anyway.', `I want to be remembered the way ${p.name} is.`]))
    o.needs.calm = clamp(o.needs.calm - 40, 0, 100)
    o.nextMoment = w.time + 30
  }
  const child = living(w).find((o) => o.guardian === p.id)
  const heir = child ?? close.find((o) => ['son', 'daughter', 'niece', 'nephew', 'partner'].includes(p.relationships[o.id]?.label ?? '')) ?? null
  const to = heir ? bankOf(heir.id) : 'city'
  for (const from of [bankOf(p.id), cashOf(p.id)]) transfer(w, from, to, balance(w, from), heir ? `left by ${p.name}` : 'no family, left to the city')
  if (heir) remember(w, heir, `${p.name} left me everything they had.`, 8, [p.id])
  w.debts = w.debts.filter((d) => d.from !== p.id && d.to !== p.id)
  if (p.job) {
    w.vacancies.push({ job: p.job, since: w.time })
    p.job = null
  }
  if (w.mayor === p.id) w.mayor = null
  for (const orphan of living(w).filter((o) => o.guardian === p.id)) {
    orphan.guardian = null
    findGuardian(w, orphan, [])
  }
}

export const CHILDRENS_HOME = 'city'
/** Asks the adult who's closest to the child. If nobody will, the city's children's home takes them. */
export function findGuardian(w: World, child: Person, refused: string[]) {
  const ask = living(w)
    .filter((o) => isAdult(w, o) && !refused.includes(o.id) && (o.relationships[child.id]?.closeness ?? 0) > 20)
    .sort((a, b) => b.relationships[child.id]!.closeness - a.relationships[child.id]!.closeness)[0]
  if (ask) return give(ask, { type: 'orphan', child: child.id }, w)
  child.home = 'hill_flats'
  child.guardian = CHILDRENS_HOME
  remember(w, child, 'Nobody could take me in, so I live at the children’s home now.', 10, [], 'I can only count on myself.')
  tell(w, 'trouble', [child.id], `${child.name} goes to the children’s home`, `Nobody could take ${child.name} in. The city will feed them and give them a bed.`, 5)
}

function vacancies(w: World) {
  // The docks and the parcel office take on anyone willing, as long as the city can pay them.
  for (const p of living(w))
    if (!p.job && isAdult(w, p) && ageOf(w, p) < 66 && !w.vacancies.length && balance(w, 'city') > 6000 && random(w) < 0.25) hire(w, p, p.traits.bold > 0.5 ? 'docker' : 'courier')
  for (const v of [...w.vacancies]) {
    const seeker = living(w).find((p) => isAdult(w, p) && !p.job && ageOf(w, p) < 67)
    if (seeker) {
      hire(w, seeker, v.job)
    } else if (w.time - v.since > 2 * DAY && JOBS[v.job].critical) {
      arrive(w, v.job)
    } else continue
    w.vacancies = w.vacancies.filter((x) => x !== v)
  }
}

export function hire(w: World, p: Person, job: JobId) {
  p.job = job
  remember(w, p, `I got a job as a ${JOBS[job].title}.`, 7, [], 'Someone took a chance on me.')
  tell(w, 'work', [p.id], `${p.name} has a new job`, `${p.name} starts as a ${JOBS[job].title} tomorrow.`, 3)
}

const NEW_NAMES = [['Ansel', 'he'], ['Bea', 'she'], ['Corin', 'they'], ['Dara', 'she'], ['Emil', 'he'], ['Fern', 'she'], ['Gil', 'he'], ['Hana', 'she'], ['Ines', 'she'], ['Jory', 'he'], ['Lark', 'they'], ['Marlo', 'he'], ['Noor', 'she'], ['Orla', 'she'], ['Perrin', 'he'], ['Rue', 'they'], ['Silas', 'he'], ['Tova', 'she'], ['Uma', 'she'], ['Wick', 'he']] as const
const SURNAMES = ['Alder', 'Bright', 'Cole', 'Dunmore', 'Everly', 'Frost', 'Gale', 'Harrow', 'Ives', 'Keel']
function arrive(w: World, job: JobId) {
  const free = NEW_NAMES.filter(([n]) => !w.people[n.toLowerCase()])
  const [name, pronoun] = free.length ? pick(w, free) : ([`Newcomer ${w.nextId}`, 'they'] as const)
  const r = () => Math.round((0.2 + random(w) * 0.7) * 100) / 100
  const p = makePerson(w, {
    id: name.toLowerCase().replace(/\s/g, '-'), name, surname: pick(w, SURNAMES), pronoun, age: 22 + Math.floor(random(w) * 25),
    tribe: pick(w, ['Tidekin', 'Railborn', 'Hillward', 'Lanternfolk'] as const), home: pick(w, ['mill_street', 'hill_flats'] as const),
    job, bank: 0, cash: 0, traits: [r(), r(), r(), r(), r(), r()],
  }, 'npc')
  w.people[p.id] = p
  w.accounts[bankOf(p.id)] = 0
  w.accounts[cashOf(p.id)] = 0
  transfer(w, 'city', bankOf(p.id), 100, 'help settling in')
  tell(w, 'news', [p.id], `${p.name} gets off the train`, `Saltmere needed a ${JOBS[job].title}, and ${p.name} ${p.surname} said yes.`, 2)
}

export function election(w: World) {
  const adults = living(w).filter((p) => isAdult(w, p))
  const running = adults.filter((p) => ageOf(w, p) >= 21 && p.traits.ambition >= 0.65 && hasMind(p)).slice(0, 4)
  if (running.length < 2) return
  const votes = new Map(running.map((p) => [p.id, 0]))
  for (const v of adults) {
    const best = running
      .map((c) => ({ c, s: v === c ? 200 : (v.relationships[c.id]?.closeness ?? 0) + c.traits.social * 25 + random(w) * 30 }))
      .sort((a, b) => b.s - a.s)[0]!.c
    votes.set(best.id, votes.get(best.id)! + 1)
  }
  const [first, second] = [...votes].sort((a, b) => b[1] - a[1])
  const won = w.people[first![0]]!
  const lost = w.people[second![0]]!
  w.mayor = won.id
  remember(w, won, `I won the election against ${lost.name}.`, 10, [lost.id], 'They believed in me. Now I have to earn it.')
  remember(w, lost, `I lost the election to ${won.name}.`, 9, [won.id], 'Being right isn’t the same as being chosen.')
  warm(lost, won.id, -8)
  for (const v of adults) if (v !== won && v !== lost) remember(w, v, `${won.name} is the new mayor of Saltmere.`, 5, [won.id])
  const drew = first![1] === second![1]
  tell(w, 'news', [won.id, lost.id], `${won.name} is mayor`, drew ? `${won.name} and ${lost.name} got ${first![1]} votes each, so they drew straws for it.` : `${won.name} beat ${lost.name} by ${first![1]} votes to ${second![1]}.`, 5)
}
