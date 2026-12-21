import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import type { AppConfigDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import { PendingComponent } from './pending';

const PENDING_USER: UserDto = {
  id: 7,
  username: 'neu',
  displayName: 'Neu Ling',
  email: 'neu@example.test',
  avatarColor: '#18181b',
  active: true,
  roles: ['pending'],
  createdAt: '2026-01-01T00:00:00Z',
};

function config(authMode: 'zitadel' | 'dev'): AppConfigDto {
  return {
    authMode,
    zitadelIssuer: '',
    zitadelClientId: '',
    zitadelScope: '',
    barName: 'Die Bar',
  };
}

describe('PendingComponent', () => {
  let fixture: ComponentFixture<PendingComponent>;
  let auth: AuthService;
  let router: Router;

  async function setup(authMode: 'zitadel' | 'dev'): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [PendingComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    auth.setStateForTesting({ config: config(authMode), user: PENDING_USER });
    fixture = TestBed.createComponent(PendingComponent);
    fixture.detectChanges();
  }

  function logoutButton(): HTMLButtonElement {
    const buttons = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'),
    );
    const button = buttons.find((b) => b.textContent?.includes('Abmelden'));
    if (!button) throw new Error('Abmelden button not rendered');
    return button;
  }

  for (const mode of ['zitadel', 'dev'] as const) {
    it(`navigates to /login after logout in ${mode} mode`, async () => {
      await setup(mode);
      const logoutSpy = vi.spyOn(auth, 'logout').mockResolvedValue();
      const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      logoutButton().click();
      await fixture.whenStable();

      expect(logoutSpy).toHaveBeenCalledOnce();
      expect(navigateSpy).toHaveBeenCalledWith('/login');
    });
  }
});
