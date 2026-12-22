# 29-passkey-one-tap: One-tap passkey login on known devices

**TL;DR:** If this device already set up or used a passkey, the login page shows a single "Mit Face ID / Fingerabdruck anmelden" button for that account instead of the form, so there's nothing to type.

## What changed
- Login tab: remembered identifier + passkeys available -> quick view (big button, "als <identifier>", link "Anderer Account oder Passwort").
- The link switches to the normal form, prefilled with the remembered identifier.
- A failed passkey login keeps the quick view and shows the error above it.
- No identifier remembered, or passkeys unavailable (server flag off / no WebAuthn) -> unchanged form.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Typing the identifier once per device is unavoidable | Zitadel's session WebAuthN challenge needs a known user (`internal/command/session_webauhtn.go`); no discoverable-credential login | Re-check if Zitadel adds usernameless passkey sessions |
| Identifier is remembered on passkey registration and on successful passkey login (existing behaviour) | Covers "set up on phone, log in next time" | `bar_passkey_identifier` in localStorage |
| Only the identifier is stored locally, no secret | Same as before; it's what the user typed | `AuthService.rememberPasskeyIdentifier` |

## Files & tests
- `src/main/webui/src/app/features/login/login.ts` - quick view, `quickPasskey`, `useOtherAccount()`.
- `login-passkey.spec.ts` - quick view shown, one-tap login, failure keeps view, switch to full form, fallback without WebAuthn.
