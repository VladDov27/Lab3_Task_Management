# Документація WebSocket API (Socket.io v4)

## 1. Підключення та автентифікація
* **URL підключення:** `ws://localhost:3000` (або `wss://<your-service>.onrender.com` у продакшені)
* **Бібліотека клієнта:** `socket.io-client` (`^4.8.1`)
* **Автентифікація:** JWT Access Token передається під час рукостискання у полі `auth.token`.

```javascript
import { io } from 'socket.io-client';

const socket = io('http://localhost:3000', {
  auth: {
    token: accessToken,
  },
  reconnection: true,
  reconnectionAttempts: 10,
  reconnectionDelay: 1000,
});

// Оновлення токена при закінченні терміну дії
socket.on('connect_error', async (err) => {
  if (err.message === 'unauthorized') {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const { accessToken: newToken } = await res.json();
    socket.auth.token = newToken;
    socket.connect();
  }
});
```

## 2. Події від клієнта до сервера (Client -> Server)

| Подія | Payload | Відповідь (Ack) | Опис |
| :--- | :--- | :--- | :--- |
| `room:join` | `"project:7"` (string) | `{ ok: true, room: "project:7" }` | Підписка клієнта на оновлення конкретного проєкту |
| `room:leave` | `"project:7"` (string) | `{ ok: true, room: "project:7" }` | Відписка від кімнати проєкту |
| `comment:typing` | `{ projectId: 7, taskId: 15, isTyping: true }` | — | Сповіщення інших учасників кімнати про набір коментаря |
| `events:sync` | `{ room: "project:7", lastEventId: 42 }` | `{ ok: true, events: [...] }` | Запит пропущених подій після відновлення з'єднання |

## 3. Події від сервера до клієнта (Server -> Client)

| Подія | Кімната | Payload | Опис |
| :--- | :--- | :--- | :--- |
| `presence:sync` | Особиста (`socket`) | `{ onlineUserIds: [1, 4] }` | Початковий список ID користувачів онлайн |
| `user:presence` | Global (`io.emit`) | `{ userId: 4, isOnline: true, onlineUserIds: [...] }` | Зміна онлайн-статусу користувача при підключенні/відключенні |
| `task:created` | `project:{id}` | `{ eventId, id, title, status, priority, ... }` | Створення нового завдання в проєкті |
| `task:updated` | `project:{id}` | `{ eventId, id, title, status, priority, ... }` | Зміна статусу, пріоритету або виконавця завдання |
| `comment:created` | `project:{id}` | `{ eventId, taskId, comment: { id, content, author } }` | Додавання нового коментаря до завдання |
| `project:member_added` | `project:{id}` | `{ eventId, projectId, member }` | Додавання нового учасника в команду проєкту |
| `notification` | `user:{userId}` | `{ id, type, priority, title, message, isRead }` | Персональне сповіщення для конкретного користувача |
| `ws:error` | Особиста (`socket`) | `{ code: "RATE_LIMITED", message: "..." }` | Повідомлення про помилку валідації або перевищення ліміту подій |

## 4. Обмеження частоти (Rate Limiting) та масштабування
* На кожне з'єднання діє обмеження: **не більше 30 вхідних подій за 10 секунд**. При перевищенні надсилається `ws:error` з кодом `RATE_LIMITED`.
* Для горизонтального масштабування на кількох інстансах передбачено інтеграцію `@socket.io/redis-adapter` через змінну середовища `REDIS_URL`.
