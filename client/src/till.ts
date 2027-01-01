import type { Checkout } from '@singularity/shared'

const SCRIPT = 'https://js.paystack.co/v2/inline.js'

interface PaystackPop {
  resumeTransaction(
    code: string,
    on: { onSuccess: () => void; onCancel: () => void; onError: (error: { message: string }) => void },
  ): void
}

declare global {
  interface Window {
    PaystackPop?: new () => PaystackPop
  }
}

/** Opens Paystack's checkout over the game. Its script only loads when someone looks at plans. */
class Till {
  private opening: Promise<PaystackPop> | null = null

  /** Loads the checkout ahead of time, so it opens right away. */
  async ready() {
    await (this.opening ??= this.load())
  }

  /** Resolves to whether they paid once the checkout closes. Fails when it can't open. */
  async open({ code }: Checkout): Promise<boolean> {
    const paystack = await (this.opening ??= this.load())

    return new Promise((done, fail) =>
      paystack.resumeTransaction(code, {
        onSuccess: () => done(true),
        onCancel: () => done(false),
        onError: ({ message }) => fail(new Error(message)),
      }),
    )
  }

  private load() {
    return new Promise<PaystackPop>((done, failed) => {
      const script = document.createElement('script')
      const fail = () => {
        this.opening = null
        script.remove()
        failed(new Error('Paystack didn’t load.'))
      }

      script.src = SCRIPT
      script.onload = () => (window.PaystackPop ? done(new window.PaystackPop()) : fail())
      script.onerror = fail
      document.head.append(script)
    })
  }
}

export const till = new Till()
