# Ultimate Bot — Smart WhatsApp AI Platform

Multi-tenant WhatsApp AI assistant platform built for **Vercel + PostgreSQL (Neon)** + a **Persistent Node.js WhatsApp Worker**, with Admin-controlled **OpenRouter & Multi-AI** routing, PDF/Code knowledge training, Topic & Music Persona calibration, Lipwa M-Pesa STK checkout, Telegram-style mobile PWA, Android WebView app, and Desktop WebView app.

---

## 1. Environment Variables

### Vercel App (`.env.example`)
| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | Yes | Neon / PostgreSQL connection string (`POSTGRES_URL` also works). Tables auto-migrate on boot. |
| `WHATSAPP_WORKER_URL` | Yes (on Vercel) | Public `https://` URL of your persistent `/worker` service (cannot be localhost in production). |
| `APP_SECRET` | Recommended | Shared secret (32+ chars) used to sign internal worker calls and encrypt credentials at rest. Must match `/worker`. |
| `APP_URL` | Optional | Your deployed Vercel URL (`https://your-app.vercel.app`) sent to OpenRouter headers. |

### Persistent WhatsApp Worker (`worker/.env.example`)
| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | Yes | Must point to the exact same Neon / PostgreSQL database as Vercel. |
| `APP_SECRET` | Recommended | Must match `APP_SECRET` set in Vercel. |
| `PORT` | Optional | HTTP listener port (defaults to `4001`; Railway/Render inject `PORT` automatically). |

- OpenRouter, Groq, OpenAI, DeepSeek, and Lipwa M-Pesa keys are configured directly inside the **Admin Dashboard** (sign in with `0746100508`).

---

## 2. Deployment Architecture (Vercel + Persistent Worker)

Because Vercel serverless functions terminate after responding and cannot hold permanent WhatsApp WebSockets:
1. **Vercel** serves the React UI and `/api/*` endpoints (`Build Command: npm run build`, `Output Directory: dist`).
2. **`/worker`** runs persistently on **Railway, Render, Fly.io, or a VPS**, holding Baileys multi-user WhatsApp Web sockets, restoring authenticated sessions on restart, and generating OpenRouter AI replies asynchronously.

### Deploy the Persistent Worker (`/worker`)
```bash
cd worker
npm install
npm run build
npm start
```
Then set `WHATSAPP_WORKER_URL=https://your-worker-host.example.com` in Vercel (or save it in **Admin Dashboard → Engine Settings**).

### Local Development (Single Persistent Node Process)
When running locally with `npm run dev` (`tsx server.ts`), the server is already a persistent Node.js process, so if `WHATSAPP_WORKER_URL` is omitted it automatically uses the built-in persistent Baileys engine.

---

## 3. Android WebView & Desktop WebView Apps

- **Mobile PWA**: Install directly from Chrome/Safari (`manifest.webmanifest` + service worker + Telegram-style bottom navigation bar).
- **Android WebView App**: Full Kotlin/Gradle Android project in [`apps/android-webview/`](apps/android-webview/README.md) with DOM storage offline autosave, file upload support, and native WhatsApp link handoff.
- **Desktop WebView App**: Full Electron wrapper for Windows (`.exe`), macOS (`.dmg`), and Linux (`.AppImage`) in [`apps/desktop-webview/`](apps/desktop-webview/README.md).
