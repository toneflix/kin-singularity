# Putting Kin Singularity online

There are two halves:

1. **The server** runs the world. It goes on [Railway](https://railway.com), next to a Postgres database.
2. **The client** is what people open in their browser. It goes on [Cloudflare](https://dash.cloudflare.com), straight from the dashboard.

Do the server first, because the client needs its address. You'll need this repository on GitHub, and an account on both sites.

## 1. The server, on Railway

1. Create a new project and choose **Deploy from GitHub repo**, then pick this repository.
2. In the same project, add a database: **Create**, **Database**, **PostgreSQL**.
3. Open the server's **Variables** and add these:

   | Variable | Value |
   | --- | --- |
   | `RAILWAY_DOCKERFILE_PATH` | `server/Dockerfile` |
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
   | `ACCESS_CODE` | Optional. A code of your own, at least 8 characters, that people need to create an account. Leave it out and anyone can sign up and share your AI allowance. |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`, so the old server has time to save before it stops |
   | `WORLD_SPEED` | `1` for normal, or `12`, `24` or `60` while you're testing |
   | `WORLD_BASE_YEAR` | The year your world begins in, such as `2027` |

   `Postgres` has to match the database's name in your project.

4. In **Settings**:
   - Leave **Root Directory** empty. The build needs the whole repository.
   - Set **Healthcheck Path** to `/health`.
   - Keep it at **one replica**. Only one server can run a world at a time. A second one waits for the first to stop, which is what makes updates safe.
   - Under **Networking**, choose **Generate Domain**. If it asks for a port, use the one in the server's log.
5. Deploy, then open `https://your-domain/health`. You should see `"ok":true` and `"world":"running"`.

Don't add a `railway.json` or `railway.toml` file. Railway stops reading them on 1 January 2027, so the settings live in the dashboard.

## 2. The client, on Cloudflare

The settings are in [`client/wrangler.jsonc`](../client/wrangler.jsonc), so Cloudflare can build it from GitHub by itself.

1. Go to **Workers & Pages**, choose **Create**, then import this repository.
2. Fill in the build settings like this:

   | Setting | Value |
   | --- | --- |
   | Project name | `kin-singularity` (it has to match `name` in `client/wrangler.jsonc`) |
   | Root directory | leave as the top of the repository |
   | Build command | `npm run build:client` |
   | Deploy command | `npx wrangler deploy --config client/wrangler.jsonc` |

3. Under **Build variables**, add `VITE_SERVER_URL` with your Railway address, such as `https://your-server.up.railway.app`. This is a build variable, not a secret: anyone can see it in the page. Whenever you change it, build again. If you’re going to sell plans, add the four in [section 8](#8-sell-plans-with-paddle) too.
4. Deploy, then open the address Cloudflare gives you and create your account. If you set an access code, you’ll need it here.
5. Cloudflare can also build other branches. Either switch that off under **Settings**, **Build**, or set that command to `npx wrangler preview --config client/wrangler.jsonc`.

To deploy from your own computer instead:

```sh
npx wrangler login
VITE_SERVER_URL=https://your-server.up.railway.app npm run deploy:client
```

## 3. Let them recognise each other

Go back to Railway and add one more variable, using the client's address with no slash at the end:

```
ALLOWED_ORIGINS=https://kin-singularity.your-name.workers.dev
```

Now other websites can't connect to your world. If you add your own domain later, put both addresses in, separated by a comma.

## 4. Switch on AI, for free

Without this, everyone follows simple rules. The game still works, but they won't have much to say.

1. In Cloudflare, open **Workers AI** and choose **Use REST API**.
2. Choose **Create a Workers AI API Token** and keep the permissions it fills in (Workers AI Read and Edit). Copy the token, and the **Account ID** from the same page.
3. On Railway, add `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.

Keep the token in Railway's variables only. Never put it in the client, in Git or in a chat.

The default model is `@cf/google/gemma-4-26b-a4b-it`. Cloudflare's free allowance is 10,000 Neurons a day and starts again at midnight UTC. The server stops at `AI_DAILY_NEURONS` (9,000) and spreads its use over the day. On Cloudflare's **free** Workers plan, going over gives an error, not a bill. On their **paid** plan, extra use does cost money, so keep `AI_DAILY_NEURONS` below 10,000 there.

`AI_DAILY_NEURONS` counts this server only. If you run two servers on one Cloudflare account, split the number between them.

## 5. Let people sign up by email

Without this, people sign up with a name and a password, and get a recovery code to write down. With it, they confirm their email address and can reset a forgotten password by themselves.

Pick one service and add its variables on Railway, along with `MAIL_FROM`, such as `Kin Singularity <hello@your-domain.com>`. The service has to know you own that address, so follow its steps for adding a sender or a domain first.

| `MAIL_PROVIDER` | Also needs |
| --- | --- |
| `resend` | `RESEND_API_KEY` |
| `sendpulse` | `SENDPULSE_API_KEY`, or `SENDPULSE_CLIENT_ID` and `SENDPULSE_CLIENT_SECRET` |
| `smtp` | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_PORT` if it isn’t `587` |

Railway [blocks SMTP](https://docs.railway.com/networking/outbound-networking) unless you’re on its Pro plan. Resend and SendPulse work on every plan.

## 6. Sign in with Google and Kweela

Each one is optional, and its button only shows up once both its variables are set. Do step 3 first, because the server won’t start without `ALLOWED_ORIGINS`.

**Google**

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a client and choose **Web application**.
2. Under **Authorised redirect URIs**, add `https://your-server.up.railway.app/auth/google/callback`, using your Railway address.
3. On Railway, add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. Publish the app under **Audience** when you’re ready. Until then, only the test users you list there can sign in.

**Kweela**

1. In Kweela, open **Settings**, **Developers** and create an app. You need a confirmed email and two-factor authentication, and the Kweela team may have to approve it.
2. Add the redirect URI `https://your-server.up.railway.app/auth/kweela/callback`. Ask for the scopes `profile:read` and `email:read`.
3. On Railway, add `KWEELA_CLIENT_ID` and `KWEELA_CLIENT_SECRET`.
4. Kweela has to approve `email:read` for your app. Until it does, set `KWEELA_ASK_EMAIL` to `false`. People can still sign in, but we can’t tell that they already have an account with the same email address.

Someone who signs in with Google or Kweela gets into the account that already has their confirmed email address, if there is one. They can also connect or remove either one in Settings.

If you give the server your own domain, set `PUBLIC_URL` to it and change both redirect URIs to match.

## 7. Make yourself an admin

1. Create your account in the game first.
2. On Railway, add `FIRST_ADMIN` with your handler name, and let the server restart. Its log says `Your Name is an admin.`
3. In the game, open **Settings**, then **Open admin**. The address is your client’s address with `/admin` at the end.
4. Remove `FIRST_ADMIN` again. You can make other people admins from **Handlers**.

A role is a set of things someone can do. Handler and Admin are built in, Manager and Support are there to start you off, and you can add your own under **Roles**. Nobody can give out a permission they don’t have themselves.

## 8. Sell plans with Paddle

A new world starts with three plans: Free, Household and Family. Check their prices under **Plans** in the admin area before you sell any. Without Paddle, people can see the plans but can’t buy one, and admins can still give them out for free.

Start with a [sandbox account](https://sandbox-vendors.paddle.com), which takes no real money. In Paddle:

1. Under **Developer tools**, **Authentication**, create an API key that can read and write transactions and subscriptions, and write customer portal sessions. This is `PADDLE_API_KEY`.
2. On the same page, create a client-side token. This is `PADDLE_CLIENT_TOKEN`.
3. Under **Developer tools**, **Notifications**, add a webhook to `https://your-server.up.railway.app/paddle/webhook`. Choose every `subscription` event, `transaction.completed`, `adjustment.created` and `adjustment.updated`. Its secret key is `PADDLE_WEBHOOK_SECRET`.
4. Under **Checkout settings**, set the default payment link to your client’s address. The checkout won’t open without it.
5. Add the three variables on Railway. The log says `Paddle takes test payments only.`

Buy a plan with one of [Paddle’s test cards](https://developer.paddle.com/concepts/payment-methods/credit-debit-card) and check that it shows up under **Payments**. To take real money, do the same in your live account, where Paddle has to approve your website first, and swap all three variables.

If you refund someone in Paddle, cancel their subscription there too, straight away. A refund doesn’t end a plan by itself.

### Get your website approved

Paddle looks for a description, prices, terms, a privacy policy and a refund policy that anyone can read without signing in. They’re at `/about`, `/terms`, `/privacy` and `/refunds`, with links on the sign-in screen and in Settings. Read them before you apply, because they’re promises you make to your players.

1. Add these **build variables** on Cloudflare, next to `VITE_SERVER_URL`, then build again. They show on the pages, where anyone can read them.

   | Variable | Value |
   | --- | --- |
   | `VITE_LEGAL_NAME` | Your company’s legal name, or your own if you’re a sole trader. It should match your Paddle account. |
   | `VITE_LEGAL_ADDRESS` | Its postal address |
   | `VITE_CONTACT_EMAIL` | Where players can write to you |
   | `VITE_LEGAL_COUNTRY` | Whose law the terms follow, such as `Ireland` or `England and Wales` |

2. In Paddle, go to **Checkout**, **Website approval** and add your client’s domain.
3. Once it’s approved, choose **Verify** next to it under **Apple Pay verification**. The file Paddle asks for is already at `/.well-known/apple-developer-merchantid-domain-association`. To replace it, change it in `client/public/.well-known`.

You don’t need to add anything to Paddle’s catalogue, because the game sends the name and price with each sale. If you change a price, people who already pay keep the old one until they switch.

## All the settings

| Variable | Default | What it does |
| --- | --- | --- |
| `WORLD_SPEED` | `1` | `0` pauses time. `1` is a day every two hours and a year every real day. Goes up to `120`. Daily whispers and the AI allowance always use real days. |
| `WORLD_BASE_YEAR` | `2027` | The year the world began in, from `1` to `9999`. Another year starts every 12 game days. Changing it moves every date in the world, but nobody’s age. |
| `ACCESS_CODE` | none | Optional. When it’s set, people need it once, to create an account. Without it, anyone can sign up. At least 8 characters in production. Changing it doesn’t sign anyone out. |
| `ALLOWED_ORIGINS` | anyone | Which websites may connect. |
| `DATABASE_URL` | none | Postgres. Without it, the world is saved in a file in `DATA_DIR`. |
| `WORLD_ID` | `saltmere` | Which world in the database to run. A new name starts a new world. |
| `SMART_NPC_LIMIT` | `0` | How many NPCs may start using AI. |
| `CHARACTER_LIMIT` | `30` | How many living characters the world has room for, counting the first ten. Each one shares the AI allowance. |
| `MAIL_PROVIDER`, `MAIL_FROM` | `none` | How emails are sent: `none`, `smtp`, `resend` or `sendpulse`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | none | Signing in with Google. |
| `KWEELA_CLIENT_ID`, `KWEELA_CLIENT_SECRET` | none | Signing in with Kweela. |
| `KWEELA_API_URL` | `https://staging.kweela.com` | The address in Kweela’s own guide. Change it if theirs does. |
| `KWEELA_ASK_EMAIL` | `true` | Whether to ask Kweela for people’s email addresses. |
| `PUBLIC_URL` | your Railway address | Where Google and Kweela send people back to. |
| `FIRST_ADMIN` | none | The name of a handler to make an admin when the server starts. |
| `PADDLE_API_KEY`, `PADDLE_CLIENT_TOKEN`, `PADDLE_WEBHOOK_SECRET` | none | Selling plans. Set all three or none. |
| `AI_FULL_PROVIDER`, `AI_FULL_MODEL` | Cloudflare's free model | Characters on a plan with full minds. |
| `AI_REFLECTION_PROVIDER`, `AI_REFLECTION_MODEL` | same as full | Their yearly look back. |
| `AI_BASIC_PROVIDER`, `AI_BASIC_MODEL` | Cloudflare's free model | Smart NPCs, and characters on a plan with basic minds. |
| `AI_DAILY_NEURONS`, `AI_DAILY_CALLS` | `9000`, `1500` | Where the server stops for the day. |
| `AI_ALLOW_PAID`, `ANTHROPIC_API_KEY` | off | The Claude API. It has no free tier, so it stays off unless `AI_ALLOW_PAID` is `true`. |

`PORT` is set by Railway. If a setting is wrong, the server says which one and stops.

## Looking after it

- **Updates.** Push to your main branch and both sides rebuild. The old server saves and hands over to the new one, so people see a short "Reconnecting".
- **Starting again.** Change `WORLD_ID`. The old world stays in the database, and accounts work in both.
- **Accounts.** They’re in the same database as the world, in `handlers`, `handler_sessions` and `handler_identities`. Passwords, recovery codes and sign-ins are only stored scrambled, so you can’t look them up for anyone. People with an email address can reset their password. Without one, someone who loses both their password and their recovery code can’t get back in. People stay signed in for 30 days after their last visit.
- **Updating from a version without accounts.** Everyone in the world stays. Characters made before then have nobody watching over them, so sign up and take yours on again.
- **Updating from a version without plans.** Everyone starts on Free, which lets them watch over one character. Anyone who already has more keeps them, but can’t add another until they’re on a bigger plan.
- **Backups.** Everything is in Postgres. Switch on backups for the database in Railway. If the server crashes without warning, you lose 15 seconds at most.
- **Going back.** Pick an earlier deployment in Railway or Cloudflare and redeploy it.

## Somewhere other than Railway

The server is an ordinary container, so it runs anywhere Docker does:

```sh
docker build -f server/Dockerfile -t singularity-server .
docker run -p 8787:8787 -e DATABASE_URL=... singularity-server
```

Put HTTPS in front of it (Caddy is the easiest), because a page on HTTPS can only talk to a server on HTTPS. The client's files in `client/dist` can go on any web host.

## If something's wrong

| You see | Try |
| --- | --- |
| "Type in the address of the world" | `VITE_SERVER_URL` was missing when the client was built. Add it and build again. |
| "We can't reach this world right now" | Open `/health` on the server. If that's fine, check `ALLOWED_ORIGINS` matches the client's address exactly. |
| `"world":"waiting"` for more than a minute | Another server is still running this world, or the database can't be reached. The log says which. |
| "We couldn’t send you an email" | The log says why. It’s usually a sender address the service hasn’t confirmed, or SMTP being blocked. |
| Google or Kweela says the redirect is wrong | The redirect URI there has to match your server’s address exactly. |
| The checkout says "Something went wrong" | Paddle has no default payment link yet, or hasn’t approved your website. |
| Someone has paid but their plan hasn’t changed | Look at the webhook’s log in Paddle. If it shows errors, check the address and `PADDLE_WEBHOOK_SECRET`. Paddle sends it again by itself. |
| "AI is off" | The two Cloudflare variables are missing on the server. |
| "The free allowance is resting" | It's used up, or Cloudflare asked us to slow down. The log says until when. |
