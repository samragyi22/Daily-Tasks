const { createApp } = require('./app');
const { createCacheClient } = require('./cache');
const { createTicketStore } = require('./store');

async function start() {
  const port = Number(process.env.PORT) || 3000;
  const store = createTicketStore();
  const cache = await createCacheClient();
  const app = createApp({ store, cache });

  app.listen(port, () => {
    console.log(
      `Support Desk API listening on http://localhost:${port} (Redis: ${
        cache.isAvailable() ? 'connected' : 'bypass mode'
      })`
    );
  });
}

start();
