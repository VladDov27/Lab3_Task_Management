import { Router } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma.js';
import { authenticate } from '../middlewares/authMiddleware.js';
import { cache } from '../utils/cache.js';
import { createNotification } from '../services/notificationService.js';
import { emitAndStoreEvent } from '../services/realtimeEventService.js';

const router = Router();

const createProjectSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
});

/**
 * @swagger
 * /api/projects:
 *   get:
 *     summary: Отримати список проєктів із пагінацією, Eager Loading та кешуванням
 *     tags: [Projects]
 */
router.get('/', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const cacheKey = `projects:user:${req.user.userId}:p:${page}:l:${limit}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return res.json({ ...cached, fromCache: true });
    }

    const whereClause = {
      OR: [
        { ownerId: req.user.userId },
        { members: { some: { userId: req.user.userId } } },
      ],
    };

    // Оптимізований паралельний запит без N+1 (select + _count)
    const [total, items] = await Promise.all([
      prisma.project.count({ where: whereClause }),
      prisma.project.findMany({
        where: whereClause,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          name: true,
          description: true,
          createdAt: true,
          owner: { select: { id: true, fullName: true, email: true, isOnline: true } },
          members: {
            select: {
              role: true,
              user: { select: { id: true, fullName: true, isOnline: true } },
            },
          },
          _count: { select: { tasks: true } },
        },
      }),
    ]);

    const response = {
      data: items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };

    cache.set(cacheKey, response, 30);
    res.json(response);
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/projects:
 *   post:
 *     summary: Створити новий проєкт
 *     tags: [Projects]
 */
router.post('/', authenticate, async (req, res, next) => {
  try {
    const data = createProjectSchema.parse(req.body);
    const project = await prisma.project.create({
      data: {
        name: data.name,
        description: data.description,
        ownerId: req.user.userId,
        members: {
          create: { userId: req.user.userId, role: 'OWNER' },
        },
      },
      include: {
        owner: { select: { id: true, fullName: true, email: true } },
      },
    });

    cache.invalidatePrefix(`projects:user:${req.user.userId}`);
    res.status(201).json(project);
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/projects/{id}/members:
 *   post:
 *     summary: Додати учасника до проєкту з миттєвим сповіщенням через WebSocket
 *     tags: [Projects]
 */
router.post('/:id/members', authenticate, async (req, res, next) => {
  try {
    const projectId = Number(req.params.id);
    const { userId, role = 'MEMBER' } = req.body;

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return res.status(404).json({ message: 'Проєкт не знайдено' });

    const member = await prisma.projectMember.create({
      data: { projectId, userId: Number(userId), role },
      include: { user: { select: { id: true, fullName: true, email: true, isOnline: true } } },
    });

    cache.invalidatePrefix('projects:');

    const io = req.app.get('io');
    await emitAndStoreEvent(io, `project:${projectId}`, 'project:member_added', {
      projectId,
      member,
    });

    await createNotification({
      userId: Number(userId),
      type: 'PROJECT_INVITE',
      priority: 'HIGH',
      title: 'Запрошення до проєкту',
      message: `Вас додано до проєкту "${project.name}"`,
      metadata: { projectId },
    });

    res.status(201).json(member);
  } catch (err) {
    next(err);
  }
});

export default router;
