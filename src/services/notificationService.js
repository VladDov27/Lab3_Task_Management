import prisma from '../config/prisma.js';
import { backgroundQueue } from './queueService.js';
import { metrics } from '../utils/metrics.js';

let ioInstance = null;

export function bindNotificationSocket(io) {
  ioInstance = io;
}

/**
 * Створення та доставка персоналізованого сповіщення в реальному часі
 */
export async function createNotification({
  userId,
  type = 'SYSTEM',
  priority = 'MEDIUM',
  title,
  message,
  metadata = null,
}) {
  const notification = await prisma.notification.create({
    data: {
      userId,
      type,
      priority,
      title,
      message,
      metadata,
    },
  });

  if (ioInstance) {
    ioInstance.to(`user:${userId}`).emit('notification', notification);
    metrics.ws.eventsEmitted++;
  }

  return notification;
}

/**
 * Групове (batch) створення та розсилка сповіщень усім учасникам проєкту
 */
export async function createBatchNotifications({
  userIds,
  type = 'SYSTEM',
  priority = 'MEDIUM',
  title,
  message,
  metadata = null,
}) {
  const uniqueUserIds = [...new Set(userIds)].filter(Boolean);
  if (uniqueUserIds.length === 0) return [];

  const recordsData = uniqueUserIds.map((userId) => ({
    userId,
    type,
    priority,
    title,
    message,
    metadata,
  }));

  await prisma.notification.createMany({
    data: recordsData,
  });

  const createdNotifications = await prisma.notification.findMany({
    where: {
      userId: { in: uniqueUserIds },
      title,
    },
    orderBy: { id: 'desc' },
    take: uniqueUserIds.length,
  });

  if (ioInstance) {
    for (const notif of createdNotifications) {
      ioInstance.to(`user:${notif.userId}`).emit('notification', notif);
      metrics.ws.eventsEmitted++;
    }
  }

  return createdNotifications;
}

// Реєстрація обробника фонових задач для асинхронної batch-розсилки
backgroundQueue.registerHandler('BATCH_NOTIFICATION', async (payload) => {
  await createBatchNotifications(payload);
});

export function enqueueBatchNotifications(payload) {
  return backgroundQueue.enqueue('BATCH_NOTIFICATION', payload);
}
