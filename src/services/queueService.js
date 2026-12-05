import { EventEmitter } from 'node:events';
import { metrics } from '../utils/metrics.js';

/**
 * Легковагова асинхронна черга фонових задач (Рівень 3) з повторними спробами (retry)
 * та підтримкою пакетної обробки (batch processing).
 */
class BackgroundQueue extends EventEmitter {
  constructor() {
    super();
    this.queue = [];
    this.processing = false;
    this.handlers = new Map();
  }

  registerHandler(jobType, handlerFn) {
    this.handlers.set(jobType, handlerFn);
  }

  enqueue(jobType, payload, options = { retries: 2 }) {
    const job = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: jobType,
      payload,
      retriesLeft: options.retries ?? 2,
      createdAt: new Date().toISOString(),
    };
    this.queue.push(job);
    metrics.queue.pendingJobs = this.queue.length;
    this.processNext();
    return job.id;
  }

  async processNext() {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const job = this.queue.shift();
      metrics.queue.pendingJobs = this.queue.length;
      const handler = this.handlers.get(job.type);

      if (!handler) {
        console.warn(`[Queue] Немає обробника для типу задачі: ${job.type}`);
        continue;
      }

      try {
        await handler(job.payload);
        metrics.queue.processedJobs++;
        this.emit('job:completed', job);
      } catch (err) {
        if (job.retriesLeft > 0) {
          job.retriesLeft--;
          this.queue.push(job);
          metrics.queue.pendingJobs = this.queue.length;
        } else {
          metrics.queue.failedJobs++;
          console.error(`[Queue] Задача ${job.id} (${job.type}) провалилася:`, err.message);
          this.emit('job:failed', { job, error: err });
        }
      }
    }

    this.processing = false;
  }
}

export const backgroundQueue = new BackgroundQueue();
export default backgroundQueue;
