# Putting Singularity Never online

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
   | `ACCESS_CODE` | A code of your own, at least 8 characters. People need it to create an account, so only share it with people you’d like to play with. |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`, so the old server has time to save before it stops |
   | `WORLD_SPEED` | `1` for normal, or `12`, `24` or `60` while you're testing |

   `Postgres` has to match the database's name in your project. The server won't start in production without `ACCESS_CODE`.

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
   | Project name | `singularity-never` (it has to match `name` in `client/wrangler.jsonc`) |
   | Root directory | leave as the top of the repository |
   | Build command | `npm run build:client` |
   | Deploy command | `npx wrangler deploy --config client/wrangler.jsonc` |

3. Under **Build variables**, add `VITE_SERVER_URL` with your Railway address, such as `https://your-server.up.railway.app`. This is a build variable, not a secret: anyone can see it in the page. Whenever you change it, build again.
4. Deploy, then open the address Cloudflare gives you and create your account, using your access code.
5. Cloudflare can also build other branches. Either switch that off under **Settings**, **Build**, or set that command to `npx wrangler preview --config client/wrangler.jsonc`.

To deploy from your own computer instead:

```sh
npx wrangler login
VITE_SERVER_URL=https://your-server.up.railway.app npm run deploy:client
```

## 3. Let them recognise each other

Go back to Railway and add one more variable, using the client's address with no slash at the end:

```
ALLOWED_ORIGINS=https://singularity-never.your-name.workers.dev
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

## All the settings

| Variable | Default | What it does |
| --- | --- | --- |
| `WORLD_SPEED` | `1` | `0` pauses time. `1` is a day every two hours and a year every real day. Goes up to `120`. Daily whispers and the AI allowance always use real days. |
| `ACCESS_CODE` | none | Needed in production. People need it once, to create an account. Changing it doesn’t sign anyone out. |
| `ALLOWED_ORIGINS` | anyone | Which websites may connect. |
| `DATABASE_URL` | none | Postgres. Without it, the world is saved in a file in `DATA_DIR`. |
| `WORLD_ID` | `saltmere` | Which world in the database to run. A new name starts a new world. |
| `SMART_NPC_LIMIT` | `0` | How many NPCs may start using AI. |
| `CHARACTER_LIMIT` | `30` | How many living characters the world has room for, counting the first ten. Each one shares the AI allowance. |
| `HANDLER_CHARACTER_LIMIT` | `3` | How many living characters one handler can watch over at once. |
| `AI_FULL_PROVIDER`, `AI_FULL_MODEL` | Cloudflare's free model | Characters. |
| `AI_REFLECTION_PROVIDER`, `AI_REFLECTION_MODEL` | same as full | Their yearly look back. |
| `AI_BASIC_PROVIDER`, `AI_BASIC_MODEL` | Cloudflare's free model | Smart NPCs. |
| `AI_DAILY_NEURONS`, `AI_DAILY_CALLS` | `9000`, `1500` | Where the server stops for the day. |
| `AI_ALLOW_PAID`, `ANTHROPIC_API_KEY` | off | The Claude API. It has no free tier, so it stays off unless `AI_ALLOW_PAID` is `true`. |

`PORT` is set by Railway. If a setting is wrong, the server says which one and stops.

## Looking after it

- **Updates.** Push to your main branch and both sides rebuild. The old server saves and hands over to the new one, so people see a short "Reconnecting".
- **Starting again.** Change `WORLD_ID`. The old world stays in the database, and accounts work in both.
- **Accounts.** They’re in the same database as the world, in `handlers` and `handler_sessions`. Passwords, recovery codes and sign-ins are only stored scrambled, so you can’t look them up for anyone. Someone who loses both their password and their recovery code can’t get back in. People stay signed in for 30 days after their last visit.
- **Updating from a version without accounts.** Everyone in the world stays. Characters made before then have nobody watching over them, so sign up and take yours on again.
- **Backups.** Everything is in Postgres. Switch on backups for the database in Railway. If the server crashes without warning, you lose 15 seconds at most.
- **Going back.** Pick an earlier deployment in Railway or Cloudflare and redeploy it.

## Somewhere other than Railway

The server is an ordinary container, so it runs anywhere Docker does:

```sh
docker build -f server/Dockerfile -t singularity-server .
docker run -p 8787:8787 -e ACCESS_CODE=... -e DATABASE_URL=... singularity-server
```

Put HTTPS in front of it (Caddy is the easiest), because a page on HTTPS can only talk to a server on HTTPS. The client's files in `client/dist` can go on any web host.

## If something's wrong

| You see | Try |
| --- | --- |
| "Type in the address of the world" | `VITE_SERVER_URL` was missing when the client was built. Add it and build again. |
| "We can't reach this world right now" | Open `/health` on the server. If that's fine, check `ALLOWED_ORIGINS` matches the client's address exactly. |
| `"world":"waiting"` for more than a minute | Another server is still running this world, or the database can't be reached. The log says which. |
| "AI is off" | The two Cloudflare variables are missing on the server. |
| "The free allowance is resting" | It's used up, or Cloudflare asked us to slow down. The log says until when. |
