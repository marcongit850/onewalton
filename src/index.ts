/**
 * OneWalton Worker.
 *
 * www.onewalton.com -> https://onewalton.com (301)
 * POST /api/contact -> Resend
 * everything else -> static assets in public/
 *
 * RESEND_API_KEY and CONTACT_TO are dashboard secrets, so they are added
 * to the generated Env here. CONTACT_FROM is a plain var in wrangler.jsonc.
 * Run `wrangler types` after binding changes. Do not copy ASSETS or
 * CONTACT_FROM into a handwritten Env.
 */

type ContactEnv = Env & {
  RESEND_API_KEY?: string;
  CONTACT_TO?: string;
};

const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 8;
const NAME_MAX = 100;
const EMAIL_MAX = 254;
const MESSAGE_MAX = 4000;
const BODY_MAX = 20_000;

/** Isolate local timestamps per IP. Not shared across isolates, no KV. */
const hits = new Map<string, number[]>();

export default {
  async fetch(request: Request, env: ContactEnv): Promise<Response> {
    const url = new URL(request.url);
    if (requestHost(request, url) === "www.onewalton.com") {
      return redirectToApex(url);
    }

    if (url.pathname === "/api/contact") {
      if (request.method !== "POST") {
        return json(
          { ok: false, error: "Use the contact form to send a message." },
          405,
        );
      }
      return handleContact(request, env);
    }

    return serveAsset(request, env);
  },
} satisfies ExportedHandler<ContactEnv>;

function requestHost(request: Request, url: URL): string {
  const raw = request.headers.get("host") ?? url.host;
  return raw.replace(/:\d+$/, "").trim().toLowerCase();
}

function redirectToApex(url: URL): Response {
  const dest = new URL(url.pathname + url.search, "https://onewalton.com");
  return Response.redirect(dest.toString(), 301);
}

async function serveAsset(request: Request, env: ContactEnv): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  if (!asset.headers.has("x-robots-tag")) return asset;
  const headers = new Headers(asset.headers);
  headers.delete("x-robots-tag");
  return new Response(asset.body, {
    status: asset.status,
    statusText: asset.statusText,
    headers,
  });
}

async function handleContact(request: Request, env: ContactEnv): Promise<Response> {
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  if (rateLimited(ip, Date.now())) {
    return json(
      {
        ok: false,
        error:
          "That is a lot of notes in a short time. Please wait a few minutes and try again.",
      },
      429,
    );
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > BODY_MAX) {
    return json(
      {
        ok: false,
        error: "That message is too long. Please shorten it and try again.",
      },
      413,
    );
  }

  const raw = await request.text();
  if (raw.length > BODY_MAX) {
    return json(
      {
        ok: false,
        error: "That message is too long. Please shorten it and try again.",
      },
      413,
    );
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json(
        { ok: false, error: "Please use the contact form and try again." },
        400,
      );
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return json(
      { ok: false, error: "Please use the contact form and try again." },
      400,
    );
  }

  if (honeypotTripped(payload.company)) {
    return json({ ok: true, message: "Thanks. Your message is on its way." });
  }

  const name = oneLine(payload.name);
  const email = oneLine(payload.email);
  const message = typeof payload.message === "string" ? payload.message.trim() : "";

  if (!name || !email || !message) {
    return json(
      {
        ok: false,
        error: "Please add your name, a real email address, and a message.",
      },
      400,
    );
  }
  if (name.length > NAME_MAX || email.length > EMAIL_MAX || message.length > MESSAGE_MAX) {
    return json(
      {
        ok: false,
        error: "That message is too long. Please shorten it and try again.",
      },
      400,
    );
  }
  if (!isEmail(email)) {
    return json(
      {
        ok: false,
        error: "Please add your name, a real email address, and a message.",
      },
      400,
    );
  }

  const apiKey = secret(env.RESEND_API_KEY);
  const to = secret(env.CONTACT_TO);
  const from = env.CONTACT_FROM.trim();
  const missing: string[] = [];
  if (!apiKey) missing.push("RESEND_API_KEY");
  if (!to) missing.push("CONTACT_TO");
  if (missing.length > 0) {
    console.error(JSON.stringify({ event: "contact_missing_secrets", missing }));
    return json(
      {
        ok: false,
        error: `Contact email is not configured. Set ${missing.join(", ")} in the Cloudflare dashboard.`,
      },
      500,
    );
  }
  if (!from) {
    console.error(JSON.stringify({ event: "contact_missing_from" }));
    return json({ ok: false, error: "Contact email is not configured." }, 500);
  }

  const text = [
    `Name: ${name}`,
    `Email: ${email}`,
    "",
    "Message:",
    message,
    "",
    "Sent from the OneWalton.com contact form.",
  ].join("\n");

  let resendRes: Response;
  try {
    resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        reply_to: email,
        subject: `OneWalton.com contact: ${name}`,
        text,
      }),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: "contact_send_failed",
        reason: err instanceof Error ? err.message : "fetch failed",
      }),
    );
    return json(
      {
        ok: false,
        error: "We could not send your message. Please try again in a little while.",
      },
      502,
    );
  }

  if (!resendRes.ok) {
    const detail = (await resendRes.text()).slice(0, 500);
    console.error(
      JSON.stringify({
        event: "contact_send_failed",
        status: resendRes.status,
        detail,
      }),
    );
    return json(
      {
        ok: false,
        error: "We could not send your message. Please try again in a little while.",
      },
      502,
    );
  }

  return json({ ok: true, message: "Thanks. Your message is on its way." });
}

function secret(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function oneLine(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function isEmail(value: string): boolean {
  if (value.length > EMAIL_MAX) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function honeypotTripped(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== "";
  return value != null;
}

function rateLimited(ip: string, now: number): boolean {
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 2000) {
    for (const key of hits.keys()) {
      if (key !== ip) {
        hits.delete(key);
        break;
      }
    }
  }
  return false;
}

function json(data: { ok: boolean; error?: string; message?: string }, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
