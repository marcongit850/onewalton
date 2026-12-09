# onewalton

Satire site for OneWalton.com, served by the Cloudflare Worker `onewalton`.

Static files live in `public/`. The Worker redirects `www.onewalton.com` to `https://onewalton.com`, accepts the contact form at `POST /api/contact`, and serves everything else from assets.

See `ARCHITECTURE.md` for domains, secrets, and deploy.

Local preview:

```bash
npm install
npx wrangler dev
```

Wrangler treats local requests as `onewalton.com`, because that is the first custom domain. To check the www redirect on your machine, preserve the Host header:

```bash
npx wrangler dev --infer-origin-from-routes=false
```

Then request `http://127.0.0.1:8787/` with `Host: www.onewalton.com`. You should get a 301 to `https://onewalton.com/`.

Production deploys from `main` with Workers Builds (`npx wrangler deploy`). Set `RESEND_API_KEY` and `CONTACT_TO` in the Cloudflare dashboard. Do not put those in the repo. `CONTACT_FROM` is the plain var `onboarding@resend.dev` in `wrangler.jsonc`.
