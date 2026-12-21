import { buildApp } from './app.js';
import { config } from './config.js';
import { startOverdueNotifier } from './jobs/overdue-notifier.js';

const app = await buildApp();
let stopJob: (() => void) | null = null;

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    stopJob?.();
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
  if (config.PUSH_JOB_ENABLED) stopJob = startOverdueNotifier(app.log);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
