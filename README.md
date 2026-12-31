# RequestLab Sandbox

An interactive, same-origin HTTP client sandbox for exploring `GET`, `POST`, `PUT`, `PATCH`, and `DELETE` requests safely in the browser.

**Live interactive lab:** https://alex-shrestha-portfolio.vercel.app/labs/requestlab

## Highlights

- Compose HTTP method, headers (validated JSON object), and JSON body with one-click presets.
- Sends requests exclusively to the built-in same-origin `/api/lab/echo` route — **never an open proxy**.
- Bounded 16 KB streaming body limit (enforced while reading the stream, not just via `Content-Length`).
- Same-origin check, sensitive header redaction (`cookie`, `authorization`, `proxy-authorization`), and in-memory rate limiting.
- Stores the 6 most recent requests locally in `localStorage` only.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Running Checks

```bash
node --test tests/echo-validation.test.mjs
```

## License

MIT — © Alex Shrestha
