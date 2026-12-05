import 'dotenv/config';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const connectionString = process.env.DATABASE_URL;

// Налаштування пулу з'єднань PostgreSQL (Рівень 3: оптимізація продуктивності)
const pool = new pg.Pool({
  connectionString,
  max: Number(process.env.DB_POOL_MAX || 10),
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

const adapter = new PrismaPg(pool);

const isDev = process.env.NODE_ENV !== 'production';

const prisma = new PrismaClient({
  adapter,
  log: isDev
    ? [
        { emit: 'event', level: 'query' },
        { emit: 'stdout', level: 'warn' },
        { emit: 'stdout', level: 'error' },
      ]
    : [{ emit: 'stdout', level: 'error' }],
});

// Журнал повільних запитів (> 100 мс) для профілювання та EXPLAIN ANALYZE
if (isDev) {
  prisma.$on('query', (e) => {
    if (e.duration >= 100) {
      console.warn(`[SLOW QUERY ${e.duration}ms]: ${e.query} | params: ${e.params}`);
    }
  });
}

export { pool };
export default prisma;
