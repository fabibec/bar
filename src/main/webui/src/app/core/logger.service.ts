import { Injectable, isDevMode } from '@angular/core';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  component: string;
  message: string;
  context?: Record<string, unknown>;
  timestamp: string;
}

const REDACTED_KEYS = new Set([
  'token',
  'accesstoken',
  'access_token',
  'idtoken',
  'id_token',
  'refreshtoken',
  'refresh_token',
  'authorization',
  'password',
  'pin',
  'secret',
  'email',
]);

function redactContext(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) {
    return undefined;
  }
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
    } else if (value instanceof Error) {
      safe[key] = value.name;
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

@Injectable({
  providedIn: 'root',
})
export class LoggerService {
  debug(component: string, message: string, context?: Record<string, unknown>): void {
    if (!isDevMode()) {
      return;
    }
    this.emit('debug', component, message, context);
  }

  info(component: string, message: string, context?: Record<string, unknown>): void {
    this.emit('info', component, message, context);
  }

  warn(component: string, message: string, context?: Record<string, unknown>): void {
    this.emit('warn', component, message, context);
  }

  error(component: string, message: string, context?: Record<string, unknown>): void {
    this.emit('error', component, message, context);
  }

  private emit(
    level: LogLevel,
    component: string,
    message: string,
    context?: Record<string, unknown>,
  ): void {
    const entry: LogEntry = {
      level,
      component,
      message,
      context: redactContext(context),
      timestamp: new Date().toISOString(),
    };
    const line = JSON.stringify(entry);
    switch (level) {
      case 'debug':
        console.debug(line);
        break;
      case 'info':
        console.info(line);
        break;
      case 'warn':
        console.warn(line);
        break;
      case 'error':
        console.error(line);
        break;
    }
  }
}
