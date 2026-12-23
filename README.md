# NetCheck — Network Speed & Connectivity Monitor

NetCheck is a private, browser-based monitor for both network speed and connection stability. It runs recurring checks, tracks download and upload speeds alongside HTTP latency, jitter, and failed or timed-out checks, and keeps a session history so you can spot changes or interruptions over time. Export printable HTML or CSV reports. No backend or account is required, and personal files are never uploaded.

**Live:** https://jctansg.github.io/netcheck/

## Requirements
- Node.js `>=22.23.4`
- npm

## Commands
Run these from the project root:

```sh
npm install
npm run dev       # local dev server at localhost:4321/netcheck/
npm run build     # production build into dist/
npm run preview   # preview dist/ locally
npm run astro ... # run Astro CLI commands
```

The deployable site is the `dist/` directory. It is deployed at `https://jctansg.github.io/netcheck/`, so `astro.config.mjs` sets `site` and `base`.

## Features

- Scheduled speed and connectivity checks (15 seconds – 60 minutes) with automatic stop after 1 minute – 24 hours
- Three transfer profiles: Light (3 MB down / 1 MB up), Standard (12 MB / 2 MB), Large (30 MB / 5 MB)
- Download and upload speeds, plus HTTP latency and jitter measurements, to help assess connection responsiveness and consistency
- Per-check success, failure, timeout, and interruption records to help identify unreliable periods
- Session history with outcome/session filters, pagination and per-test detail dialogs
- Printable standalone HTML report and full CSV export
- Screen keep-awake while monitoring (supported browsers on HTTPS / localhost)
- Cross-tab coordination so only one tab can monitor at a time
- Share button (native share sheet or clipboard fallback) and a footer with contact and GitHub links
- Installable PWA with an offline app-shell cache
- SEO metadata, `WebApplication` JSON-LD and `hreflang` links
- 12 languages, each with its own HTML file

## Languages
English lives at `/`; the other eleven languages get their own routes (`/zh/`, `/hi/`, `/es/`, `/fr/`, `/id/`, `/pt/`, `/ru/`, `/ar/`, `/ja/`, `/ko/`, `/vi/`). `vn` is the internal code; it maps to the ISO `vi` prefix. Pick a language from the language menu to switch. Arabic renders right-to-left. The list of languages is English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt.

- Each scheduled check measures 3 HTTP round trips to `https://speed.cloudflare.com`, then a fixed-size download from a local `speedtest-*.mb.bin` file and an upload to Cloudflare.
- Repeated checks can show whether responsiveness, jitter, throughput, and successful requests stay consistent during a monitoring session. Checks run at the configured interval; this is not a continuous packet-level connection test.
- A failed or timed-out check records that a request could not complete, but does not by itself prove the internet connection is down: the test endpoint or browser CORS policy can also cause failures. The browser's offline status is recorded when available.
- Throughput includes request overhead; it is a browser estimate, not a guaranteed line rate or ICMP ping. Latency is measured with HTTP requests, and jitter is the mean absolute difference between consecutive HTTP round trips.
- Sessions and settings are stored in `localStorage` (`pulse.tests.v1`, `pulse.settings.v1`). Nothing is sent to a NetCheck server; Cloudflare receives your IP address as part of the speed test.
- Missed slots (e.g. while the device sleeps) are recorded as skipped, never replayed; they are not counted as network failures.
- The original single-file build is kept as `netcheck.html` for reference; the maintained app is this Astro project, built to `dist/`.

## Project structure
```text
src/
├── pageComponents/   Page body (NetCheck.astro)
├── layouts/          Base HTML document and head metadata
├── lib/              i18n dictionaries, locale helpers, SEO, sitemap
├── pages/            Routes (/, /[locale]/), 404 and sitemap.xml endpoint
├── scripts/          Application logic (app.js)
├── styles/           Global CSS
├── data/             Per-language head copy and metadata (bodies.js with translated page bodies, seo.js)
└── content.js        Site identity and canonical URL
public/
├── icon.svg
├── og-image.png
├── manifest.webmanifest
├── speedtest-3mb.bin      # local download payloads (3 / 12 / 30 MB)
├── speedtest-12mb.bin
├── speedtest-30mb.bin
└── sw.js             Service worker (PWA offline cache)
```

All twelve routes share one page component, one stylesheet and the same application code; changing tool logic or a translation is a single-file edit that takes effect on every language. The translated page markup lives in `src/data/bodies.js` and is rendered by `NetCheck.astro`.

## Updating content
- Site identity and canonical URL: `SITE` in `src/content.js`
- Languages and URL prefixes: `src/lib/locales.js`
- Translations: dictionaries in `src/lib/i18n.js` (`EN`, `D`, `translate()`)
- Per-language head copy and JSON-LD metadata: `SEO` and `JSONLD` in `src/data/seo.js`
- Page copy and markup: `src/pageComponents/NetCheck.astro` and the translated body HTML in `src/data/bodies.js`
- Application logic: `src/scripts/app.js`
- Styles: `src/styles/global.css`
- Static files (icons, manifest, service worker, download payloads): `public/`

## Deployment
1. Run `npm run build`.
2. Upload the contents of `dist/` to the static host.
3. Confirm `SITE.url` in `src/content.js` and `base` in `astro.config.mjs` match the final public URL.

## License
MIT
