# Architecture

## Purpose

OneWalton.com is a satire site about the Walton County BCC spreading beach revenue countywide. The beach brings in the visitors and the money. The joke is that the money is then shared with the rest of the county. The page is not affiliated with Walton County government.

## Domain and Worker

The Cloudflare Worker is named `onewalton`.

Custom domains:

- `onewalton.com`
- `www.onewalton.com`

Requests whose host is `www.onewalton.com` receive an HTTP 301 redirect to `https://onewalton.com`, with the path and query string kept. Every other request is served from static assets, except `POST /api/contact`, which sends the footer contact form.

`assets.run_worker_first` is true so the redirect runs before Cloudflare serves files from `public/`.

## Storage

Static assets live in `public/` and are exposed to the Worker as the `ASSETS` binding. There is no database and no KV.

The contact form rate limit is a short in memory counter on each Worker isolate (8 submits per IP per 10 minutes). It does not use storage. It is not global, and it resets when that isolate goes away.

## Secrets

Marc sets these in the Cloudflare dashboard (Workers, onewalton, Settings, Variables and Secrets). Do not put the values in the repo, in `wrangler.jsonc`, or in git.

- `RESEND_API_KEY`: bearer token for `https://api.resend.com/emails`
- `CONTACT_TO`: inbox that receives contact form messages

`CONTACT_FROM` is not a secret. It is a plain var in `wrangler.jsonc`, set to Resend's shared sender `onboarding@resend.dev`. That address only delivers to the Resend account owner's email, so `CONTACT_TO` must be Marc's Resend signup email. To use a custom sender later, verify a domain in Resend and change the var.

The Worker reads `env.CONTACT_FROM` for the From address. The form sets `reply_to` to the address the visitor typed. The page never shows an email address.

If `RESEND_API_KEY` or `CONTACT_TO` is missing, `POST /api/contact` logs a structured error and returns HTTP 500 with a JSON message naming the missing settings.

## Crons

None.

## Deploy

Cloudflare Workers Builds deploys from `main` by running `npx wrangler deploy`. Squash merge pull requests into `main`.

Do not deploy from a laptop for routine updates. `wrangler deploy --dry-run` only checks the build.

## Gotchas

`onboarding@resend.dev` only delivers to the Resend account owner's email, so `CONTACT_TO` must be Marc's Resend signup email. To use a custom sender later, verify a domain in Resend and change the `CONTACT_FROM` var.

The www redirect only happens inside the Worker. Asset-first routing would skip it, which is why `run_worker_first` is on.

Secret names are not declared in `secrets.required`. That check would block `wrangler deploy` until the dashboard values exist. The running Worker reports a missing secret itself instead.
