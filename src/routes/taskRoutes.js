import { Router } from 'express';
import { z } from 'zod';
import prisma from '../config/prisma.js';
import { authenticate } from '../middlewares/authMiddleware.js';
import { cache } from '../utils/cache.js';
import { createNotification, enqueueBatchNotifications } from '../services/notificationService.js';
import { emitAndStoreEvent } from '../services/realtimeEventService.js';

const router = Router();

const createTaskSchema = z.object({
  title: z.string().min(2).max(200),
  description: z.string().max(2000).optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  projectId: z.number().int().positive(),
  assigneeId: z.number().int().positive().nullable().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(['TODO', 'IN_PROGRESS', 'REVIEW', 'DONE']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
  assigneeId: z.number().int().positive().nullable().optional(),
});

/**
 * @swagger
 * /api/tasks:
 *   get:
 *     summary: Отримати список завдань з пагінацією, фільтрацією та усуненням N+1
 *     tags: [Tasks]
 */
router.get('/', authenticate, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const where = {};
    if (req.query.projectId) where.projectId = Number(req.query.projectId);
    if (req.query.status) where.status = req.query.status;
    if (req.query.priority) where.priority = req.query.priority;

    const [total, tasks] = await Promise.all([
      prisma.task.count({ where }),
      prisma.task.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          priority: true,
          projectId: true,
          createdAt: true,
          updatedAt: true,
          creator: { select: { id: true, fullName: true } },
          assignee: { select: { id: true, fullName: true, isOnline: true } },
          _count: { select: { comments: true } },
        },
      }),
    ]);

    res.json({
      data: tasks,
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
 * /api/tasks:
 *   post:
 *     summary: Створити завдання та розіслати оновлення у кімнату проєкту в реальному часі
 *     tags: [Tasks]
 */
router.post('/', authenticate, async (req, res, next) => {
  try {
    const data = createTaskSchema.parse(req.body);

    const task = await prisma.task.create({
      data: {
        ...data,
        creatorId: req.user.userId,
      },
      include: {
        creator: { select: { id: true, fullName: true } },
        assignee: { select: { id: true, fullName: true, isOnline: true } },
      },
    });

    cache.invalidatePrefix('projects:');

    const io = req.app.get('io');
    await emitAndStoreEvent(io, `project:${task.projectId}`, 'task:created', task);

    if (task.assigneeId && task.assigneeId !== req.user.userId) {
      await createNotification({
        userId: task.assigneeId,
        type: 'TASK_ASSIGNED',
        priority: task.priority,
        title: 'Нове призначене завдання',
        message: `Вам призначено завдання "${task.title}"`,
        metadata: { taskId: task.id, projectId: task.projectId },
      });
    }

    res.status(201).json(task);
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/tasks/{id}:
 *   patch:
 *     summary: Оновити статус/дані завдання з миттєвою синхронізацією у кімнаті проєкту
 *     tags: [Tasks]
 */
router.patch('/:id', authenticate, async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const data = updateTaskSchema.parse(req.body);

    const task = await prisma.task.update({
      where: { id: taskId },
      data,
      include: {
        creator: { select: { id: true, fullName: true } },
        assignee: { select: { id: true, fullName: true, isOnline: true } },
      },
    });

    const io = req.app.get('io');
    await emitAndStoreEvent(io, `project:${task.projectId}`, 'task:updated', task);

    // Пакетне (batch) фонове сповіщення учасникам проєкту при зміні статусу завдання
    if (data.status) {
      const members = await prisma.projectMember.findMany({
        where: { projectId: task.projectId },
        select: { userId: true },
      });
      const recipients = members
        .map((m) => m.userId)
        .filter((id) => id !== req.user.userId);

      if (recipients.length > 0) {
        enqueueBatchNotifications({
          userIds: recipients,
          type: 'TASK_UPDATED',
          priority: task.priority,
          title: 'Змінено статус завдання',
          message: `Завдання "${task.title}" переведено у статус ${task.status}`,
          metadata: { taskId: task.id, projectId: task.projectId, status: task.status },
        });
      }
    }

    res.json(task);
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /api/tasks/{id}/comments:
 *   post:
 *     summary: Додати коментар до завдання з миттєвою розсилкою у WebSocket
 *     tags: [Tasks]
 */
router.post('/:id/comments', authenticate, async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const { content } = z.object({ content: z.string().min(1).max(2000) }).parse(req.body);

    const task = await prisma.task.findUnique({ where: { id: taskId } });
    if (!task) return res.status(404).json({ message: 'Завдання не знайдено' });

    const comment = await prisma.comment.create({
      data: {
        content,
        taskId,
        authorId: req.user.userId,
      },
      include: {
        author: { select: { id: true, fullName: true } },
      },
    });

    const io = req.app.get('io');
    await emitAndStoreEvent(io, `project:${task.projectId}`, 'comment:created', {
      taskId,
      comment,
    });

    if (task.assigneeId && task.assigneeId !== req.user.userId) {
      await createNotification({
        userId: task.assigneeId,
        type: 'COMMENT_ADDED',
        priority: 'MEDIUM',
        title: 'Новий коментар до завдання',
        message: `${comment.author.fullName} прокоментував(ла) "${task.title}"`,
        metadata: { taskId, commentId: comment.id },
      });
    }

    res.status(201).json(comment);
  } catch (err) {
    next(err);
  }
});

export default router;
