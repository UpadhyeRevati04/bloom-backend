process.emitWarning = () => {};
require('dotenv').config();
const express = require('express');
const cors    = require('cors');
const helmet  = require('helmet');
const morgan  = require('morgan');

const { getDb }   = require('./database');
const authRoutes  = require('./routes/auth');
const postRoutes  = require('./routes/posts');

const app  = express();
const PORT = process.env.PORT || 5000;

// Init DB on startup
getDb();

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({
  origin: ['https://bloomblogs.netlify.app/', 'http://localhost:3000'],
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(morgan('[:method] :url :status :response-time ms'));

app.use('/api/auth',  authRoutes);
app.use('/api/posts', postRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), db: 'bloom.db' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`\n🌸 Bloom Blog API  →  http://localhost:${PORT}`);
  console.log(`🗄️  Database        →  bloom.db (SQLite)\n`);
});
