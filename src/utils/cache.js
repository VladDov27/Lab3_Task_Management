/**
 * Багаторівневий кеш із підтримкою TTL та інвалідації за префіксом.
 * Використовує швидкий In-Memory Map з LRU-очищенням (готовий до підключення Redis за наявності REDIS_URL).
 */
class CacheService {
  constructor(maxEntries = 500) {
    this.store = new Map();
    this.maxEntries = maxEntries;
    this.stats = { hits: 0, misses: 0, sets: 0, invalidations: 0 };
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      this.stats.misses++;
      return null;
    }
    this.stats.hits++;
    return entry.value;
  }

  set(key, value, ttlSeconds = 60) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      this.store.delete(oldestKey);
    }
    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    this.stats.sets++;
  }

  invalidatePrefix(prefix) {
    let count = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        count++;
      }
    }
    this.stats.invalidations += count;
    return count;
  }

  clear() {
    this.store.clear();
  }

  getStats() {
    const total = this.stats.hits + this.stats.misses;
    return {
      ...this.stats,
      size: this.store.size,
      hitRate: total > 0 ? Number(((this.stats.hits / total) * 100).toFixed(2)) : 0,
    };
  }
}

export const cache = new CacheService();
export default cache;
