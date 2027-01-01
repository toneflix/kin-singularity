import { Away, Contact, Part } from './parts.tsx'

/** How many days people have to change their mind about a payment. */
const DAYS = 14

export const Refunds = () => (
  <>
    <p>
      If you change your mind about a plan, you can have your money back within {DAYS} days of paying. That goes for your
      first payment, for switching plans and for renewals, and you don’t have to give a reason.
    </p>
    <Part title="How to ask">
      <p>
        Paddle sells our plans and sends the money back. Go to <Away to="https://paddle.net">paddle.net</Away>, find your
        payment and choose to request a refund. There’s also a link in the receipt Paddle emailed you. If you get stuck,
        write to us and we’ll help.
      </p>
      <p>
        The money goes back to the way you paid, where possible. It’s usually there within 14 days of Paddle agreeing to
        the refund.
      </p>
    </Part>
    <Part title="What happens to your plan">
      <p>
        The plan you were refunded for ends, and you’ll go back to the free one. Everyone you watch over stays with you,
        but you can’t add more than the free plan allows.
      </p>
    </Part>
    <Part title={`After ${DAYS} days`}>
      <p>
        You can still cancel whenever you like, so you won’t be charged again. You’ll keep your plan until the end of the
        time you’ve paid for. We don’t normally refund part of a month or year, but if the game was broken or you were
        charged by mistake, tell us and we’ll put it right.
      </p>
    </Part>
    <Part title="Your legal rights">
      <p>
        This is on top of the rights you have where you live, and it doesn’t take any of them away. Paddle’s{' '}
        <Away to="https://www.paddle.com/legal/refund-policy">Refund Policy</Away> explains those for each country. We or
        Paddle may turn down a request if there are clear signs of fraud or abuse.
      </p>
    </Part>
    <Part title="Contact us">
      <Contact />
    </Part>
  </>
)
