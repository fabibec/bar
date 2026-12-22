# 31-native-passkey-reflection: Fix 500 on passkey login in the native image

**TL;DR:** Passkey login start returned "Internal server error" on the native build because its response record wasn't registered for reflection; it is now, and a test guards it.

## What changed
- `AuthResource.PasskeyLoginStartResponse` and `IdpStartResponse` get `@RegisterForReflection`. Both are returned inside `Response.ok(...)`, so Quarkus can't discover them at build time; GraalVM then throws `UnsupportedFeatureError: Record components not available`.
- `IdpStartResponse` had the same latent bug (Google login is currently disabled, so it never showed).
- New `NativeReflectionTest` fails if either annotation is removed.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Only these two records are returned via `Response` without also being a direct return type elsewhere | Grep of `Response.ok(new ...)` / `.entity(new ...)`; `UserDTO` is a direct return type of `/api/auth/me` | Re-grep when adding endpoints that wrap DTOs in `Response` |
| JVM tests can't reproduce native reflection failures | They pass in JVM mode; verified on bar-test after deploy | A native integration test would catch it, at the cost of a long build |

## Files & tests
- `src/main/java/bar/app/security/AuthResource.java` - two annotations.
- `src/test/java/bar/app/security/NativeReflectionTest.java` - guard test.
