import type { CheckoutKey } from '@singularity/shared'

const SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js'
/** What Paddle adds to the address when it sends someone here to pay. */
const WAITING = '_ptxn'

interface PaddleJs {
  Environment: { set(name: 'sandbox'): void }
  Initialize(options: {
    token: string
    eventCallback: (event: { name?: string }) => void
    checkout: { settings: { displayMode: 'overlay'; theme: 'light' | 'dark' } }
  }): void
  Checkout: { open(options: { transactionId: string }): void }
}

declare global {
  interface Window {
    Paddle?: PaddleJs
  }
}

/** Opens Paddle's checkout over the game. Its script only loads when someone looks at plans. */
class Till {
  private opening: Promise<PaddleJs> | null = null
  private token = ''
  /** Called when a payment has gone through or the checkout has been closed. */
  onEvent: (event: 'paid' | 'closed') => void = () => {}

  /** Whether someone has come here from Paddle to finish paying. */
  get isWanted() {
    return new URLSearchParams(location.search).has(WAITING)
  }

  /** Gets the checkout ready. Paddle opens it by itself for someone who came here to pay. */
  async ready(key: CheckoutKey, dark: boolean) {
    const paddle = await (this.opening ??= this.load())

    if (this.token === key.token) return paddle

    this.token = key.token
    if (key.sandbox) paddle.Environment.set('sandbox')

    paddle.Initialize({
      token: key.token,
      eventCallback: ({ name }) => this.hear(name),
      checkout: { settings: { displayMode: 'overlay', theme: dark ? 'dark' : 'light' } },
    })

    return paddle
  }

  async open(key: CheckoutKey, dark: boolean, transactionId: string) {
    const paddle = await this.ready(key, dark)

    paddle.Checkout.open({ transactionId })
  }

  private hear(name?: string) {
    if (name !== 'checkout.completed' && name !== 'checkout.closed') return

    const address = new URL(location.href)

    address.searchParams.delete(WAITING)
    history.replaceState(null, '', address)
    this.onEvent(name === 'checkout.completed' ? 'paid' : 'closed')
  }

  private load() {
    return new Promise<PaddleJs>((done, failed) => {
      const script = document.createElement('script')
      const fail = () => {
        this.opening = null
        script.remove()
        failed(new Error('Paddle didn’t load.'))
      }

      script.src = SCRIPT
      script.onload = () => (window.Paddle ? done(window.Paddle) : fail())
      script.onerror = fail
      document.head.append(script)
    })
  }
}

export const till = new Till()
