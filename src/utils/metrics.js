/**
 * Збір метрик HTTP, WebSocket та фонової черги завдань для моніторингу (Рівень 3).
 */
export const metrics = {
  startedAt: new Date().toISOString(),
  http: {
    totalRequests: 0,
    errorsCount: 0,
    avgResponseTimeMs: 0,
    _totalDurationMs: 0,
  },
  ws: {
    activeConnections: 0,
    totalConnections: 0,
    eventsEmitted: 0,
    eventsReceived: 0,
    rateLimitedCount: 0,
  },
  queue: {
    processedJobs: 0,
    failedJobs: 0,
    pendingJobs: 0,
  },
};

export function metricsMiddleware(req, res, next) {
  const start = performance.now();
  metrics.http.totalRequests++;

  res.on('finish', () => {
    const duration = performance.now() - start;
    metrics.http._totalDurationMs += duration;
    metrics.http.avgResponseTimeMs = Number(
      (metrics.http._totalDurationMs / metrics.http.totalRequests).toFixed(2)
    );
    if (res.statusCode >= 500) {
      metrics.http.errorsCount++;
    }
  });

  next();
}
