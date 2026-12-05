import { Router } from 'express';
import prisma from '../config/prisma.js';
import { authenticate } from '../middlewares/authMiddleware.js';

const router = Router();

/**
 * @swagger
 * /api/notifications:
 *   get:
 *     summary: Отримати персональні сповіщення користувача з пагінацією та фільтром непрочитаних
 *     tags: [Notifications]
 */
router.get('/', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
    const skip = (page - 1) * limit;

    const where = { userId: req.user.userId };
    if (req.query.unreadOnly === 'true') {
      where.isRead = false;
    }

    const [total, unreadCount, items] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.user.userId, isRead: false } }),
      prisma.notification.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    res.json({
      data: items,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/notifications/{id}/read:
 *   patch:
 *     summary: Позначити сповіщення прочитаним
 *     tags: [Notifications]
 */
router.patch('/:id/read', authenticate, async (req, res, next) => {
  try {
    const notification = await prisma.notification.updateMany({
      where: {
        id: Number(req.params.id),
        userId: req.user.userId,
      },
      data: { isRead: true },
    });

    if (notification.count === 0) {
      return res.status(404).json({ message: 'Сповіщення не знайдено' });
    }

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/notifications/read-all:
 *   patch:
 *     summary: Позначити всі сповіщення користувача прочитаними
 *     tags: [Notifications]
 */
router.patch('/read-all', authenticate, async (req, res, next) => {
  try {
    const result = await prisma.notification.updateMany({
      where: { userId: req.user.userId, isRead: false },
      data: { isRead: true },
    });
    res.json({ updatedCount: result.count });
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/notifications/{id}:
 *   delete:
 *     summary: Видалити сповіщення
 *     tags: [Notifications]
 */
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const deleted = await prisma.notification.deleteMany({
      where: {
        id: Number(req.params.id),
        userId: req.user.userId,
      },
    });

    if (deleted.count === 0) {
      return res.status(404).json({ message: 'Сповіщення не знайдено' });
    }

    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
