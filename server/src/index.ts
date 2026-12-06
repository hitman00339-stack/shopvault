import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import authRoutes from './routes/auth';
import brandsRouter from './routes/brands';
import productRoutes from './routes/products';
import orderRoutes from './routes/orders';
import userRoutes from './routes/users';
import { seedIfEmpty } from './seed';

const app = express();
const PORT = Number(process.env.PORT || 5000);

const uploadsDir = path.resolve(__dirname, '..', 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

app.use(
  cors({
    origin: ['http://localhost:5173', 'https://shopvault-two.vercel.app'],
    credentials: true,
  }),
);
app.use(express.json({ limit: '5mb' }));
app.use('/uploads', express.static(uploadsDir));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'shapvault-api' });
});

app.use('/api/auth', authRoutes);
app.use('/api/brands', brandsRouter);
app.use((req, _res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});
app.use('/api/products', productRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/users', userRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

async function start() {
  try {
    await seedIfEmpty();
    app.listen(PORT, () => {
      console.log(`ShapVault API listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
