import { Injectable, signal, effect } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  // 1. The Signal holding our state
  isDarkMode = signal<boolean>(false);

  constructor() {
    // 2. Read from local storage OR system preference on startup
    const storedTheme = localStorage.getItem('theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;

    if (storedTheme === 'dark' || (!storedTheme && prefersDark)) {
      this.isDarkMode.set(true);
    }

    // 3. The Magic: This effect runs automatically whenever `isDarkMode` changes!
    effect(() => {
      if (this.isDarkMode()) {
        document.documentElement.classList.add('dark-mode');
        localStorage.setItem('theme', 'dark');
      } else {
        document.documentElement.classList.remove('dark-mode');
        localStorage.setItem('theme', 'light');
      }
    });
  }

  // 4. Expose a simple toggle function
  toggleTheme() {
    this.isDarkMode.update(val => !val);
  }
}
