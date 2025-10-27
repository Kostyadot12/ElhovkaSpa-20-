import NodeCache from "node-cache";

// Cache TTL values in seconds
const CACHE_TTL = {
  BOOKINGS: 60,        // 1 minute for bookings (frequently updated)
  STATS: 120,          // 2 minutes for statistics
  STAFF: 3600,         // 1 hour for staff (rarely changes)
  SERVICES: 3600,      // 1 hour for services (rarely changes)
};

class CacheService {
  private cache: NodeCache;

  constructor() {
    // Create cache with default TTL of 5 minutes and check period of 10 seconds
    this.cache = new NodeCache({
      stdTTL: 300,
      checkperiod: 10,
      useClones: false, // Don't clone objects for better performance
    });

    // Log cache statistics periodically
    setInterval(() => {
      const stats = this.cache.getStats();
      console.log(`[Cache] Keys: ${stats.keys}, Hits: ${stats.hits}, Misses: ${stats.misses}`);
    }, 300000); // Every 5 minutes
  }

  // Generic get/set methods
  get<T>(key: string): T | undefined {
    return this.cache.get<T>(key);
  }

  set<T>(key: string, value: T, ttl?: number): boolean {
    return this.cache.set(key, value, ttl || 0);
  }

  del(key: string): number {
    return this.cache.del(key);
  }

  // Invalidate all cache entries matching a pattern
  invalidatePattern(pattern: string): void {
    const keys = this.cache.keys();
    const matchingKeys = keys.filter(key => key.includes(pattern));
    if (matchingKeys.length > 0) {
      this.cache.del(matchingKeys);
      console.log(`[Cache] Invalidated ${matchingKeys.length} keys matching pattern: ${pattern}`);
    }
  }

  // Specific cache methods for YClients data
  getBookings(cacheKey: string) {
    return this.get(cacheKey);
  }

  setBookings(cacheKey: string, data: any) {
    return this.set(cacheKey, data, CACHE_TTL.BOOKINGS);
  }

  getStats() {
    return this.get("stats");
  }

  setStats(data: any) {
    return this.set("stats", data, CACHE_TTL.STATS);
  }

  getStaff() {
    return this.get("staff");
  }

  setStaff(data: any) {
    return this.set("staff", data, CACHE_TTL.STAFF);
  }

  getServices() {
    return this.get("services");
  }

  setServices(data: any) {
    return this.set("services", data, CACHE_TTL.SERVICES);
  }

  // Invalidate specific data types
  invalidateBookings() {
    this.invalidatePattern("bookings:");
    this.del("stats"); // Stats depend on bookings
  }

  invalidateStaff() {
    this.del("staff");
  }

  invalidateServices() {
    this.del("services");
  }

  // Clear all cache
  flush() {
    this.cache.flushAll();
    console.log("[Cache] All cache cleared");
  }

  // Get cache statistics
  getStatistics() {
    return this.cache.getStats();
  }
}

export const cacheService = new CacheService();
export { CACHE_TTL };
