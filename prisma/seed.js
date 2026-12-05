import 'dotenv/config';
import bcrypt from 'bcryptjs';
import prisma from '../src/config/prisma.js';

async function main() {
  console.log('Заповнення бази даних тестовими даними для Lab 3...');

  const passwordHash = await bcrypt.hash('Password123!', 10);

  const admin = await prisma.user.upsert({
    where: { email: 'vladdov2711@gmail.com' },
    update: {},
    create: {
      email: 'vladdov2711@gmail.com',
      passwordHash,
      fullName: 'Довгополюк Владислав Віталійович (ІПЗ-41)',
      role: 'ADMIN',
    },
  });

  const devUser = await prisma.user.upsert({
    where: { email: 'dev@example.com' },
    update: {},
    create: {
      email: 'dev@example.com',
      passwordHash,
      fullName: 'Коваленко Олександр',
      role: 'USER',
    },
  });

  const project = await prisma.project.create({
    data: {
      name: 'Система управління завданнями для команд розробників',
      description: 'Курсовий та лабораторний проєкт (гр. ІПЗ-41)',
      ownerId: admin.id,
      members: {
        create: [
          { userId: admin.id, role: 'OWNER' },
          { userId: devUser.id, role: 'DEVELOPER' },
        ],
      },
    },
  });

  await prisma.task.createMany({
    data: [
      {
        title: 'Інтегрувати Socket.io та JWT-автентифікацію WebSocket',
        description: 'Реалізувати кімнати проєктів, онлайн-статуси та відновлення подій',
        status: 'DONE',
        priority: 'HIGH',
        projectId: project.id,
        creatorId: admin.id,
        assigneeId: admin.id,
      },
      {
        title: 'Оптимізувати SQL-запити та додати композитні індекси',
        description: 'Перевірити EXPLAIN ANALYZE та налаштувати кешування з інвалідацією',
        status: 'IN_PROGRESS',
        priority: 'CRITICAL',
        projectId: project.id,
        creatorId: admin.id,
        assigneeId: devUser.id,
      },
    ],
  });

  console.log('Seed успішно виконано!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
