import 'dotenv/config';
import { createServer } from 'node:http';
import app from './app.js';
import { initSocket } from './socket/index.js';
import prisma, { pool } from './config/prisma.js';

const PORT = process.env.PORT || 3000;

const httpServer = createServer(app);
const io = initSocket(httpServer);

// Зберігаємо екземпляр io в app для доступу з контролерів: req.app.get('io')
app.set('io', io);

httpServer.listen(PORT, () => {
  console.log(`Сервер запущено на порту ${PORT}`);
  console.log(`Документація REST API: http://localhost:${PORT}/api-docs`);
  console.log(`Health-check: http://localhost:${PORT}/health`);
});

// Коректне завершення роботи (Graceful Shutdown) для продакшену
async function gracefulShutdown(signal) {
  console.log(`\nОтримано сигнал ${signal}. Завершення роботи сервера...`);
  io.close();
  httpServer.close(async () => {
    await prisma.$disconnect();
    await pool.end();
    console.log('З’єднання з БД та HTTP-сервер закрито.');
    process.exit(0);
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
