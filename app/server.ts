import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import next from 'next';
import { closePostgresPool } from './database.js';
import { createApiApp } from './expressApp.js';

const port = 4177;
const host = '127.0.0.1';
const dev = process.argv.includes('--dev') || !existsSync(resolve(process.cwd(), '.next', 'BUILD_ID'));

type NextFactory = (opts: { dev: boolean; hostname: string; port: number }) => ReturnType<typeof next.default>;
const createNextApp =
  (next as unknown as { default?: NextFactory }).default ?? (next as unknown as NextFactory);

async function startServer(): Promise<void> {
  const nextApp = createNextApp({ dev, hostname: host, port });
  const handle = nextApp.getRequestHandler();

  await nextApp.prepare();

  const app = createApiApp();

  app.all('/{*path}', (req, res) => {
    return handle(req, res);
  });

  const server = app.listen(port, host, () => {
    console.log(`Fillings Cafe is available at http://${host}:${port} (${dev ? 'dev' : 'production'})`);
  });

  server.on('error', async (error) => {
    console.error(error.message);
    await closePostgresPool();
    process.exitCode = 1;
  });

  function stop(): void {
    server.close(async () => {
      await closePostgresPool();
    });
  }

  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

startServer().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
