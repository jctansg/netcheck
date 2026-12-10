# NetCheck — Network Speed & Connectivity Monitor

NetCheck is a private, browser-based monitor for both network speed and connection stability. It runs recurring checks, tracks download and upload speeds alongside HTTP latency, jitter, and failed or timed-out checks, and keeps a session history so you can spot changes or interruptions over time. Export printable HTML or CSV reports. No backend or account is required, and personal files are never uploaded.

**Live:** https://jctansg.github.io/netcheck/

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

English, 中文, हिन्दी, Español, Français, Bahasa Indonesia, Português, Русский, العربية, 日本語, 한국어, Tiếng Việt — choose one from the language menu in the header.

## How it works

- Each scheduled check measures 3 HTTP round trips to `https://speed.cloudflare.com`, then a fixed-size download from a local `speedtest-*.mb.bin` file and an upload to Cloudflare.
- Repeated checks can show whether responsiveness, jitter, throughput, and successful requests stay consistent during a monitoring session. Checks run at the configured interval; this is not a continuous packet-level connection test.
- A failed or timed-out check records that a request could not complete, but does not by itself prove the internet connection is down: the test endpoint or browser CORS policy can also cause failures. The browser's offline status is recorded when available.
- Throughput includes request overhead; it is a browser estimate, not a guaranteed line rate or ICMP ping. Latency is measured with HTTP requests, and jitter is the mean absolute difference between consecutive HTTP round trips.
- Sessions and settings are stored in `localStorage` (`pulse.tests.v1`, `pulse.settings.v1`). Nothing is sent to a NetCheck server; Cloudflare receives your IP address as part of the speed test.
- Missed slots (e.g. while the device sleeps) are recorded as skipped, never replayed; they are not counted as network failures.
- The original single-file build is kept as `netcheck.html` for reference; the maintained app is `index.html` plus `app.js` / `style.css` / `i18n.js`.

## Run locally

Any static server from this folder:

```bash
python3 -m http.server 8000
# → http://localhost:8000/index.html
```

Opening `index.html` directly with `file://` works for the UI, but the service worker and keep-awake need HTTPS or localhost.

## Structure

```
netcheck/
├── index.html … vn.html   # one page per language
├── app.js                 # speed-test and UI logic, sharing, language menu
├── style.css              # all styles
├── i18n.js                # dictionaries + t() helper
├── sw.js                  # service worker (offline cache)
├── manifest.webmanifest   # PWA manifest
├── icon.svg / og-image.png
├── speedtest-3mb.bin      # local download payloads (3 / 12 / 30 MB)
├── speedtest-12mb.bin
├── speedtest-30mb.bin
├── netcheck.html          # original single-file build (legacy)
└── README.md
```

## License

MIT
