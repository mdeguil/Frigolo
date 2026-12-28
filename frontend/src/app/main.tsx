import '@fontsource/boogaloo/latin-400.css';
import '@fontsource/capriola/latin-400.css';
import '@fontsource/sometype-mono/latin-400.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { refreshAccount } from '@/data/account';
import { App } from './App';

const root = document.getElementById('root');
if (!root) throw new Error('Élément #root introuvable dans index.html');

// La session se vérifie en arrière-plan : au démarrage, puis à chaque retour du réseau.
refreshAccount();
window.addEventListener('online', () => refreshAccount());

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
