import { defineConfig } from 'vite';

/** Two pages: the game, and the admin page of an always-on server. */
export default defineConfig({ build: { rolldownOptions: { input: ['index.html', 'admin.html'] } } });
