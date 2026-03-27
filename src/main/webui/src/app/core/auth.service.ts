import { Injectable, signal, inject, effect } from '@angular/core';
import { KEYCLOAK_EVENT_SIGNAL, KeycloakEventType, typeEventArgs, ReadyArgs } from 'keycloak-angular';
import Keycloak from 'keycloak-js';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private keycloak = inject(Keycloak);
  private keycloakSignal = inject(KEYCLOAK_EVENT_SIGNAL);

  readonly isAuthenticated = signal(false);
  readonly roles = signal<string[]>([]);
  readonly profile = signal<any>(null);
  readonly token = signal<string | undefined>(undefined);

  constructor() {
    effect(async () => {
      const event = this.keycloakSignal();

      if (event.type === KeycloakEventType.Ready) {
        const authenticated = typeEventArgs<ReadyArgs>(event.args);
        this.isAuthenticated.set(authenticated);

        if (authenticated) {
          this.roles.set(this.keycloak.realmAccess?.roles || []);
          this.profile.set(await this.keycloak.loadUserProfile());
          this.token.set(this.keycloak.token);
        } else {
          // Force registration for logged-out users
          this.register();
        }
      }
    });
  }

  login() {
    this.keycloak.login();
  }

  register() {
    this.keycloak.login({
      action: 'register',
      redirectUri: window.location.origin
    });
  }

  logout() {
    this.keycloak.logout({ redirectUri: window.location.origin });
  }

  hasRole(role: string): boolean {
    return this.roles().includes(role);
  }

  async getToken(): Promise<string | undefined> {
    return this.keycloak.token;
  }
}
