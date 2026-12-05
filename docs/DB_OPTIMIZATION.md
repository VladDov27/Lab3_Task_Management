# Оптимізація бази даних PostgreSQL та Prisma 7

## 1. Індексування (`prisma/schema.prisma`)
Для усунення послідовного сканування таблиць (`Seq Scan`) при фільтрації завдань за проєктом, статусом і виконавцем додано композитні B-tree індекси:
* `@@index([projectId, status])` у моделі `Task` — прискорює вибірку колонок Kanban-дошки.
* `@@index([projectId, priority])` у моделі `Task` — прискорює фільтрацію за пріоритетом.
* `@@index([assigneeId, status])` у моделі `Task` — прискорює отримання активних завдань конкретного розробника.
* `@@index([userId, isRead, createdAt])` у моделі `Notification` — прискорює підрахунок і вибірку непрочитаних сповіщень.
* `@@index([room, id])` у моделі `RealtimeEvent` — миттєвий пошук пропущених подій після `reconnect`.

### Приклад перевірки через `EXPLAIN ANALYZE`
```sql
EXPLAIN ANALYZE
SELECT id, title, status, priority, "createdAt"
FROM "Task"
WHERE "projectId" = 1 AND "status" = 'IN_PROGRESS'
ORDER BY "createdAt" DESC
LIMIT 10;
```
* **До індексування:** `Seq Scan on "Task"` (перебір усіх рядків таблиці).
* **Після створення індексу `Task_projectId_status_idx`:** `Index Scan using "Task_projectId_status_idx" on "Task"`.

## 2. Усунення проблеми N+1 та пагінація
* Усі спискові ендпоінти (`GET /api/projects`, `GET /api/tasks`, `GET /api/notifications`) використовують курсорну/сторінкову пагінацію (`skip`, `take`) та паралельне виконання `prisma.$transaction` / `Promise.all([count, findMany])`.
* Замість окремих запитів для підрахунку пов'язаних записів використовується агрегація `_count: { select: { tasks: true, comments: true } }` та вибірковий `select` лише потрібних полів.

## 3. Кешування та пул з'єднань
* Реалізовано `CacheService` із TTL (30 секунд для списку проєктів користувача) та автоматичною інвалідацією префікса `projects:` при створенні проєкту, додаванні учасника або створенні завдання.
* У `src/config/prisma.js` налаштовано `pg.Pool` з обмеженням `max: 10`, `idleTimeoutMillis: 30000` та логуванням повільних запитів (`duration >= 100ms`).
