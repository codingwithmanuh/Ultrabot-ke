import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { initUiTextScale } from './lib/textScale';
import './index.css';

initUiTextScale();
registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(<App />);
