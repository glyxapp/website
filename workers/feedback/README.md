# Feedback worker

Lets glyx.org/feedback/'s quick note carry screenshots and stay anonymous. The page posts the note and up to 3 pictures (PNG, JPG, WebP or GIF, 5 MB each) to `/note`. The worker puts each picture in Workers KV under a random name for 180 days (KV deletes it by itself), then sends the note to the same Google Form the page uses without pictures, with a link to each picture in the *Attachments* question. Every note, with or without pictures, ends up in one Sheet.

It keeps nothing about the sender. Only the rate limit sees the connection, and only to count. Pictures are served from `/shot/<day>/<random>.<ext>`: whoever has the link in the Sheet can open one, and nobody can list them.

It runs at `https://feedback.glyx.org`, the page's `CONFIG.upload`. With `CONFIG.upload` set to `""`, the quick note goes straight to the Google Form instead, and the page offers the second form (with a file upload question, which needs a Google sign-in) for pictures.

KV, not R2: R2 needs a payment method on the account, KV does not. On the Workers Free plan every limit (100,000 requests and 1,000 KV writes a day, 1 GB of KV) is a hard cap: past it requests fail, nothing is billed.

## Deploy

With a Cloudflare account, from this folder:

```
npx wrangler login
npx wrangler deploy
```

The KV namespace (`glyx-feedback-shots`, its id in `wrangler.toml`) was made once with `npx wrangler kv namespace create glyx-feedback-shots`. Deploy also sets up the `feedback.glyx.org` custom domain.

Optional, against bots: make a Turnstile widget for `glyx.org`, run `npx wrangler secret put TURNSTILE_SECRET` with its secret key, and put its site key in `CONFIG.turnstile`.

The Google Form's entries are in `wrangler.toml`. If a question is added to the form or removed from it, read the new ids from its pre-filled link (docs/feedback.md in the Glyx repo) and update them there and in the page.

## Test

```
npm test
```

This runs the worker with a stand-in bucket and form, so it needs no Cloudflare account.
