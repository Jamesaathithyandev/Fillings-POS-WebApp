import { defineConfig, sessionDrivers } from 'astro/config';
import vercel from '@astrojs/vercel';

export default defineConfig({
  site: 'https://www.fillingscafe.in',
  output: 'server',
  trailingSlash: 'ignore',
  session: {
    driver: sessionDrivers.memory(),
  },
  adapter: vercel({
    imageService: false,
  }),
  build: {
    inlineStylesheets: 'auto',
  },
});
