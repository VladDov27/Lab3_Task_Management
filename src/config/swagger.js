import swaggerJsdoc from 'swagger-jsdoc';

const options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Task Management API (Lab 3 — Real-Time & Optimization)',
      version: '3.0.0',
      description:
        'REST API + Socket.io WebSocket сервер для системи управління завданнями команд розробників (гр. ІПЗ-41).',
    },
    servers: [
      {
        url: 'http://localhost:3000',
        description: 'Локальний сервер розробки',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [{ bearerAuth: [] }],
  },
  apis: ['./src/routes/*.js'],
};

export const swaggerSpec = swaggerJsdoc(options);
