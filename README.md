# Churro Academy

One Next.js app: the public site, Churro AI, the admin area and the API behind
them. It deploys to Vercel on its own; there is no separate backend.

## Running it

```bash
cp .env.example .env.local   # then fill it in
npm install
npm run dev                  # http://localhost:3000
```

| Command             | What it does                                                            |
| ------------------- | ----------------------------------------------------------------------- |
| `npm run build`     | Production build (reads the database, so `MONGODB_URI` must be set)     |
| `npm run typecheck` | Type-check                                                              |
| `npm run seed`      | Adds starter content and the admin account; never overwrites edits      |
| `npm run migrate`   | One-off data migrations, safe to re-run                                 |

`seed` and `migrate` act on whichever database `.env.local` points at. To create
the admin account, run `SEED_ADMIN_PASSWORD='a long password' npm run seed`.

## How it fits together

- `src/app`: pages, server actions, and the few public endpoints in `src/app/api`
- `src/lib/api.ts`: `api("/courses")` runs a route from `src/server/routes` inside the same process, with caching
- `src/server`: routes, database models, payments, emails and invoices. Server-only
- `src/app/api/webhooks/razorpay`: Razorpay calls this when money moves
- `src/proxy.ts`: guards `/admin` and applies maintenance mode
- `vercel.json`: runs the site in Mumbai (`bom1`), next to the database. Keep the two together

Anything that should happen after the response (emails) must go through
`runAfterResponse` in `src/server/lib/background.ts`. Vercel freezes a function
once it has answered, so an un-awaited promise may never finish.
