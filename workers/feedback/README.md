# Feedback worker

Lets glyx.org/feedback/'s quick note carry screenshots and stay anonymous. The page posts the note and up to 3 pictures (PNG, JPG, WebP or GIF, 5 MB each) to `/note`. The worker puts each picture in an R2 bucket under a random name, then sends the note to the same Google Form the page uses without pictures, with a link to each picture in the *Attachments* question. Every note, with or without pictures, ends up in one Sheet.

It keeps nothing about the sender. Only the rate limit sees the connection, and only to count. Pictures are served from `/shot/<day>/<random>.<ext>`: whoever has the link in the Sheet can open one, and nobody can list them.

Until the worker is deployed, the page's `CONFIG.upload` stays `""`. The quick note then goes straight to the Google Form, and the page offers the second form (with a file upload question, which needs a Google sign-in) for pictures.

## Deploy

With a Cloudflare account, from this folder:

```
npx wrangler login
npx wrangler r2 bucket create glyx-feedback-shots
npx wrangler deploy
```

1. In the dashboard, *Workers › glyx-feedback › Settings › Domains & Routes*: add `feedback.glyx.org` as a custom domain. If you keep the `*.workers.dev` address instead, put it in `PUBLIC_URL` in `wrangler.toml` and deploy again.
2. In `feedback/index.html`, set `CONFIG.upload` to that address and publish the site.
3. Optional, against bots: make a Turnstile widget for `glyx.org`, run `npx wrangler secret put TURNSTILE_SECRET` with its secret key, and put its site key in `CONFIG.turnstile`.
4. Optional, so old pictures go away: *R2 › glyx-feedback-shots › Settings › Object lifecycle rules*, delete objects after 180 days.

The Google Form's entries are in `wrangler.toml`. If a question is added to the form or removed from it, read the new ids from its pre-filled link (docs/feedback.md in the Glyx repo) and update them there and in the page.

## Test

```
npm test
```

This runs the worker with a stand-in bucket and form, so it needs no Cloudflare account.
