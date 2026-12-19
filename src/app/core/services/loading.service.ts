import { Injectable, computed, signal } from '@angular/core';

/**
 * Tracks in-flight database work for the global loader, which only covers the first load:
 * it stays up until the initial database work has settled, then never shows again.
 */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private pending = signal(0);
  private initialLoadDone = signal(false);
  readonly isLoading = computed(() => !this.initialLoadDone());

  async track<T>(work: () => Promise<T>): Promise<T> {
    this.pending.update((n) => n + 1);
    try {
      return await work();
    } finally {
      this.pending.update((n) => n - 1);
      this.settleInitialLoad();
    }
  }

  // Wait a macrotask so follow-up queries chained right after a finished one keep the loader up.
  private settleInitialLoad(): void {
    if (this.initialLoadDone() || this.pending() > 0) return;
    setTimeout(() => {
      if (this.pending() === 0) this.initialLoadDone.set(true);
    });
  }
}
