package bar.app.security;

import static org.junit.jupiter.api.Assertions.assertTrue;

import io.quarkus.runtime.annotations.RegisterForReflection;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Records wrapped in {@code Response.ok(...)} are serialised dynamically, so Quarkus does not see
 * them at build time. In the native image they fail with "Record components not available" unless
 * registered explicitly. JVM tests can't catch that, hence this guard.
 */
class NativeReflectionTest {

  @Test
  void recordsReturnedInsideResponseAreRegisteredForReflection() {
    for (Class<?> type :
        List.of(
            AuthResource.PasskeyLoginStartResponse.class, AuthResource.IdpStartResponse.class)) {
      assertTrue(
          type.isAnnotationPresent(RegisterForReflection.class),
          type.getSimpleName() + " needs @RegisterForReflection for the native image");
    }
  }
}
