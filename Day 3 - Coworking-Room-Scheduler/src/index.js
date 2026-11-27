const app = require('./app');

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Coworking Room Scheduler API listening on http://localhost:${PORT}`);
});
