package bar.app.activity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.activity.entity.ActivityCategory;
import bar.app.activity.entity.ActivitySource;
import bar.app.activity.service.ActivityService;
import bar.app.common.AppException;
import bar.app.user.entity.AppUser;
import jakarta.ws.rs.core.Response;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ActivityServiceTest {

  private static AppUser user(Long id, String... roles) {
    AppUser u = new AppUser();
    u.id = id;
    u.username = "u" + id;
    u.displayName = "User " + id;
    u.active = true;
    u.roles = Set.of(roles);
    return u;
  }

  @Test
  void parsesValidCategoriesAndSources() {
    assertEquals(ActivityCategory.DRINK, ActivityCategory.fromString("DRINK"));
    assertEquals(ActivityCategory.INVOICE, ActivityCategory.fromString("invoice"));
    assertEquals(ActivityCategory.PAYMENT, ActivityCategory.fromString("PAYMENT"));
    assertEquals(ActivityCategory.HEATING, ActivityCategory.fromString("HEATING"));
    assertEquals(ActivityCategory.USER, ActivityCategory.fromString("USER"));
    assertEquals(ActivityCategory.SYSTEM, ActivityCategory.fromString("SYSTEM"));
    assertNull(ActivityCategory.parseOptional("  "));

    assertEquals(ActivitySource.APP, ActivitySource.fromString("APP"));
    assertEquals(ActivitySource.KIOSK, ActivitySource.fromString("kiosk"));
    assertEquals(ActivitySource.SYSTEM, ActivitySource.fromString("SYSTEM"));
  }

  @ParameterizedTest
  @ValueSource(strings = {"OTHER", "DROP TABLE", "DRINK\n", "AAAAAAAAAAAAAAAAA"})
  void rejectsInvalidCategory(String bad) {
    AppException ex = assertThrows(AppException.class, () -> ActivityCategory.fromString(bad));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_activity_category", ex.code());
  }

  @ParameterizedTest
  @ValueSource(strings = {"WEB", "CLI", "", "APP\u0000"})
  void rejectsInvalidSource(String bad) {
    AppException ex = assertThrows(AppException.class, () -> ActivitySource.fromString(bad));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
  }

  @Test
  void clampsActivityLimitAndRejectsMalformed() {
    assertEquals(50, ActivityService.parseLimit(null));
    assertEquals(50, ActivityService.parseLimit(""));
    assertEquals(1, ActivityService.parseLimit("0"));
    assertEquals(1, ActivityService.parseLimit("-10"));
    assertEquals(200, ActivityService.parseLimit("999"));
    assertEquals(42, ActivityService.parseLimit("42"));
    assertThrows(AppException.class, () -> ActivityService.parseLimit("fifty"));
  }

  @Test
  void roleFilteringEnforcesStrictVisibilityRules() {
    AppUser admin = user(1L, "admin");
    AppUser treasurer = user(2L, "treasurer");
    AppUser member = user(10L, "member");
    AppUser kiosk = user(20L, "kiosk");
    AppUser kioskAndMember = user(30L, "kiosk", "member");
    AppUser pending = user(40L, "pending");

    // Admin and treasurer see everything
    for (ActivityCategory cat : ActivityCategory.values()) {
      assertTrue(ActivityService.canView(admin, cat.name(), 99L));
      assertTrue(ActivityService.canView(treasurer, cat.name(), 99L));
    }

    // Kiosk sees ONLY DRINK
    assertTrue(ActivityService.canView(kiosk, "DRINK", 99L));
    assertFalse(ActivityService.canView(kiosk, "INVOICE", 20L));
    assertFalse(ActivityService.canView(kiosk, "PAYMENT", 20L));
    assertFalse(ActivityService.canView(kiosk, "HEATING", 20L));
    assertFalse(ActivityService.canView(kiosk, "USER", 20L));
    assertFalse(ActivityService.canView(kiosk, "SYSTEM", 20L));

    // Member sees all DRINK plus own INVOICE/PAYMENT only
    assertTrue(ActivityService.canView(member, "DRINK", 99L));
    assertTrue(ActivityService.canView(member, "INVOICE", 10L));
    assertTrue(ActivityService.canView(member, "PAYMENT", 10L));
    assertFalse(ActivityService.canView(member, "INVOICE", 99L));
    assertFalse(ActivityService.canView(member, "PAYMENT", 99L));
    assertFalse(ActivityService.canView(member, "HEATING", 10L));
    assertFalse(ActivityService.canView(member, "USER", 10L));
    assertFalse(ActivityService.canView(member, "SYSTEM", 10L));

    // Member + kiosk gets member scope
    assertTrue(ActivityService.canView(kioskAndMember, "INVOICE", 30L));
    assertFalse(ActivityService.canView(kioskAndMember, "INVOICE", 99L));

    // Pending sees nothing
    assertFalse(ActivityService.canView(pending, "DRINK", 40L));
  }

  @Test
  void sanitizesRecordActionSummaryAndMetadata() {
    assertEquals("ADD", ActivityService.sanitizeAction("  ADD\r\n  "));
    assertThrows(AppException.class, () -> ActivityService.sanitizeAction("   "));
    assertThrows(AppException.class, () -> ActivityService.sanitizeAction("A".repeat(65)));

    assertEquals("Max 1× Helles", ActivityService.sanitizeSummary("  Max 1× Helles\u0000  "));
    assertThrows(AppException.class, () -> ActivityService.sanitizeSummary(""));
    assertThrows(AppException.class, () -> ActivityService.sanitizeSummary("S".repeat(501)));

    assertNull(ActivityService.sanitizeMetadata("   "));
    assertEquals("{\"qty\":1}", ActivityService.sanitizeMetadata("{\"qty\":1}"));
    assertThrows(AppException.class, () -> ActivityService.sanitizeMetadata("x".repeat(4001)));
  }
}
