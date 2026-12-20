# 25 – Native Build Fix: Java 25 LTS, Trixie GLIBC Runtime, Reflection

## TL;DR
GitHub Actions native build failed because Quarkus 4.0.2's default Mandrel container builder (`quay.io/quarkus/ubi10-quarkus-mandrel-builder-image:jdk-25`) runs **Java 25 / Mandrel 25** (class file version `69.0`), while `pom.xml` compiled bytecode for **Java 27** (class file version `71.0`), triggering `UnsupportedClassVersionError: bar/app/common/AppConfig`.

## Changes
- **`pom.xml`**: Aligned `<maven.compiler.release>` from `27` to `25` AND added explicit `<release>${maven.compiler.release}</release>` inside `maven-compiler-plugin` so Maven always compiles `major version: 69` even on newer local JDKs.
- **`.github/workflows/native-image.yml`**: Aligned `actions/setup-java` `java-version` from `'27'` to `'25'`.
- **`src/main/docker/Dockerfile.jvm`**: Aligned base image from `eclipse-temurin:27-jre` to `eclipse-temurin:25-jre`.
- **`src/main/docker/Dockerfile.native`**: Upgraded base image from `debian:bookworm-slim` (glibc 2.36) to `debian:trixie-slim` (glibc 2.41) so UBI 10 (glibc 2.39) native binaries start cleanly without `GLIBC_2.38 not found` errors.
- **`KioskPinHasher` & `ZitadelSessionService`**: Removed `SecureRandom` instance/static fields and instantiated `new SecureRandom()` inside `hash(...)` and `generateRandomState()` so GraalVM does not reject a build-time `Random` object in the image heap.
- **`DeviceSnapshotDTO` & `ErrorResponse` / `ErrorDetail`**: Added `@RegisterForReflection` for manual Jackson serialization in `DeviceWebSocket`.

## Assumptions
| Assumption | Rationale |
|---|---|
| Target Java 25 LTS instead of pinning a non-existent Mandrel 27 builder | Quarkus 4.0.2 ships and officially supports Mandrel 25 / JDK 25 LTS (`ubi10-quarkus-mandrel-builder-image:jdk-25`). |
| `debian:trixie-slim` provides `wireguard-tools`, `iproute2`, `nftables`, `iptables`, `ca-certificates`, `curl` | Confirmed by local Docker build of `Dockerfile.native`; glibc 2.41 is backward-compatible with UBI 10 glibc 2.39 binaries. |
| Only `DeviceSnapshotDTO` and `ErrorResponse` require explicit `@RegisterForReflection` | All other DTOs are returned directly from JAX-RS endpoints where Quarkus REST Jackson registers them automatically. |
