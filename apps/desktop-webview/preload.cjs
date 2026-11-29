const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('ultimateBotDesktop', {
  platform: process.platform,
  isDesktopWebView: true,
});
