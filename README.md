# Ultimate Bot — Smart WhatsApp AI Platform

Multi-tenant WhatsApp AI assistant platform built for **Vercel + PostgreSQL (Neon)** with **zero-config startup** (only `DATABASE_URL` needed), Admin-controlled **OpenRouter & Multi-AI** routing, PDF/Code knowledge training, Topic & Music Persona calibration, Lipwa M-Pesa STK checkout, Telegram-style mobile PWA, Android WebView app, and Desktop WebView app.

---

## 1. Zero-Config Environment Variables

Both the web app and persistent WhatsApp worker need **only 1 environment variable**:

```env
DATABASE_URL=postgresql://...
```

- **Auto-generated secrets:** Encryption keys and internal worker HMAC signing secrets are generated automatically with `crypto.randomBytes(32)` and shared securely through PostgreSQL (`APP_SECRET` / `WHATSAPP_WORKER_SECRET` can still be set to override if desired).
- **Auto-discovered WhatsApp worker:** On any Node server (`npm start` / `npm run dev`), built-in WhatsApp sockets run directly. On Vercel, deploying `/worker` with just `DATABASE_URL` automatically registers its host URL (Railway/Render/Fly/Koyeb) or coordinates via the PostgreSQL worker queue (`WHATSAPP_WORKER_URL` is optional).
- **Zero AI/M-Pesa env vars needed:** OpenRouter models and Lipwa M-Pesa credentials are added directly in the **Admin Dashboard** (sign in with `0746100508`).

---

## 2. Deployment

### Web App & API (Vercel)
1. Push repository to GitHub and import into Vercel (`Build Command: npm run build`, `Output Directory: dist`).
2. Add `DATABASE_URL` (or link Neon Integration).
3. Deploy.

### Persistent WhatsApp Worker (`/worker`)
Deploy `/worker` on Railway, Render, Fly.io, or a VPS with the same `DATABASE_URL`:
```bash
cd worker
npm install
npm run build
npm start
```

---

## 3. Android WebView & Desktop WebView Apps

- **Mobile PWA**: Install directly from Chrome/Safari (`manifest.webmanifest` + service worker + Telegram-style bottom navigation bar).
- **Android WebView App**: Kotlin/Gradle Android project in [`apps/android-webview/`](apps/android-webview/README.md).
- **Desktop WebView App**: Electron wrapper for Windows (`.exe`), macOS (`.dmg`), and Linux (`.AppImage`) in [`apps/desktop-webview/`](apps/desktop-webview/README.md).
