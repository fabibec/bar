# 26: Apple-Login entfernt, Abmelden repariert, E-Mail-Login

**TL;DR:** Apple-Login ist raus, "Abmelden" führt im Zitadel-Modus wieder auf /login, und Login per E-Mail funktioniert auch auf Zitadel-Instanzen, die E-Mails nicht als Login-Namen auflösen.

## What changed
- Apple: `ZITADEL_APPLE_IDP_ID`, `appleLoginEnabled` und der Button sind weg; `provider=apple` liefert 400 `invalid_provider`, das Frontend lehnt es ohne Request ab.
- Abmelden (Pending-Seite, App-Shell): navigiert jetzt in jedem Modus nach `/login`, vorher passierte im Zitadel-Modus nichts.
- E-Mail-Login: enthält der Identifier ein `@`, wird per `POST /v2/users` (E-Mail, case-insensitive) der Login-Name gesucht. Nur bei genau einem Treffer wird er verwendet, sonst geht der Identifier unverändert weiter und scheitert als `invalid_credentials`.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Ein Identifier mit `@` ist eine E-Mail | Usernames mit `@` werden bei uns nicht vergeben | Bei so einem Username greift der Fallback (Identifier unverändert) |
| Mehrdeutige E-Mail wählt kein Konto | Sonst könnte ein fremdes Konto angemeldet werden | `findLoginNameByEmail` in `HttpZitadelSessionClient` |
| Alte Clients mit `appleLoginEnabled` stören nicht | Feld wird im DTO-Guard einfach ignoriert | `isAppConfigDto` in `api.models.ts` |

## Files & tests
- Backend: `AppConfig`, `ConfigDTO/Resource`, `ZitadelSessionService`, `ZitadelSessionClient`, `HttpZitadelSessionClient`, Properties, Compose, `.env.example`, Deploy-README.
- Frontend: `api.models.ts`, `auth.service.ts`, `login.ts`, `pending.ts`, `app-shell.component.ts`.
- Tests: E-Mail-Login mit Suche, Username-Login ohne Suche, falsches Passwort per E-Mail -> 401, keine PII in Logs; Apple -> 400; Config ohne `appleLoginEnabled`; Logout-Navigation in beiden Modi (`pending.spec.ts`).
