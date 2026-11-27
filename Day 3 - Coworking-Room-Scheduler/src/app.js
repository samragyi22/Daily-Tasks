const express = require('express');
const requestContext = require('./middleware/requestContext');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const bookingsRouter = require('./routes/bookings');

const app = express();

app.use(requestContext);
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({
    success: true,
    requestId: req.requestId,
    status: 'ok',
  });
});

app.use('/api', bookingsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
