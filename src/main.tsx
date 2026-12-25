import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './ui/style.css';

createRoot(document.getElementById('root')!).render(<App />);
