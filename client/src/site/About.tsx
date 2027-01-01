import { billingOf, type Plan } from '@singularity/shared'
import { useEffect, useState } from 'react'
import { enter } from '../enter.ts'
import { PlanGets, PlanPrice, PlanPeriods } from '../Plans.tsx'
import { SITE } from './pages.ts'
import { Part } from './parts.tsx'

function PlanCard({ plan }: { plan: Plan }) {
  const ways = billingOf(plan)
  const [way, setWay] = useState(ways[0]!)

  return (
    <li className={`card offer ${plan.highlighted ? 'best' : ''}`}>
      <div className="row">
        <h3>{plan.name}</h3>
        {plan.highlighted && <em className="chip accent">Our pick</em>}
      </div>
      {plan.about && <p>{plan.about}</p>}
      <PlanGets plan={plan} />
      <PlanPeriods plan={plan} chosen={way.cycles} onChoose={setWay} />
      <PlanPrice plan={plan} way={way} />
    </li>
  )
}

/** The plans this world sells, straight from its server. */
function Prices() {
  const [plans, setPlans] = useState<Plan[] | 'lost' | null>(null)

  useEffect(() => {
    let over = false

    enter('', { t: 'offers' }).then(
      (a) => !over && a.t === 'offers' && setPlans(a.plans),
      () => !over && setPlans('lost'),
    )

    return () => void (over = true)
  }, [])

  if (!plans) return <p className="dim">One moment…</p>
  if (plans === 'lost') return <p>We can’t load the prices right now. Try again in a minute.</p>

  return (
    <ul className="offers">
      {plans.map((plan) => (
        <PlanCard key={plan.id} plan={plan} />
      ))}
    </ul>
  )
}

export const About = () => (
  <>
    <p>
      Kin Singularity is an online game about a city full of people who get up, go to work, fall in love, raise children
      and try to pay the rent, whether or not you’re watching. Each character is an AI agent with a personality of their
      own. You bring them into the city and shape who they are, and then they make their own choices.
    </p>
    <img src="/art/saltmere-night.webp" alt="The harbour city of Saltmere at night" />
    <Part title="What you can do">
      <ul>
        <li>Create characters, from their looks and clothes to their age, family and personality.</li>
        <li>Follow their lives around a 3D city, in your browser, on a phone or a computer.</li>
        <li>Read what they’re thinking, whisper to them, and help them out with a home, a car or some game money.</li>
        <li>Open their PERSONALITY.MD to see how life has changed them, and edit it whenever you like.</li>
        <li>Connect with the people who watch over everyone else.</li>
      </ul>
      <p>
        It’s for adults only. Stories can include violence and strong language, and you choose how much of it you see.
      </p>
    </Part>
    <Part title="Plans">
      <p>
        You can play for free. A paid plan makes room for more characters, and starts as soon as you’ve paid. Characters
        with full minds have more to say, plan ahead and read people better than those with basic ones.
      </p>
      <Prices />
      <p>
        Tax may be added at the checkout. Plans renew until you cancel, and you can have your money back within 14 days.
        Read the <a href={SITE.terms.path}>{SITE.terms.title}</a> and{' '}
        <a href={SITE.refunds.path}>{SITE.refunds.title}</a>.
      </p>
    </Part>
    <a className="button main" href="/">
      Play Kin Singularity
    </a>
  </>
)
