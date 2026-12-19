import { DOCUMENT } from '@angular/common';
import { computed, effect, Injectable, inject, signal } from '@angular/core';

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'bar_theme_preference';

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly mediaQuery =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  private readonly _preference = signal<ThemePreference>(this.readStoredPreference());
  private readonly _systemDark = signal<boolean>(this.mediaQuery?.matches ?? false);

  readonly preference = this._preference.asReadonly();
  readonly isDark = computed<boolean>(() => {
    const pref = this._preference();
    return pref === 'dark' || (pref === 'system' && this._systemDark());
  });

  constructor() {
    if (this.mediaQuery) {
      const listener = (event: MediaQueryListEvent) => {
        this._systemDark.set(event.matches);
      };
      this.mediaQuery.addEventListener('change', listener);
    }

    effect(() => {
      const dark = this.isDark();
      this.document.documentElement.classList.toggle('dark', dark);
    });
  }

  setPreference(preference: ThemePreference): void {
    this._preference.set(preference);
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      // Ignore storage quota/privacy mode failures.
    }
  }

  cycle(): void {
    const current = this._preference();
    if (current === 'system') {
      this.setPreference('light');
    } else if (current === 'light') {
      this.setPreference('dark');
    } else {
      this.setPreference('system');
    }
  }

  private readStoredPreference(): ThemePreference {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return isThemePreference(raw) ? raw : 'system';
    } catch {
      return 'system';
    }
  }
}
