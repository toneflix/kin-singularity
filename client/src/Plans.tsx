import {
  billingOf,
  moneyText,
  periodWords,
  type Billing,
  type FromClient,
  type Membership,
  type Plan,
  type Quote,
} from '@singularity/shared'
import { useEffect, useRef, useState } from 'react'
import { Button, Sheet } from './bits.tsx'
import { Icon } from './icons.tsx'
import { PageLink } from './site/links.tsx'
import { till } from './till.ts'
import type { World } from './world.ts'

/** "1 February 2027". */
export const dateText = (at: number) =>
  new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

const charactersText = (n: number) =>
  n ? `${n} ${n === 1 ? 'character' : 'characters'} at once` : 'As many characters as there’s room for'

/** "a month" or "every 3 months". */
export function everyText(plan: Pick<Plan, 'interval' | 'every'>, cycles = 1) {
  const words = periodWords(plan, cycles)

  return /^\d/.test(words) ? `every ${words}` : `a ${words}`
}

function standing({ from, until, ending, late }: Membership) {
  if (late) return 'Your last payment didn’t go through. We’ll try again, or you can pay with another card.'
  if (!until) return ''
  if (ending) return `${from === 'given' ? 'A gift, yours' : 'Yours'} until ${dateText(until)}.`

  return `You’ll pay again on ${dateText(until)}.`
}

/** What someone has now, and how to stop paying for it. */
function Mine({
  mine,
  selling,
  busy,
  send,
  onCard,
}: {
  mine: Membership
  selling: boolean
  busy: boolean
  send: (m: FromClient) => void
  onCard: () => void
}) {
  const [doing, setDoing] = useState<'leaving' | 'card' | null>(null)
  const text = standing(mine)
  const until = mine.until && dateText(mine.until)

  useEffect(() => setDoing(null), [mine])

  return (
    <div className="card mine">
      <span className="dim">You’re on</span>
      <h2>{mine.plan.name}</h2>
      {text && <p className={mine.late ? 'owing' : ''}>{text}</p>}
      {mine.from === 'paid' &&
        (doing ? (
          <>
            <p>
              {doing === 'leaving'
                ? `You’ll keep ${mine.plan.name} until ${until}. Everyone you watch over stays with you after that, but you can’t add more than your plan allows.`
                : mine.late
                  ? 'You’ll pay what’s due with the new card, and we’ll use that one from now on.'
                  : `You’ll pay for the time after ${until} now, and we’ll use the new card from then on.`}
            </p>
            <div className="choices">
              {doing === 'leaving' ? (
                <>
                  <Button onClick={() => send({ t: 'renew', on: false })}>Cancel it</Button>
                  <Button main onClick={() => setDoing(null)}>
                    Keep it
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => setDoing(null)}>Never mind</Button>
                  <Button main disabled={busy} onClick={onCard}>
                    Carry on
                  </Button>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="choices">
            {selling && (
              <Button icon="wallet" main={mine.late} onClick={() => setDoing('card')}>
                Pay with another card
              </Button>
            )}
            {mine.ending ? (
              <Button main onClick={() => send({ t: 'renew', on: true })}>
                Keep this plan
              </Button>
            ) : (
              <Button onClick={() => setDoing('leaving')}>Cancel plan</Button>
            )}
          </div>
        ))}
    </div>
  )
}

/** What a plan includes. */
export const PlanGets = ({ plan }: { plan: Plan }) => (
  <ul className="gets">
    <li>
      <Icon name="ppl" size={18} />
      {charactersText(plan.perks.characters)}
    </li>
    <li>
      <Icon name="bolt" size={18} />
      {plan.perks.fullMind ? 'Full minds' : 'Basic minds'}
    </li>
  </ul>
)

/** Picks how long to pay for at once, when a plan has more than one choice. */
export function PlanPeriods({
  plan,
  chosen,
  onChoose,
}: {
  plan: Plan
  chosen: number
  onChoose: (way: Billing) => void
}) {
  const ways = billingOf(plan)

  if (ways.length < 2) return null

  return (
    <div className="options" role="group" aria-label={`How often to pay for ${plan.name}`}>
      <div>
        {ways.map((w) => (
          <button key={w.cycles} type="button" aria-pressed={w.cycles === chosen} onClick={() => onChoose(w)}>
            {w.label}
            {w.discount > 0 && <small> {w.discount}% off</small>}
          </button>
        ))}
      </div>
    </div>
  )
}

export const PlanPrice = ({ plan, way }: { plan: Plan; way: Billing }) => (
  <p className="price">
    <strong>{moneyText(way.price, plan.currency)}</strong>
    {plan.price > 0 && ` ${everyText(plan, way.cycles)}`}
    {way.saved > 0 && <em className="chip accent">Save {moneyText(way.saved, plan.currency)}</em>}
  </p>
)

function Offer({
  plan,
  mine,
  selling,
  quote,
  busy,
  onPick,
  onSure,
  onNever,
}: {
  plan: Plan
  mine: Membership
  selling: boolean
  /** What switching to this plan would cost, once it's been asked for. */
  quote: Quote | null
  busy: boolean
  onPick: (cycles: number) => void
  onSure: () => void
  onNever: () => void
}) {
  const ways = billingOf(plan)
  const isMine = mine.plan.id === plan.id
  const [cycles, setCycles] = useState(isMine && ways.some((w) => w.cycles === mine.cycles) ? mine.cycles : 1)
  const way = ways.find((w) => w.cycles === cycles) ?? ways[0]!
  const paying = mine.from === 'paid'
  const has = isMine && (!paying || mine.cycles === way.cycles)
  const choose = (w: Billing) => (setCycles(w.cycles), onNever())

  return (
    <li className={`card offer ${plan.highlighted ? 'best' : ''}`}>
      <div className="row">
        <h3>{plan.name}</h3>
        {isMine ? <em className="chip">Yours now</em> : plan.highlighted && <em className="chip accent">Our pick</em>}
      </div>
      {plan.about && <p>{plan.about}</p>}
      <PlanGets plan={plan} />
      <PlanPeriods plan={plan} chosen={way.cycles} onChoose={choose} />
      <PlanPrice plan={plan} way={way} />
      {quote ? (
        <div className="quote">
          <p>
            {quote.due > 0 ? (
              <>
                You’ll pay <strong>{moneyText(quote.due, quote.currency)}</strong> today, and again on{' '}
                {dateText(quote.until)}. We’ve taken off what’s left of your current plan.
              </>
            ) : (
              `There’s nothing to pay today. What’s left of your current plan covers this one until ${dateText(quote.until)}.`
            )}
          </p>
          <div className="choices">
            <Button onClick={onNever}>Never mind</Button>
            <Button main disabled={busy} onClick={onSure}>
              Switch now
            </Button>
          </div>
        </div>
      ) : (
        selling &&
        plan.price > 0 &&
        !has &&
        !(paying && (mine.ending || mine.late)) && (
          <Button main className="wide" disabled={busy} onClick={() => onPick(way.cycles)}>
            {paying ? (isMine ? `Pay ${way.label.toLowerCase()} instead` : `Switch to ${plan.name}`) : `Get ${plan.name}`}
          </Button>
        )
      )}
    </li>
  )
}

/** What a handler can subscribe to, and what they have now. */
export function PlansPage({
  world: { shop, account, checkout, quote },
  problem,
  send,
  onClose,
}: {
  world: World
  /** The last thing that went wrong, if it was the last thing that happened. */
  problem: number | null
  send: (m: FromClient) => void
  onClose: () => void
}) {
  const [wanted, setWanted] = useState<{ plan: string; cycles: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [told, setTold] = useState<'paid' | 'stuck' | null>(null)
  const [email, setEmail] = useState('')
  const old = useRef({ checkout, quote })
  const box = useRef<HTMLInputElement>(null)
  const mine = account?.membership ?? shop?.mine ?? null
  const selling = !!shop && shop.checkout !== 'off'

  useEffect(() => send({ t: 'plans' }), [send, account])
  useEffect(() => (setBusy(false), setWanted(null)), [problem, account])
  useEffect(() => setTold((t) => (t === 'paid' ? null : t)), [account])
  useEffect(() => {
    if (selling) till.ready().catch(() => setTold('stuck'))
  }, [selling])

  useEffect(() => {
    if (!checkout || checkout === old.current.checkout) return

    old.current.checkout = checkout
    till
      .open(checkout)
      .then((paid) => {
        if (!paid) return

        setTold('paid')
        send({ t: 'paid', reference: checkout.reference })
      })
      .catch(() => setTold('stuck'))
      .finally(() => setBusy(false))
  }, [checkout])

  useEffect(() => {
    if (quote !== old.current.quote) setBusy(false)
  }, [quote])

  const pick = (plan: string, cycles: number) => {
    const paying = mine?.from === 'paid'

    if (!paying && box.current && !box.current.reportValidity()) return

    setBusy(true)
    setTold(null)

    if (!paying) return send({ t: 'buy', plan, cycles, email })

    old.current.quote = quote
    setWanted({ plan, cycles })
    send({ t: 'switch', plan, cycles, sure: false })
  }
  const fresh = wanted && quote !== old.current.quote && quote?.plan === wanted.plan && quote.cycles === wanted.cycles

  return (
    <Sheet title="Plans" onClose={onClose}>
      {!shop || !mine ? (
        <p className="dim">One moment…</p>
      ) : (
        <>
          {told === 'paid' && (
            <p className="card" role="status">
              Thank you! Your plan will change as soon as the payment is confirmed, usually within a minute.
            </p>
          )}
          {told === 'stuck' && (
            <p className="problem" role="alert">
              The checkout didn’t open. Check your connection or ad blocker, then try again.
            </p>
          )}
          <Mine
            mine={mine}
            selling={selling}
            busy={busy}
            send={send}
            onCard={() => (setBusy(true), setTold(null), send({ t: 'card' }))}
          />
          {!selling ? (
            <p className="card dim">You can’t buy a plan in this world yet.</p>
          ) : (
            shop.checkout === 'sandbox' && (
              <p className="card dim">Payments are in test mode, so no real money is taken.</p>
            )
          )}
          {selling && !shop.email && mine.from !== 'paid' && (
            <div className="card receipts">
              <label htmlFor="receipts">Your email, for receipts</label>
              <input
                id="receipts"
                ref={box}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          )}
          <ul className="offers">
            {shop.plans.map((plan) => (
              <Offer
                key={plan.id}
                plan={plan}
                mine={mine}
                selling={selling}
                quote={fresh && wanted.plan === plan.id ? quote : null}
                busy={busy}
                onPick={(cycles) => pick(plan.id, cycles)}
                onSure={() => wanted && (setBusy(true), send({ t: 'switch', ...wanted, sure: true }))}
                onNever={() => setWanted(null)}
              />
            ))}
          </ul>
          <div className="card minds">
            <h3>What’s a full mind?</h3>
            <p>
              <strong>Basic</strong> keeps it simple. Sometimes they miss a chance or get people wrong.
            </p>
            <p>
              <strong>Full</strong> has more to say, plans ahead and reads people better.
            </p>
            <p className="dim">
              They live by the same rules either way, and they’ll still remember everything if you change plan.
            </p>
          </div>
          {selling && (
            <p className="dim small">
              Plans renew on the same card until you cancel. Paystack takes the payment. See our{' '}
              <PageLink to="terms" /> and <PageLink to="refunds" />.
            </p>
          )}
        </>
      )}
    </Sheet>
  )
}
