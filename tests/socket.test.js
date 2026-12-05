import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { io as connect } from 'socket.io-client';
import app from '../src/app.js';
import { initSocket } from '../src/socket/index.js';
import { generateAccessToken } from '../src/utils/jwt.js';

const httpServer = createServer(app);
const io = initSocket(httpServer);
app.set('io', io);
httpServer.listen(0);
await once(httpServer, 'listening');

const url = `http://localhost:${httpServer.address().port}`;
const clients = [];

after(() => {
  clients.forEach((c) => c.close());
  io.close();
  httpServer.close();
});

test('підключення без JWT токена відхиляється з помилкою unauthorized', async () => {
  const client = connect(url, { auth: {}, reconnection: false });
  clients.push(client);
  const [error] = await once(client, 'connect_error');
  assert.equal(error.message, 'unauthorized');
});

test('кімнати проєктів та персональні сповіщення працюють ізольовано', async () => {
  const alice = connect(url, { auth: { token: generateAccessToken(101, 'USER') } });
  const bob = connect(url, { auth: { token: generateAccessToken(102, 'USER') } });
  clients.push(alice, bob);

  await Promise.all([once(alice, 'connect'), once(bob, 'connect')]);

  const joinAck = await alice.emitWithAck('room:join', 'project:7');
  assert.equal(joinAck.ok, true);

  // Подію в кімнату project:7 отримує лише Alice
  const got = once(alice, 'task:updated');
  let bobGot = false;
  bob.on('task:updated', () => {
    bobGot = true;
  });

  io.to('project:7').emit('task:updated', { id: 5, status: 'DONE' });
  const [payload] = await got;
  assert.deepEqual(payload, { id: 5, status: 'DONE' });

  // Персональне сповіщення надходить лише Bob у кімнату user:102
  const personal = once(bob, 'notification');
  io.to('user:102').emit('notification', { title: 'Тест', text: 'привіт' });
  const [notifPayload] = await personal;
  assert.equal(notifPayload.text, 'привіт');
  assert.equal(bobGot, false);
});

test('індикатор набору тексту коментаря (comment:typing) транслюється іншим учасникам кімнати', async () => {
  const user1 = connect(url, { auth: { token: generateAccessToken(201, 'USER') } });
  const user2 = connect(url, { auth: { token: generateAccessToken(202, 'USER') } });
  clients.push(user1, user2);

  await Promise.all([once(user1, 'connect'), once(user2, 'connect')]);
  await user1.emitWithAck('room:join', 'project:99');
  await user2.emitWithAck('room:join', 'project:99');

  const typingPromise = once(user2, 'comment:typing');
  user1.emit('comment:typing', { projectId: 99, taskId: 12, isTyping: true });

  const [typingData] = await typingPromise;
  assert.deepEqual(typingData, { userId: 201, taskId: 12, isTyping: true });
});
