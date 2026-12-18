import { defineConfig } from 'cypress';

export default defineConfig({
  e2e: {
    baseUrl: 'http://localhost:5173',
    // Desktop size: below 1024px (Tailwind `lg`) the sidebar becomes a hidden drawer.
    viewportWidth: 1280,
    viewportHeight: 800,
    video: false,
  },
});
