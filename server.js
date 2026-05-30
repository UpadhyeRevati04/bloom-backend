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

// CORS — must be FIRST before everything else
app.use(cors({
  origin: '*',
  methods: ['GET','POST','PUT','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
  credentials: false
}));
app.options('*', cors()); // handle preflight for all routes

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(express.json({ limit: '10mb' }));
app.use(morgan('[:method] :url :status :response-time ms'));

getDb();

app.use('/api/auth',  authRoutes);
app.use('/api/posts', postRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`🌸 Bloom API → http://localhost:${PORT}`);
});