export function errorHandler(err, req, res, _next) {
  console.error(`[ERROR] ${req.method} ${req.originalUrl}:`, err);

  if (err.name === 'ZodError') {
    return res.status(400).json({
      message: 'Помилка валідації вхідних даних',
      errors: err.errors,
    });
  }

  if (err.code === 'P2002') {
    return res.status(409).json({
      message: 'Запис із такими унікальними даними вже існує',
    });
  }

  if (err.code === 'P2025') {
    return res.status(404).json({
      message: 'Запитуваний ресурс не знайдено',
    });
  }

  const status = err.statusCode || 500;
  res.status(status).json({
    message: err.message || 'Внутрішня помилка сервера',
  });
}
