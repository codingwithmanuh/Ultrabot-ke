# Ultimate Bot — Desktop WebView App

Standalone Electron Desktop WebView wrapper for Windows, macOS, and Linux with persistent session storage, offline fallback, and native WhatsApp/external link routing.

## Quick Start

```bash
cd apps/desktop-webview
npm install
ULTIMATE_BOT_URL=https://your-app.vercel.app npm start
```

## Build Installers

- Windows (`.exe`): `npm run dist:win`
- macOS (`.dmg`): `npm run dist:mac`
- Linux (`.AppImage`): `npm run dist:linux`
