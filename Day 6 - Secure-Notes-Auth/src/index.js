const app = require('./app');
const config = require('./config');

app.listen(config.port, () => {
  console.log(`Secure Notes API listening on http://localhost:${config.port}`);
});
