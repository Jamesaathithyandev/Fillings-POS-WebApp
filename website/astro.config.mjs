import { defineConfig, sessionDrivers } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  site: 'https://fillings.in',
  output: 'server',
  trailingSlash: 'ignore',
  session: {
    driver: sessionDrivers.memory(),
  },
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  build: {
    inlineStylesheets: 'auto',
  },
});
