# 27: Passkey-Login (Face ID / Fingerabdruck)

**TL;DR:** Nutzer können auf der Konto-Seite Passkeys einrichten und sich auf der Login-Seite damit ohne Passwort anmelden. Zitadel speichert und prüft die Passkeys über die Session API v2.

## What changed
- Login: "Mit Face ID / Fingerabdruck" nimmt den Benutzernamen oder die E-Mail aus dem Feld. `POST /api/auth/passkey/login/start` legt eine Zitadel-Session an, die nur den User-Check und eine WebAuthn-Challenge enthält (User Verification = required, 5 min). `.../finish` prüft die Assertion und setzt `BAR_SESSION`.
- Die ausstehende Session liegt in `BAR_PASSKEY` (HttpOnly, SameSite=Strict, Path `/api/auth/passkey/login`, 5 min). JS bekommt nur die Challenge.
- Konto-Seite: Karte "Face ID & Fingerabdruck" mit Auflisten, Hinzufügen (optionaler Name) und Entfernen (`/api/auth/passkeys`, eingeloggt, CSRF).
- `/api/config` liefert `passkeyLoginEnabled`. Der Button erscheint nur, wenn das Flag gesetzt ist und der Browser WebAuthn kann.
- Credentials vom Browser werden gegen eine Whitelist geparst: nur bekannte Felder, nur base64url, Längenlimits, `id == rawId`. Alles andere ergibt 400 `invalid_credential`, bevor Zitadel aufgerufen wird.

## Diagram
```mermaid
sequenceDiagram
  Browser->>Backend: login/start {identifier}
  Backend->>Zitadel: POST /v2/sessions (user + webAuthN challenge)
  Backend-->>Browser: publicKey options + BAR_PASSKEY cookie
  Browser->>Browser: navigator.credentials.get (Face ID)
  Browser->>Backend: login/finish {credential} + cookie
  Backend->>Zitadel: PATCH /v2/sessions/{id} (assertion)
  Backend-->>Browser: user + BAR_SESSION
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| RP-Domain = Host aus `APP_PUBLIC_URL`, nur https oder localhost | WebAuthn braucht einen sicheren Kontext und einen Hostnamen | `Passkeys.rpDomain` |
| Login braucht die Eingabe eines Identifiers | Zitadels Session API braucht vor der Challenge einen User-Check | Feld wird mit dem zuletzt per Passkey genutzten Identifier vorbelegt (`localStorage`) |
| Fehlgeschlagener Finish beendet die ausstehende Session nicht | Sie hat keinen verifizierten Faktor und läuft nach 5 min ab. Ein Abbruch würde bei Doppelklick die frisch verifizierte Session beenden | `finishPasskeyLogin` |
| Unbekannter User und User ohne Passkey liefern denselben Fehler `passkey_failed` | Keine Account-Enumeration | Mock und Zitadel geben 4xx zurück |
| Start und Finish teilen sich das Rate-Limit (20 / 5 min pro IP) | Gleiche Schwelle wie beim Passwort-Login | `RATE_LIMIT_MAX_ATTEMPTS` |
| Explizite CSRF-Prüfung an Start und Finish | Der Mechanismus prüft CSRF nur, wenn ein Session-Cookie gesetzt ist | `AuthResource.requireCsrf` |
| Zitadel lehnt die Domain ab, wenn sie keine Trusted Domain ist | Das Verhalten für eigene Login-UIs ist nicht eindeutig dokumentiert | Auf `bar-test` registrieren. Bei `passkey_registration_failed` die Trusted Domain eintragen |

## Files & tests
- Backend: `Passkeys` (Parser, RP-Domain), `PasskeyService`, `PasskeyResource`, `AuthResource` (Login-Endpunkte, Cookie), `ZitadelSessionService` (Start/Finish, gemeinsames `establishSession`), `ZitadelSessionClient`/`HttpZitadelSessionClient` (6 neue Zitadel-Aufrufe), `ConfigDTO/Resource`.
- Frontend: `core/webauthn.ts` (base64url, Optionen, Serialisierung), `core/passkey.service.ts`, `AuthService.loginWithPasskey`, Login-Button, `features/account/passkeys.ts`.
- Tests: `PasskeyAuthTest` (12 Tests: E2E gegen den Mock, Whitelist, falsche Signatur, Replay, deaktivierter User, manipulierte Cookies, 9 böswillige Payloads, Rate-Limit, CSRF, fremder Passkey, keine Secrets in Logs). `PasskeysTest` (Parser, RP-Domain, jqwik-Property). Frontend-Specs für WebAuthn-Helfer, Login-Flow, Button und Verwaltung.

## Open questions
- Bestehender Bug, nicht behoben: Das Frontend (`isApiErrorDto`) erwartet `{code,message}`, das Backend sendet aber `{error:{code,message}}`. Backend-Fehlermeldungen kommen deshalb nie an, es greifen immer Fallback-Texte.
