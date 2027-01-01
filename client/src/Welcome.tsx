import type { CityGlance, PersonGlance } from '@singularity/shared'
import { Button, Face, Sheet } from './bits.tsx'

/** Helps a handler with nobody to watch over find someone. */
export function Welcome({
  handler,
  people,
  city,
  onOpen,
  onCreate,
  onClose,
}: {
  handler: string
  people: PersonGlance[]
  city: CityGlance
  onOpen: (id: string) => void
  onCreate: () => void
  onClose: () => void
}) {
  const free = people.filter((p) => p.free)

  return (
    <Sheet title={`Hello, ${handler}`} onClose={onClose}>
      <p className="card">
        Everyone here is living their own life. Pick someone to watch over, and you’ll hear what they think, whisper to
        them and help them out.{' '}
        {city.slots === 1 ? 'You can watch over one person.' : `You can watch over up to ${city.slots} people at once.`}
      </p>
      <Button main icon="plus" className="wide" onClick={onCreate}>
        Bring someone new into the world
      </Button>
      {free.length > 0 && (
        <>
          <h3 className="head">Or choose someone who’s already here</h3>
          <ul className="list">
            {free.map((p) => (
              <li key={p.id}>
                <button type="button" className="person-row" onClick={() => onOpen(p.id)}>
                  <Face id={p.id} name={p.name} />
                  <span>
                    <strong>
                      {p.name}, {p.age || 'newborn'}
                    </strong>
                    <span>{p.job}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  )
}
