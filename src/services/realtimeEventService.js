import prisma from '../config/prisma.js';
import { metrics } from '../utils/metrics.js';

/**
 * Зберігає подію в історію (таблиця RealtimeEvent) та транслює її в кімнату.
 * Це дозволяє клієнтам після reconnect отримати всі пропущені події за lastEventId.
 */
export async function emitAndStoreEvent(io, room, event, payload) {
  let storedEvent = null;

  try {
    storedEvent = await prisma.realtimeEvent.create({
      data: {
        room,
        event,
        payload,
      },
    });
  } catch (err) {
    // Не блокуємо доставку в реальному часі, якщо БД тимчасово недоступна (наприклад, у unit-тестах)
    console.warn('[RealtimeEvent] Пропущено запис у БД:', err.message);
  }

  const envelope = storedEvent
    ? { eventId: storedEvent.id, ...payload }
    : payload;

  if (io) {
    io.to(room).emit(event, envelope);
    metrics.ws.eventsEmitted++;
  }

  return envelope;
}

/**
 * Повертає всі пропущені події для вказаної кімнати після заданого lastEventId
 */
export async function getMissedEvents(room, lastEventId = 0) {
  return prisma.realtimeEvent.findMany({
    where: {
      room,
      id: { gt: Number(lastEventId) || 0 },
    },
    orderBy: { id: 'asc' },
    take: 100,
  });
}
