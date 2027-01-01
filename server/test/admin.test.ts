import {
  ADMIN_ROWS,
  BUNDLES,
  MARKET_COLOURS,
  PERMISSION_NAMES,
  SHOP_COLOURS,
  billingOf,
  endOf,
  type AdminAnswer,
  type AdminAsk,
  type PlanDraft,
  type RoleDraft,
} from '@singularity/shared'
import { createHmac } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Accounts } from '../src/accounts.ts'
import { openAccountStore } from '../src/accountstore.ts'
import { Cashier } from '../src/cashier.ts'
import { readConfig } from '../src/config.ts'
import { Memberships } from '../src/memberships.ts'
import { Office } from '../src/office.ts'
import { Paystack } from '../src/paystack.ts'
import { Plans } from '../src/plans.ts'
import { Roles } from '../src/roles.ts'
import { CLOUD, ME, makeGame } from './fake.ts'

/** Set TEST_DATABASE_URL to an empty database to check Postgres instead of files. */
const DATABASE_URL = process.env.TEST_DATABASE_URL ?? ''
const DAY = 86_400_000
const KEY = 'sk_test_1'

async function open(names = ['Kofi', 'Mina'], env = {}) {
  const cfg = readConfig({
    DATA_DIR: await mkdtemp(join(tmpdir(), 'singularity-')),
    DATABASE_URL,
    ...CLOUD,
    AI_FULL_MODEL: 'better',
    PAYSTACK_SECRET_KEY: KEY,
    ...env,
  })
  const accounts = openAccountStore(cfg)
  const add = (id: string, name: string) =>
    accounts.add({ id, name, key: name.toLowerCase(), email: `${name}@x.test`.toLowerCase(), password: null, recovery: null })

  await accounts.open()
  await add(ME, 'Legacy')
  for (const name of names) await add(name, name)
  await accounts.roles.setRole(ME, 'admin')

  const plans = new Plans(accounts.plans)
  const memberships = new Memberships(plans, accounts.plans)
  const game = makeGame({ ...CLOUD, AI_FULL_MODEL: 'better' }, {}, undefined, memberships)
  const cashier = new Cashier(plans, memberships, accounts.plans, new Paystack(cfg.paystack!), game.parcels)
  const stores = { roles: accounts.roles, plans: accounts.plans, profiles: accounts.profiles }
  const office = new Office({ game, roles: new Roles(accounts.roles), plans, memberships, cashier, stores })

  await plans.open()

  const ask = async <P extends AdminAnswer['page']>(who: string, page: P, m: AdminAsk) => {
    const done = await office.answer(who, m)

    expect(done.answer.page).toBe(page)

    return { ...done, answer: done.answer as Extract<AdminAnswer, { page: P }> }
  }

  return { cfg, accounts, plans, memberships, game, cashier, office, ask }
}

type World = Awaited<ReturnType<typeof open>>

const role = (name: string, permissions: RoleDraft['permissions'] = []): RoleDraft => ({ name, about: '', permissions })

const plan = (some: Partial<PlanDraft> = {}): PlanDraft => ({
  name: 'Street',
  about: '',
  price: 1000,
  currency: 'USD',
  interval: 'month',
  every: 1,
  bulk: [{ cycles: 12, discount: 20, name: '' }],
  perks: { characters: 5, fullMind: true },
  isDefault: false,
  active: true,
  hidden: false,
  highlighted: false,
  sort: 3,
  ...some,
})

afterEach(async () => {
  vi.restoreAllMocks()
  if (!DATABASE_URL) return

  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: DATABASE_URL })

  await db.connect()
  await db.query('truncate handlers, plans, handler_roles cascade')
  await db.end()
})

describe('roles', () => {
  it('starts with the default roles, and only lets admins in', async () => {
    const { office, ask } = await open()
    const { answer } = await ask(ME, 'roles', { do: 'roles' })

    expect(answer.roles.map((r) => [r.slug, r.handlers])).toEqual([
      ['admin', 1],
      ['handler', 2],
      ['manager', 0],
      ['support', 0],
    ])
    expect(await office.allowed(ME)).toEqual(PERMISSION_NAMES)
    expect(await office.allowed('Kofi')).toEqual([])
    await expect(office.answer('Kofi', { do: 'overview' })).rejects.toThrow(/role doesn’t let you/)
    await expect(office.answer(ME, { do: 'toString' } as never)).rejects.toThrow(/role doesn’t let you/)
  })
  it('lets admins make, change and delete roles, but not the built-in ones', async () => {
    const { office, ask } = await open()
    const { answer } = await ask(ME, 'roles', { do: 'saveRole', slug: null, draft: role('Night shift!', ['payments.view']) })

    expect(answer.saved).toBe('night-shift')
    await expect(office.answer(ME, { do: 'saveRole', slug: null, draft: role('night SHIFT') })).rejects.toThrow(/already a role/)
    await office.answer(ME, { do: 'setRole', id: 'Kofi', role: 'night-shift' })
    expect(await office.allowed('Kofi')).toEqual(['payments.view'])
    await office.answer(ME, { do: 'saveRole', slug: 'night-shift', draft: role('Night shift', ['overview.view']) })
    expect(await office.allowed('Kofi')).toEqual(['overview.view'])
    await expect(office.answer(ME, { do: 'removeRole', slug: 'night-shift' })).rejects.toThrow(/still has/)
    await office.answer(ME, { do: 'setRole', id: 'Kofi', role: 'handler' })
    expect((await office.answer(ME, { do: 'removeRole', slug: 'night-shift' })).message).toMatch(/deleted/)
    await expect(office.answer(ME, { do: 'saveRole', slug: 'handler', draft: role('H', ['roles.manage']) })).rejects.toThrow(
      /built in/,
    )
    await expect(office.answer(ME, { do: 'removeRole', slug: 'admin' })).rejects.toThrow(/built in/)
  })
  it('never lets anyone hand out more than they have', async () => {
    const { office, accounts, ask } = await open()

    await office.answer(ME, { do: 'saveRole', slug: null, draft: role('Boss', ['roles.manage', 'handlers.manage']) })
    await accounts.roles.setRole('Kofi', 'boss')

    const no = (m: AdminAsk, why: RegExp) => expect(office.answer('Kofi', m)).rejects.toThrow(why)

    await no({ do: 'saveRole', slug: null, draft: role('Sneaky', ['payments.view']) }, /what you can do yourself/)
    await no({ do: 'saveRole', slug: 'manager', draft: role('Manager') }, /more than you can do/)
    await no({ do: 'setRole', id: 'Mina', role: 'admin' }, /more than yours/)
    await no({ do: 'setRole', id: 'Kofi', role: 'handler' }, /your own account/)
    await no({ do: 'setRole', id: ME, role: 'handler' }, /more than yours/)
    await no({ do: 'suspend', id: ME, on: true }, /more than yours/)
    await no({ do: 'clearProfile', id: ME }, /more than yours/)
    expect((await ask('Kofi', 'handler', { do: 'handler', id: 'Mina' })).answer.file).toMatchObject({
      roles: [{ slug: 'handler' }, { slug: 'boss' }],
      mayManage: true,
      plans: [],
    })
  })
})

describe('looking after handlers', () => {
  it('finds them by name or email, a page at a time', async () => {
    const many = Array.from({ length: ADMIN_ROWS + 2 }, (_, i) => `Sam_${String(i).padStart(2, '0')}`)
    const { ask } = await open([...many, 'Ama'])
    const find = async (some: object) =>
      (await ask(ME, 'handlers', { do: 'handlers', search: '', role: '', suspended: false, after: '', ...some })).answer
        .listing
    const first = await find({ search: 'AM_' })
    const second = await find({ search: 'AM_', after: first.next })

    expect([...first.handlers, ...second.handlers].map((h) => h.name)).toEqual(many)
    expect(second.next).toBeNull()
    expect((await find({ search: 'ama@x' })).handlers).toMatchObject([{ name: 'Ama', role: 'handler', suspended: false }])
    expect((await find({ role: 'admin' })).handlers.map((h) => h.name)).toEqual(['Legacy'])
    expect((await find({ search: '%' })).handlers).toEqual([])
  })
  it('can clear someone’s bio and picture', async () => {
    const { accounts, ask } = await open()

    await accounts.profiles.setBio('Kofi', 'Something nasty')
    expect((await ask(ME, 'handler', { do: 'handler', id: 'Kofi' })).answer.file.bio).toBe('Something nasty')
    expect((await ask(ME, 'handler', { do: 'clearProfile', id: 'Kofi' })).answer.file.bio).toBe('')
    expect(await accounts.profiles.get('Kofi')).toEqual({ bio: '', picture: null })
  })
  it('keeps suspended handlers out until they’re let back in', async () => {
    const { office, accounts } = await open()
    const door = new Accounts(accounts)
    const answer = async (name: string) =>
      (await door.enter({ t: 'signup', name, email: '', password: 'long enough pass', code: '', adult: true }, name)).answer
    const pass = await answer('Nia')

    if (pass.t !== 'pass') throw new Error('no pass')

    const nia = (await door.resume(pass.pass.token))!
    const signIn = () => door.enter({ t: 'signin', name: 'Nia', password: 'long enough pass' }, 'here')

    expect(await office.answer(ME, { do: 'suspend', id: nia.id, on: true })).toMatchObject({ dismiss: nia.id })
    expect(await door.resume(pass.pass.token)).toBeNull()
    await expect(signIn()).rejects.toThrow(/suspended/)
    await office.answer(ME, { do: 'suspend', id: nia.id, on: false })
    expect((await signIn()).answer.t).toBe('pass')
  })
})

describe('plans', () => {
  it('works out longer periods and discounts', () => {
    const [monthly, yearly] = billingOf(plan())

    expect(monthly).toEqual({ cycles: 1, discount: 0, label: 'Monthly', price: 1000, saved: 0 })
    expect(yearly).toEqual({ cycles: 12, discount: 20, label: 'Yearly', price: 9600, saved: 2400 })
    expect(new Date(endOf(plan(), Date.UTC(2027, 0, 31))).toISOString()).toMatch(/^2027-02-28/)
    expect(new Date(endOf(plan(), Date.UTC(2027, 0, 31), 12)).toISOString()).toMatch(/^2028-01-31/)
  })
  it('starts with the default plans, and keeps exactly one default and one highlighted', async () => {
    const { office, plans, ask } = await open()

    expect(plans.all.map((p) => p.id)).toEqual(['free', 'household', 'family'])

    const { answer } = await ask(ME, 'plans', { do: 'savePlan', id: null, draft: plan({ highlighted: true }) })

    expect(answer.saved).toBe('street')
    expect(answer.plans.filter((p) => p.highlighted).map((p) => p.id)).toEqual(['street'])
    await office.answer(ME, {
      do: 'savePlan',
      id: null,
      draft: plan({ name: 'Starter', price: 0, bulk: [], isDefault: true }),
    })
    expect(plans.all.filter((p) => p.isDefault).map((p) => p.id)).toEqual(['starter'])
    await plans.open()
    expect(plans.all).toHaveLength(5)
  })
  it('refuses plans that can’t be sold', async () => {
    const { office } = await open()
    const no = (some: object, why: RegExp, id: string | null = null) =>
      expect(office.answer(ME, { do: 'savePlan', id, draft: plan(some) })).rejects.toThrow(why)

    await no({ name: ' ' }, /name/)
    await no({ price: 10.5 }, /price/)
    await no({ price: 50 }, /least/)
    await no({ price: 0 }, /Set a price/)
    await no({ currency: 'EUR' }, /currency/)
    await no({ bulk: [{ cycles: 24, discount: 0, name: '' }] }, /up to a year/)
    await no({ bulk: [3, 3].map((cycles) => ({ cycles, discount: 5, name: '' })) }, /same length/)
    await no({ bulk: [{ cycles: 3, discount: 95, name: '' }] }, /discount/)
    await no({ name: 'Free', price: 0 }, /default one instead/, 'free')
    await expect(office.answer(ME, { do: 'removePlan', id: 'free' })).rejects.toThrow(/can’t be deleted/)
  })
  it('deletes a plan nobody has had, and only stops offering the others', async () => {
    const { office, plans } = await open()

    await office.answer(ME, { do: 'give', id: 'Kofi', plan: 'family', cycles: 1 })
    expect((await office.answer(ME, { do: 'removePlan', id: 'household' })).message).toMatch(/is deleted/)
    expect((await office.answer(ME, { do: 'removePlan', id: 'family' })).message).toMatch(/no longer on offer/)
    expect(plans.offered.map((p) => p.id)).toEqual(['free'])
    expect(plans.find('family')).toMatchObject({ active: false })
  })
  it('decides how many characters a handler can have, and which mind they think with', async () => {
    const { office, memberships, game } = await open()
    const { ada, tomas } = game.w.people
    const minds = () => [ada!, tomas!].map((p) => game.mindOf(p))

    game.greet('Kofi')
    game.claim('Kofi', 'ada')
    expect(() => game.claim('Kofi', 'tomas')).toThrow(/lets you watch over 1 character at once/)
    expect(minds()).toEqual(['basic', 'basic'])
    await office.answer(ME, { do: 'give', id: 'Kofi', plan: 'household', cycles: 2 })
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'given', ending: true })
    game.claim('Kofi', 'tomas')
    expect(minds()).toEqual(['full', 'full'])
    await office.answer(ME, { do: 'savePlan', id: 'household', draft: plan({ perks: { characters: 1, fullMind: true } }) })
    expect(minds().sort()).toEqual(['basic', 'full'])

    const over = Date.now() + 70 * DAY

    vi.spyOn(Date, 'now').mockReturnValue(over)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'free' }, from: 'default' })
    expect(minds()).toEqual(['basic', 'basic'])
  })
})

interface FakeCharge {
  reference: string
  email: string
  amount: number
  currency: string
  status: string
  at: number
  reusable: boolean
}

/** Stands in for Paystack's API, and signs messages the way Paystack does. */
function fakePaystack({ cashier }: World) {
  const asked: { method: string; path: string; body: any }[] = []
  const charges = new Map<string, FakeCharge>()
  /** What the bank says to the next charges, or 'gone' when the answer gets lost after it went through. */
  const bank = { says: 'success' as 'success' | 'failed' | 'pending' | 'paused' | 'gone' }
  const shown = (c: FakeCharge, paused = false) => ({
    ...c,
    paused,
    paid_at: new Date(c.at).toISOString(),
    customer: { email: c.email, customer_code: 'CUS_1' },
    authorization: { authorization_code: `AUTH_${c.email}`, reusable: c.reusable },
  })
  const answer = (data: unknown, status = 200) =>
    new Response(JSON.stringify({ status: status === 200, message: 'Paystack’s words', data }), { status })

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname
    const body = init?.body ? JSON.parse(String(init.body)) : null

    asked.push({ method: init!.method!, path, body })

    if (path.startsWith('/transaction/verify/')) {
      const found = charges.get(path.split('/').at(-1)!)

      return found ? answer(shown(found)) : answer(null, 400)
    }

    if (path === '/refund') {
      charges.get(body.transaction)!.status = 'reversed'

      return answer({ id: 1 })
    }

    if (charges.has(body.reference)) return answer(null, 400)

    const { reference, email, amount, currency } = body
    const charge = { reference, email, amount, currency, status: 'abandoned', at: Date.now(), reusable: true }

    charges.set(reference, charge)
    if (path === '/transaction/initialize') return answer({ access_code: `code ${reference}` })

    charge.status = bank.says === 'gone' ? 'success' : bank.says === 'paused' ? 'ongoing' : bank.says
    if (bank.says === 'gone') throw new Error('The line went dead.')

    return answer(shown(charge, bank.says === 'paused'))
  })

  const tell = (event: string, data: object, key = KEY, relayKey = '') => {
    const body = JSON.stringify({ event, data })
    const paystack = createHmac('sha512', key).update(body).digest('hex')
    const relay = relayKey && createHmac('sha256', relayKey).update(body).digest('hex')

    return cashier.hear({ paystack, relay }, body)
  }

  /** Finishes a checkout. */
  const pay = async (reference: string, some: Partial<FakeCharge> = {}) => {
    Object.assign(charges.get(reference)!, { status: 'success', at: Date.now(), ...some })

    return tell('charge.success', { reference })
  }

  /** Buys Household for Kofi, all the way through. */
  const buy = async () => {
    const { reference } = await cashier.buy('Kofi', 'household', 1, 'kofi@x.test')

    await pay(reference)

    return reference
  }

  const charged = () => asked.filter((a) => a.path === '/transaction/charge_authorization').map((a) => a.body)

  return { asked, charges, bank, tell, pay, buy, charged }
}

/** Moves the clock. */
const at = (time: number) => vi.spyOn(Date, 'now').mockReturnValue(time)

describe('paying', () => {
  it('starts a checkout at our price, with the discount for paying a year at once', async () => {
    const world = await open()
    const { asked } = fakePaystack(world)
    const { code, reference } = await world.cashier.buy('Kofi', 'household', 12, 'kofi@x.test')

    expect(code).toBe(`code ${reference}`)
    expect(asked[0]).toMatchObject({
      path: '/transaction/initialize',
      body: { reference, email: 'kofi@x.test', amount: 7680, currency: 'USD', channels: ['card'], metadata: { app: 'kin-singularity' } },
    })
    await expect(world.cashier.buy('Kofi', 'household', 5, 'kofi@x.test')).rejects.toThrow(/on offer/)
    await expect(world.cashier.buy('Kofi', 'free', 1, 'kofi@x.test')).rejects.toThrow(/on offer/)
    expect(world.memberships.of('Kofi').from).toBe('default')
  })
  it('puts someone on a plan once Paystack says so, and records what they paid', async () => {
    const world = await open()
    const { buy, tell, charges } = fakePaystack(world)
    const id = await buy()

    await tell('charge.success', { reference: id })
    expect(world.memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'paid', ending: false })
    await expect(world.cashier.buy('Kofi', 'family', 1, 'kofi@x.test')).rejects.toThrow(/already paying/)
    await expect(world.office.answer(ME, { do: 'give', id: 'Kofi', plan: 'family', cycles: 1 })).rejects.toThrow(/paying/)

    const { payments } = (await world.ask(ME, 'payments', { do: 'payments', after: '' })).answer
    const { overview } = (await world.ask(ME, 'overview', { do: 'overview' })).answer

    expect(payments.map((p) => [p.handler, p.what, p.amount, p.state])).toEqual([['Kofi', 'Household', 800, 'paid']])
    expect(overview).toMatchObject({
      handlers: { total: 3 },
      income: [{ amount: 800, currency: 'USD' }],
      plans: [{ name: 'Household', paid: 1, given: 0 }, { name: 'Family' }],
      checkout: 'sandbox',
    })

    charges.get(id)!.status = 'reversed'
    await tell('refund.processed', { transaction_reference: id })
    await tell('charge.success', { reference: id })
    expect(await world.accounts.plans.income(0)).toEqual([])
    expect(world.memberships.of('Kofi').from).toBe('default')
  })
  it('only believes Paystack, and only about what we sold', async () => {
    const world = await open()
    const { tell, pay } = fakePaystack(world)
    const { cashier, memberships } = world

    vi.spyOn(console, 'error').mockImplementation(() => {})

    const { reference } = await cashier.buy('Kofi', 'family', 1, 'kofi@x.test')

    await expect(tell('charge.success', { reference }, 'wrong')).rejects.toThrow(/didn’t come from Paystack/)
    await expect(cashier.hear({ paystack: '00', relay: '' }, '{}')).rejects.toThrow(/didn’t come/)
    await tell('charge.success', { reference })
    expect(memberships.of('Kofi').from).toBe('default')
    await pay(reference, { amount: 200 })
    expect(memberships.of('Kofi').from).toBe('default')
    expect(await tell('charge.success', { reference: 'someone else’s' })).toBeNull()
    expect(await cashier.look(reference, 'Mina')).toBeNull()
  })
  it('only listens to the payment relay once it has its secret', async () => {
    const world = await open(['Kofi'], { PAYMENT_RELAY_SECRET: 'relay' })
    const { tell, charges } = fakePaystack(world)
    const { reference } = await world.cashier.buy('Kofi', 'household', 1, 'kofi@x.test')

    charges.get(reference)!.status = 'success'
    await expect(tell('charge.success', { reference })).rejects.toThrow(/didn’t come/)
    await expect(tell('charge.success', { reference }, KEY, 'wrong')).rejects.toThrow(/didn’t come/)
    await expect(tell('charge.success', { reference }, 'wrong', 'relay')).rejects.toThrow(/didn’t come/)
    expect(await tell('charge.success', { reference }, KEY, 'relay')).toBe('Kofi')
    expect(world.memberships.of('Kofi').from).toBe('paid')
  })
  it('doesn’t renew a plan that was refunded, even if nobody told us', async () => {
    const world = await open()
    const { buy, charges, charged } = fakePaystack(world)

    charges.get(await buy())!.status = 'reversed'
    at(world.memberships.of('Kofi').until! + 1)
    expect(await world.cashier.collect()).toEqual(['Kofi'])
    expect(charged()).toEqual([])
    expect(world.memberships.of('Kofi').from).toBe('default')
    expect(await world.accounts.plans.income(0)).toEqual([])
  })
  it('renews on the same card once, even when the answer gets lost', async () => {
    const world = await open()
    const { buy, bank, charged } = fakePaystack(world)
    const { cashier, memberships } = world

    vi.spyOn(console, 'error').mockImplementation(() => {})
    await buy()
    expect(await cashier.collect()).toEqual([])

    const due = memberships.of('Kofi').until!

    bank.says = 'gone'
    at(due + 1)
    expect(await cashier.collect()).toEqual([])
    expect(memberships.of('Kofi').from).toBe('paid')
    at(due + 11 * 60_000)
    expect(await cashier.collect()).toEqual(['Kofi'])
    expect(charged()).toHaveLength(1)
    expect(charged()[0]).toMatchObject({ authorization_code: 'AUTH_kofi@x.test', email: 'kofi@x.test', amount: 800 })
    expect(memberships.of('Kofi').until).toBeGreaterThan(due + 27 * DAY)
    expect(await world.accounts.plans.income(0)).toEqual([{ amount: 1600, currency: 'USD' }])
  })
  it('gives someone three days when a payment fails, and tries again each day', async () => {
    const world = await open()
    const { buy, bank, charged } = fakePaystack(world)
    const { cashier, memberships } = world

    await buy()

    const due = memberships.of('Kofi').until!

    bank.says = 'paused'
    for (const days of [0, 1, 2]) {
      at(due + days * DAY + 1)
      await cashier.collect()
      expect(memberships.of('Kofi')).toMatchObject({ from: 'paid', late: true, until: due + 3 * DAY + 1 })
    }

    expect(new Set(charged().map((c) => c.reference)).size).toBe(3)
    await expect(cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/another card/)
    at(due + 3 * DAY + 2)
    await cashier.collect()
    expect(charged()).toHaveLength(3)
    expect(memberships.of('Kofi').from).toBe('default')
    expect(await cashier.buy('Kofi', 'family', 1, 'kofi@x.test')).toBeTruthy()
  })
  it('carries on with another card', async () => {
    const world = await open()
    const { buy, bank, pay, charged } = fakePaystack(world)
    const { cashier, memberships } = world

    await buy()

    const due = memberships.of('Kofi').until!

    bank.says = 'failed'
    at(due + 1)
    await cashier.collect()
    await pay((await cashier.changeCard('Kofi')).reference, { email: 'new@x.test' })
    expect(memberships.of('Kofi')).toMatchObject({ from: 'paid', late: false })

    const next = memberships.of('Kofi').until!

    expect(next).toBeLessThan(due + 32 * DAY)
    bank.says = 'success'
    at(next + 1)
    await cashier.collect()
    expect(charged().at(-1)).toMatchObject({ authorization_code: 'AUTH_new@x.test', email: 'new@x.test' })
  })
  it('says what switching costs first, then switches, cancels and carries on', async () => {
    const world = await open()
    const { buy, bank, charged } = fakePaystack(world)
    const { cashier, memberships } = world
    const now = Date.now()

    at(now)
    await expect(cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/aren’t paying/)
    await buy()

    const until = memberships.of('Kofi').until!

    at((now + until) / 2)
    await expect(cashier.quote('Kofi', 'household', 1)).rejects.toThrow(/what you have now/)
    expect(await cashier.quote('Kofi', 'family', 1)).toMatchObject({ plan: 'family', cycles: 1, due: 1400, currency: 'USD' })
    bank.says = 'failed'
    await expect(cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/nothing has changed/)
    expect(memberships.of('Kofi').plan.id).toBe('household')
    bank.says = 'success'
    await cashier.switch('Kofi', 'family', 1)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'family' }, cycles: 1 })

    const { due, until: lasts } = await cashier.quote('Kofi', 'household', 1)

    expect(due).toBe(0)
    await cashier.switch('Kofi', 'household', 1)
    expect(charged()).toHaveLength(2)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, until: lasts })

    await cashier.renew('Kofi', false)
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, ending: true })
    await expect(cashier.switch('Kofi', 'family', 1)).rejects.toThrow(/Keep it first/)
    await cashier.renew('Kofi', true)
    expect(memberships.of('Kofi').ending).toBe(false)
    await cashier.renew('Kofi', false)
    at(lasts + 1)
    await cashier.collect()
    expect(memberships.of('Kofi').from).toBe('default')
    expect(charged()).toHaveLength(2)
  })
  it('sends the money back when someone pays for something they can’t use', async () => {
    const world = await open()
    const { pay, charges } = fakePaystack(world)
    const { cashier, memberships } = world
    const [first, second] = [
      await cashier.buy('Kofi', 'household', 1, 'kofi@x.test'),
      await cashier.buy('Kofi', 'family', 1, 'kofi@x.test'),
    ]

    await pay(first.reference)
    await pay(second.reference)
    expect(charges.get(second.reference)!.status).toBe('reversed')

    const card = await cashier.changeCard('Kofi')

    await cashier.switch('Kofi', 'family', 1)
    await pay(card.reference)
    expect(charges.get(card.reference)!.status).toBe('reversed')
    expect(memberships.of('Kofi').plan.id).toBe('family')
  })
  it('ends a plan instead of renewing it when the bank won’t have the card again', async () => {
    const world = await open()
    const { pay } = fakePaystack(world)
    const { reference } = await world.cashier.buy('Kofi', 'household', 1, 'kofi@x.test')

    await pay(reference, { reusable: false })
    expect(world.memberships.of('Kofi')).toMatchObject({ from: 'paid', ending: true })
    await expect(world.cashier.renew('Kofi', true)).rejects.toThrow(/another one/)
  })
  it('remembers roles, plans and payments after a restart', async () => {
    const world = await open()

    await fakePaystack(world).buy()
    await world.accounts.close()

    const again = openAccountStore(world.cfg)
    const plans = new Plans(again.plans)
    const memberships = new Memberships(plans, again.plans)

    await again.open()
    await plans.open()
    await memberships.tidy(['Kofi'])
    expect(memberships.of('Kofi')).toMatchObject({ plan: { id: 'household' }, from: 'paid' })
    expect((await again.plans.paying('Kofi'))!.deal).toMatchObject({ card: 'AUTH_kofi@x.test', price: 800 })
    expect((await again.roles.handler(ME))!.role).toBe('admin')
    await again.close()
  })
})

describe('the shop', () => {
  /** A world where Kofi watches over Ada, and a way to buy her something. */
  async function visit() {
    const world = await open()
    const { game, cashier } = world
    const fake = fakePaystack(world)

    game.greet('Kofi')
    game.claim('Kofi', 'ada')

    const ada = game.w.people.ada!
    const order = async (bundle: string) =>
      (await cashier.sell('Kofi', game.order('Kofi', 'ada', bundle), 'kofi@x.test')).reference

    return { ...world, ...fake, ada, order }
  }

  it('brings someone what was bought for them, once', async () => {
    const { accounts, asked, ada, order, pay, tell, cashier, memberships, game } = await visit()
    const reference = await order('opening_night')

    expect(asked.at(-1)!.body).toMatchObject({ amount: 400, currency: 'USD' })
    expect(ada.wardrobe!.some((o) => o.parcel)).toBe(false)

    await pay(reference)
    await tell('charge.success', { reference })
    await cashier.collect()

    expect(ada.wardrobe!.filter((o) => o.parcel === reference)).toHaveLength(4)
    expect(ada.wearing!.jacket).toMatchObject({ kind: 'blazer', colour: 'gold' })
    expect(game.w.events.filter((e) => e.title === 'A delivery comes for Ada')).toHaveLength(1)
    expect(memberships.of('Kofi').from).toBe('default')
    expect(await accounts.plans.payments(null, 9)).toMatchObject([{ what: 'Opening night', period: null, state: 'paid' }])
    await expect(order('opening_night')).rejects.toThrow(/already has this/)
  })

  it('brings it again when the world forgot, until it’s surely saved', async () => {
    const { accounts, ada, order, pay, cashier, game } = await visit()
    const reference = await order('playroom')
    const theirs = () => game.w.things!.filter((t) => t.parcel === reference && t.owner === ada.id)

    await pay(reference)
    expect(theirs()).toHaveLength(3)

    game.w.things = game.w.things!.filter((t) => !t.parcel)
    game.w.parcels = []
    await cashier.collect()
    expect(theirs()).toHaveLength(3)

    at(Date.now() + DAY)
    await cashier.collect()
    expect(await accounts.plans.undelivered(9)).toEqual([])
    expect(game.w.parcels).toEqual([])
  })

  it('takes it back after a refund', async () => {
    const { ada, order, pay, charges, tell, game } = await visit()

    for (const bundle of ['first_frost', 'playroom']) {
      const reference = await order(bundle)

      await pay(reference)
      charges.get(reference)!.status = 'reversed'
      await tell('refund.processed', { transaction_reference: reference })
    }

    expect(ada.wardrobe!.some((o) => o.parcel)).toBe(false)
    expect(Object.values(ada.wearing!).some((o) => o.colour === 'silver')).toBe(false)
    expect(game.w.things!.some((t) => t.parcel)).toBe(false)
  })

  it('sends the money back when whoever it was for has died', async () => {
    const { accounts, ada, order, pay, charges } = await visit()
    const reference = await order('spring_fair')

    ada.alive = false
    await pay(reference)

    expect(charges.get(reference)!.status).toBe('reversed')
    expect(await accounts.plans.payment(reference)).toMatchObject({ state: 'refunded' })
  })

  it('refuses what someone can’t use, and characters who aren’t yours', async () => {
    const { ada, game, order } = await visit()

    await expect(order('a crown')).rejects.toThrow(/isn’t in the shop/)
    expect(() => game.order('Mina', 'ada', 'playroom')).toThrow()

    ada.address = null
    await expect(order('playroom')).rejects.toThrow(/need a home/)
  })

  it('never lets what came from the shop be sold or given away', async () => {
    const { ada, game, order, pay } = await visit()

    await pay(await order('first_frost'))
    await pay(await order('playroom'))
    game.w.things = game.w.things!.filter((t) => t.owner !== ada.id || t.parcel)
    for (const t of game.w.things) t.since = -1e9
    game.w.accounts['bank:ada'] = 0
    game.w.accounts['cash:ada'] = 0

    const { wardrobe, homes } = game.simulation
    const options: string[] = []
    const friend = game.w.people.tomas!

    game.decisions.furnishing.options(ada, (_, label) => options.push(label))
    expect(options.some((o) => o.startsWith('Sell'))).toBe(false)
    expect(game.decisions.furnishing.present(ada, friend)).toBeNull()
    expect(homes.things.ownedBy('ada')).toHaveLength(3)

    expect(wardrobe.spareFor(ada, friend)?.colour).not.toBe('silver')
  })

  it('keeps the shop’s colours out of the market', () => {
    expect(SHOP_COLOURS.some((c) => MARKET_COLOURS.includes(c))).toBe(false)
    for (const bundle of Object.values(BUNDLES))
      for (const { colour } of [...Object.values(bundle.wear), ...bundle.furnish]) expect(SHOP_COLOURS).toContain(colour)
  })
})
