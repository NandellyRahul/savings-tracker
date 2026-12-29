# Monthly Savings Tracker

An offline-capable desktop Progressive Web App (PWA) for logging daily savings and expenses via a calendar, hosted on GitHub Pages.

## Features
- Calendar-based saving and expense entries with day-level net totals
- Cumulative all-time balance and balance till the selected date
- Required descriptions on expenses and optional notes on savings
- Themes: Auto (Windows), Auto (Day/Night 6 AM–6 PM), Light, Dark, Forest, Midnight, Sunset
- Monthly saving goal progress bar, Compact Mode, search/filter ledger, edit + Undo delete
- Offline caching via Service Worker, JSON backup/restore, and CSV export

## Local Preview
Opening `index.html` via `file://` skips Service Worker registration. To test locally:
`python -m http.server 8000` and open `http://localhost:8000` in Microsoft Edge.
