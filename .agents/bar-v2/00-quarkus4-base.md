# 00-quarkus4-base: Upgrade to Quarkus 4, Java 27 & shared contracts

**TL;DR:** Migrated the backend build foundation from Quarkus 3.32 / Java 25 to Quarkus 4.0.2 / Java 27, removed MQTT and Keycloak dependencies, added mail/validation/JSON logging/jqwik/Spotless, and introduced shared error and config contracts.

## What changed
- Upgraded `pom.xml` to `io.quarkus.platform:quarkus-bom:4.0.2`, `maven.compiler.release` `27`, and `quarkus-quinoa` `4.0.1`.
- Removed `quarkus-messaging-mqtt`, `quarkus-keycloak-authorization`, and `quarkus-keycloak-admin-rest-client`.
- Added `quarkus-mailer`, `quarkus-hibernate-validator`, `quarkus-logging-json`, `quarkus-test-security`, `jqwik` (`1.10.2`), and `spotless-maven-plugin` (`3.12.0`).
- Added `bar.app.common` (`AppException`, `ErrorResponse`, `GlobalExceptionMapper`, `AppConfig`) enforcing `{"error":{"code","message"}}` JSON errors and validated `app.*` config at startup.
- Removed obsolete MQTT/Keycloak Java boundary/service files pending Wave 1 rewrites.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `quarkus-bom` `4.0.2` & `quarkus-quinoa` `4.0.1` | Latest stable 4.x releases on Maven Central | Change properties in `pom.xml` |
| Google Java Format via Spotless | Standard zero-config formatter in `java.md` stack profile | Adjust `<googleJavaFormat>` style in `pom.xml` |
| Default `app.auth.mode=zitadel`, `app.shelly.enabled=false`, `app.mail.smtp-enabled=false` | Fail-safe production defaults | Override per profile in `application.properties` or env vars |

## Files & tests
- `pom.xml` - Quarkus 4 / Java 27 upgrade, new dependencies, Spotless, `-Xlint:all`.
- `src/main/java/bar/app/common/*` - Shared error & config contracts.
- Tests: baseline `./mvnw test-compile` (domain tests added in Waves 1–2).
