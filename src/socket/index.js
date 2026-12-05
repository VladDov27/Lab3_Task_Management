import { Server } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.js';
import prisma from '../config/prisma.js';
import { metrics } from '../utils/metrics.js';
import { bindNotificationSocket } from '../services/notificationService.js';
import { getMissedEvents } from '../services/realtimeEventService.js';

// Трекер активних сокетів користувачів для точного онлайн-статусу (підтримка кількох вкладок)
const onlineUsers = new Map(); // userId -> Set<socketId>

// Простий rate limiter для WebSocket-подій (макс. 30 подій за 10 секунд на сокет)
function createSocketRateLimiter(maxEvents = 30, windowMs = 10000) {
  let timestamps = [];
  return () => {
    const now = Date.now();
    timestamps = timestamps.filter((t) => now - t < windowMs);
    if (timestamps.length >= maxEvents) {
      metrics.ws.rateLimitedCount++;
      return false;
    }
    timestamps.push(now);
    return true;
  };
}

export function getOnlineUserIds() {
  return Array.from(onlineUsers.keys());
}

export function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || 'http://localhost:5173',
      credentials: true,
    },
    pingTimeout: 20000,
    pingInterval: 25000,
  });

  bindNotificationSocket(io);

  // Middleware автентифікації WebSocket через JWT у handshake.auth.token
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      socket.user = verifyAccessToken(token);
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.user.userId;
    const allowEvent = createSocketRateLimiter(30, 10000);

    metrics.ws.activeConnections++;
    metrics.ws.totalConnections++;

    // Особиста кімната користувача для персональних сповіщень
    socket.join(`user:${userId}`);

    // Оновлення онлайн-статусу користувача
    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
      prisma.user
        .update({ where: { id: userId }, data: { isOnline: true, lastSeenAt: new Date() } })
        .catch(() => {});
      io.emit('user:presence', { userId, isOnline: true, onlineUserIds: getOnlineUserIds() });
    }
    onlineUsers.get(userId).add(socket.id);

    // Повертаємо поточний список онлайн-користувачів при підключенні
    socket.emit('presence:sync', { onlineUserIds: getOnlineUserIds() });

    // Приєднання до кімнати проєкту або завдання (наприклад, 'project:7', 'task:15')
    socket.on('room:join', (room, ack) => {
      metrics.ws.eventsReceived++;
      if (!allowEvent()) {
        socket.emit('ws:error', { code: 'RATE_LIMITED', message: 'Забагато подій WebSocket' });
        return ack?.({ ok: false, error: 'rate_limited' });
      }
      if (typeof room !== 'string' || !room.trim()) {
        socket.emit('ws:error', { code: 'INVALID_ROOM', message: 'Некоректна назва кімнати' });
        return ack?.({ ok: false, error: 'invalid_room' });
      }
      socket.join(room);
      ack?.({ ok: true, room });
    });

    // Вихід з кімнати
    socket.on('room:leave', (room, ack) => {
      metrics.ws.eventsReceived++;
      if (!allowEvent()) return;
      if (typeof room === 'string') {
        socket.leave(room);
        ack?.({ ok: true, room });
      }
    });

    // Індикатор набору тексту коментаря у завданні в реальному часі
    socket.on('comment:typing', ({ projectId, taskId, isTyping }) => {
      metrics.ws.eventsReceived++;
      if (!allowEvent()) return;
      if (projectId && taskId) {
        socket.to(`project:${projectId}`).emit('comment:typing', {
          userId,
          taskId,
          isTyping: Boolean(isTyping),
        });
      }
    });

    // Відновлення пропущених подій після повторного підключення (reconnection sync)
    socket.on('events:sync', async ({ room, lastEventId }, ack) => {
      metrics.ws.eventsReceived++;
      if (!allowEvent()) {
        return ack?.({ ok: false, error: 'rate_limited' });
      }
      try {
        const missed = await getMissedEvents(room, lastEventId);
        ack?.({ ok: true, events: missed });
      } catch (err) {
        socket.emit('ws:error', { code: 'SYNC_FAILED', message: err.message });
        ack?.({ ok: false, error: 'sync_failed' });
      }
    });

    // Обробка відключення клієнта
    socket.on('disconnect', () => {
      metrics.ws.activeConnections = Math.max(0, metrics.ws.activeConnections - 1);
      const userSockets = onlineUsers.get(userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          onlineUsers.delete(userId);
          prisma.user
            .update({ where: { id: userId }, data: { isOnline: false, lastSeenAt: new Date() } })
            .catch(() => {});
          io.emit('user:presence', {
            userId,
            isOnline: false,
            lastSeenAt: new Date().toISOString(),
            onlineUserIds: getOnlineUserIds(),
          });
        }
      }
    });
  });

  return io;
}
