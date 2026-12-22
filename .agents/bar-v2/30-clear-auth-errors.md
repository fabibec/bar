# 30-clear-auth-errors: Clear messages for weak passwords and missing passkeys

**TL;DR:** Registration now says exactly which password rules Zitadel enforces, and passkey login for an account without a passkey says how to set one up, instead of "Registrierung fehlgeschlagen" / "Authentifizierungsdienst nicht erreichbar".

## What changed
- `POST /v2/users/human` 4xx with a Zitadel password-policy error ("Password must ..." / "is too short") -> 400 `weak_password` listing the rules from `GET /v2/settings/password/complexity` (e.g. "mindestens 8 Zeichen, Großbuchstaben, Kleinbuchstaben, eine Zahl und ein Sonderzeichen").
- Policy lookup fails -> same code with a generic hint (upper/lower case, numbers, symbols).
- Passkey login start: Zitadel 500 with error id `WEBAU-4G8sw` (user has no passkey) -> 401 `passkey_failed`, the same as an unknown user, with a hint to log in with a password and add a passkey under Konto.
- Test mock now answers like real Zitadel (500 for no credentials, password policy errors with details).

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Unknown user and "no passkey" share one message | Avoids revealing which accounts exist | `passkeyStartFailed()` in `HttpZitadelSessionClient` |
| `WEBAU-4G8sw` means "begin login failed" (seen as "Found no credentials for user" on v4.22.0) | Observed in bar-test Zitadel logs; other begin-login failures also become `passkey_failed` but are logged at INFO with `status=no_credentials` | Zitadel logs, error id |
| Password errors detected by message prefix "Password must" / "Password is too short" | Zitadel's ids differ per rule; the message prefix is stable across them | `PASSWORD_POLICY_MESSAGE` |
| Policy read from the instance default endpoint | Org has no own policy (resourceOwnerType INSTANCE) | add `?ctx.orgId=` if an org policy is introduced |

## Files & tests
- `HttpZitadelSessionClient` - `weak_password` mapping, policy lookup + `describePasswordPolicy`, no-passkey mapping.
- `ZitadelSessionAuthTest` - weak password with policy and with policy endpoint down; realistic mock responses.
- `PasskeyAuthTest` - unknown user / user without passkey get the identical helpful message.
