import { NAME_MAX, TRIBES, type Pronoun, type Tribe } from '@singularity/shared'
import { Button } from '../bits.tsx'
import type { StepProps } from './Creator.tsx'
import { Options, Panel } from './Options.tsx'
import { FIRST_NAMES, SURNAMES, pick } from './words.ts'

const PRONOUNS = [
  ['she', 'She'],
  ['he', 'He'],
  ['they', 'They'],
] as const

export function NameStep({ life, set, people }: StepProps) {
  const free = (pronoun: Pronoun) =>
    FIRST_NAMES[pronoun].filter((n) => n !== life.name && !people.some((p) => p.name === n))
  const invent = (pronoun: Pronoun) => ({ name: pick(free(pronoun)) ?? life.name, surname: pick(SURNAMES) })
  const change = (pronoun: Pronoun) => {
    const untouched = Object.values(FIRST_NAMES).some((names) => names.includes(life.name))

    set({
      pronoun,
      look: { ...life.look, face: pronoun === 'he' ? 'strong' : pronoun === 'she' ? 'soft' : life.look.face },
      ...(untouched && pronoun !== life.pronoun ? invent(pronoun) : {}),
    })
  }

  return (
    <>
      <h2 className="ask">What are they called?</h2>
      <Panel>
        <Options label="People say" value={life.pronoun} options={PRONOUNS} onPick={change} />
        <label htmlFor="first-name">First name</label>
        <input
          id="first-name"
          value={life.name}
          maxLength={NAME_MAX}
          onChange={(e) => set({ name: e.target.value })}
          autoComplete="off"
        />
        <label htmlFor="surname">Surname</label>
        <input
          id="surname"
          value={life.surname}
          maxLength={NAME_MAX}
          onChange={(e) => set({ surname: e.target.value })}
          autoComplete="off"
        />
        <Button icon="bolt" className="wide" onClick={() => set(invent(life.pronoun))}>
          Pick one for me
        </Button>
      </Panel>
      <Panel title="Their tribe">
        <p className="dim">It’s where their people come into Saltmere’s story. It doesn’t change what they can do.</p>
        <div className="tribes" role="group" aria-label="Tribe">
          {(Object.entries(TRIBES) as [Tribe, (typeof TRIBES)[Tribe]][]).map(([tribe, { story, habits }]) => (
            <button key={tribe} type="button" aria-pressed={life.tribe === tribe} onClick={() => set({ tribe })}>
              <strong>{tribe}</strong>
              <span>{story}</span>
              <span>{habits}</span>
            </button>
          ))}
        </div>
        <Button
          main={life.tribe === null}
          aria-pressed={life.tribe === null}
          className="wide"
          onClick={() => set({ tribe: null })}
        >
          Let the city decide
        </Button>
      </Panel>
    </>
  )
}
