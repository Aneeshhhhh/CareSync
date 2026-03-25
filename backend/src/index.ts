import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

// Load env vars from backend/.env explicitly
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const envPath = resolve(__dirname, '..', '.env');
console.log('📁 Loading .env from:', envPath);
dotenv.config({ path: envPath });

import express from 'express';
import cors from 'cors';
import aiRouter from './routes/ai.js';
import hospitalsRouter from './routes/hospitals.js';
import { testGeminiConnection } from './services/gemini.service.js';

const app = express();
const PORT = Number(process.env.PORT || 5000);

// Middleware
app.use(cors({
  origin: '*', // Allow all for demo simplicity, or use specific Vercel URL
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin'],
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Request logging middleware
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// Test Gemini connection on startup
testGeminiConnection().then((ok) => {
  if (ok) {
    console.log('🧠 CareSync Gemini API connection verified');
  } else {
    console.error('⚠️  Gemini API NOT working - check GEMINI_API_KEY in .env');
  }
});

// Routes
app.use('/api/ai', aiRouter);
app.use('/api/hospitals', hospitalsRouter);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'CareSync Backend',
  });
});

// Error handling middleware
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error:', err);
  res.status(500).json({
    error: 'Internal server error',
    details: process.env.NODE_ENV === 'development' ? err.message : undefined,
  });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    error: 'Not found',
    path: req.path,
  });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🚀 CareSync Backend Server`);
  console.log(`📍 Running on port: ${PORT}`);
  console.log(`🌍 Frontend URL: ${process.env.FRONTEND_URL || 'http://localhost:8080'}`);
  console.log(`📊 Health check: http://localhost:${PORT}/api/health\n`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down gracefully...');
  process.exit(0);
});

