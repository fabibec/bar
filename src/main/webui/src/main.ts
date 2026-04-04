import { bootstrapApplication } from '@angular/platform-browser';
import { providePrimeNG } from 'primeng/config';
import Aura from '@primeuix/themes/aura';
import { App } from './app/app';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { routes } from './app/app.routes';
import {
  provideKeycloak,
  createInterceptorCondition,
  IncludeBearerTokenCondition,
  includeBearerTokenInterceptor,
  INCLUDE_BEARER_TOKEN_INTERCEPTOR_CONFIG,
} from 'keycloak-angular';
import { isDevMode } from '@angular/core';
import { provideServiceWorker } from '@angular/service-worker';

const initializeApp = async () => {
  // 1. Fetch config from backend
  let config: any;
  try {
    const response = await fetch('/api/config');
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    config = await response.json();
  } catch (e) {
    console.error(
      'Failed to load configuration from /api/config. Using defaults or crashing...',
      e,
    );
    // Fallback or rethrow
    throw e;
  }

  // 2. Bootstrap application with the new provideKeycloak
  await bootstrapApplication(App, {
    providers: [
      provideRouter(routes),
      provideHttpClient(withInterceptors([includeBearerTokenInterceptor])),

      provideKeycloak({
        config: {
          url: config.url,
          realm: config.realm,
          clientId: config.clientId,
        },
        initOptions: {
          onLoad: 'check-sso',
          silentCheckSsoRedirectUri: window.location.origin + '/silent-check-sso.html',
          pkceMethod: 'S256',
        },
      }),

      {
        provide: INCLUDE_BEARER_TOKEN_INTERCEPTOR_CONFIG,
        useValue: [
          createInterceptorCondition<IncludeBearerTokenCondition>({
            urlPattern: /^(.*)(\/users|\/api\/.*).*$/i,
            bearerPrefix: 'Bearer',
          }),
        ],
      },

      providePrimeNG({
        theme: {
          preset: Aura,
          options: {
            darkModeSelector: '.dark-mode',
          },
        },
      }),
      provideServiceWorker('ngsw-worker.js', {
        enabled: !isDevMode(),
        registrationStrategy: 'registerWhenStable:30000',
      }),
      provideServiceWorker('ngsw-worker.js', {
        enabled: !isDevMode(),
        registrationStrategy: 'registerWhenStable:30000',
      }),
    ],
  });
};

initializeApp().catch((err) => console.error(err));
