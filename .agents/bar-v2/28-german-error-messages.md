# 28-german-error-messages: Backend error messages in German

**TL;DR:** Every user-facing error message from the backend is now German, because the frontend now shows the server's message directly (see commit "Show backend error messages in the frontend").

## What changed
- About 150 `AppException` messages in activity, billing, drinks, kiosk, settings, smarthome, user and security: English -> German.
- Generic mapper texts (`Not Found`, `Authentication required`, `Insufficient permissions`, `Internal server error`) and the CSRF reject JSON are German too.
- Technical field names in messages were replaced by labels (`barName` -> "Barname", `drinkId` -> "Getränke-ID", `from` -> "Startdatum", ...). Settings use a small `fieldLabel()` switch.
- Error **codes** are unchanged; clients and tests branch on codes, not on text.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Informal "du" (e.g. "Du darfst diesen Eintrag nicht löschen") | Matches the existing German auth messages | Search for "Du " / "versuche" in `src/main/java` |
| WebSocket command errors (`SET_AUTO benötigt ...`) keep protocol field names | They only show up for malformed client frames, never normal UI use | `smarthome/dto/WsCommand.java` |
| Log messages and internal `IllegalArgumentException`s stay English | Not shown to users; logs stay greppable | n/a |
| `Mail send failed` fallback in `InvoiceService` stays English | Stored as a technical delivery reason, not an API error | `InvoiceService.java` near `sanitizeHeader` |

## Files & tests
- 28 files under `src/main/java/bar/app/**` - message text only, plus `BarSettingsService.fieldLabel`.
- `SpaRoutingExceptionMapperTest` - expects "Nicht gefunden".
- Backend suite: 301 testcases green; Spotless and Semgrep clean.
