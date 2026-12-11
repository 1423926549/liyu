import http from 'node:http';
import { createDatabase } from './db.ts';
import { createRequestHandler } from './routes.ts';
import { seedInitialData, seedInitialMoments } from './seed.ts';
import { attachWsServer } from './ws.ts';

export interface StartedServer {
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startServer(port = Number(process.env.PORT ?? 3100)): Promise<StartedServer> {
  const { db, paths } = createDatabase();
  if (process.env.SEED_DEMO === '1') {
    seedInitialData(db);
    seedInitialMoments(db);
  }

  let wsHub: ReturnType<typeof attachWsServer>;
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });

  wsHub = attachWsServer(server, db);
  const handler = createRequestHandler(db, paths, wsHub);

  const host = process.env.HOST ?? '0.0.0.0';
  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: async () => {
      await wsHub.close();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      db.close();
    },
  };
}

const isEntryPoint =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));

if (isEntryPoint) {
  startServer()
    .then((srv) => {
      console.log(`[Liyu Server] Listening on ${srv.url} (WS path: /ws)`);
    })
    .catch((err) => {
      console.error('[Liyu Server] Failed to start:', err);
      process.exit(1);
    });
}
