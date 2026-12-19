package bar.app.drinks;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.drinks.dto.DrinkEntryRequests.CreateDrinkEntryRequest;
import bar.app.drinks.entity.Drink;
import bar.app.drinks.entity.DrinkEntry;
import bar.app.drinks.service.DrinkEntryService;
import bar.app.drinks.service.DrinkEntryValidation;
import bar.app.drinks.service.DrinkEntryValidation.ValidatedEntryInput;
import bar.app.user.entity.AppUser;
import jakarta.ws.rs.core.Response;
import java.time.Duration;
import java.time.Instant;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class DrinkEntryValidationAndRulesTest {

  private static AppUser user(Long id, String displayName, boolean active, String... roles) {
    AppUser u = new AppUser();
    u.id = id;
    u.username = "u" + id;
    u.displayName = displayName;
    u.active = active;
    u.roles = Set.of(roles);
    return u;
  }

  private static Drink activeDrink(Long id, String name, int priceCents) {
    Drink d = new Drink();
    d.id = id;
    d.name = name;
    d.priceCents = priceCents;
    d.active = true;
    return d;
  }

  @Test
  void defaultsQuantityToOneAndSourceToAppForMember() {
    AppUser member = user(1L, "Fabi", true, "member");
    CreateDrinkEntryRequest req =
        new CreateDrinkEntryRequest(2L, 10L, null, null, "  Prost!  ", null, null);

    ValidatedEntryInput input = DrinkEntryValidation.validateCreateRequest(req, member);
    assertEquals(2L, input.targetUserId());
    assertEquals(10L, input.drinkId());
    assertEquals(1, input.quantity());
    assertEquals("APP", input.source());
    assertEquals("Prost!", input.note());
  }

  @Test
  void supportsNegativeCorrectionQuantityAndComputesTotalCents() {
    AppUser member = user(1L, "Fabi", true, "member");
    CreateDrinkEntryRequest req = new CreateDrinkEntryRequest(1L, 10L, -2, "APP", null, null, null);
    ValidatedEntryInput input = DrinkEntryValidation.validateCreateRequest(req, member);
    Drink drink = activeDrink(10L, "Weizen", 250);

    var resolved = DrinkEntryService.resolveLineItem(input, drink);
    assertEquals("Weizen", resolved.label());
    assertEquals(250, resolved.unitPriceCents());
    assertEquals(-500, resolved.totalCents());
  }

  @ParameterizedTest
  @ValueSource(ints = {0, 21, -21, 100, -100, Integer.MAX_VALUE, Integer.MIN_VALUE})
  void rejectsInvalidQuantity(int badQty) {
    AppUser member = user(1L, "Fabi", true, "member");
    CreateDrinkEntryRequest req =
        new CreateDrinkEntryRequest(1L, 10L, badQty, "APP", null, null, null);

    AppException ex =
        assertThrows(
            AppException.class, () -> DrinkEntryValidation.validateCreateRequest(req, member));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_quantity", ex.code());
  }

  @Test
  void rejectsPriceOrLabelTamperingWhenDrinkIdPresent() {
    AppUser member = user(1L, "Fabi", true, "member");
    CreateDrinkEntryRequest tamperedPrice =
        new CreateDrinkEntryRequest(1L, 10L, 1, "APP", null, null, 1);
    AppException ex1 =
        assertThrows(
            AppException.class,
            () -> DrinkEntryValidation.validateCreateRequest(tamperedPrice, member));
    assertEquals(Response.Status.BAD_REQUEST, ex1.status());

    CreateDrinkEntryRequest tamperedLabel =
        new CreateDrinkEntryRequest(1L, 10L, 1, "APP", null, "Gratis Bier", null);
    AppException ex2 =
        assertThrows(
            AppException.class,
            () -> DrinkEntryValidation.validateCreateRequest(tamperedLabel, member));
    assertEquals(Response.Status.BAD_REQUEST, ex2.status());
  }

  @Test
  void rejectsMissingOrInactiveCatalogDrink() {
    AppUser member = user(1L, "Fabi", true, "member");
    ValidatedEntryInput input =
        DrinkEntryValidation.validateCreateRequest(
            new CreateDrinkEntryRequest(1L, 99L, 1, "APP", null, null, null), member);

    AppException missing =
        assertThrows(AppException.class, () -> DrinkEntryService.resolveLineItem(input, null));
    assertEquals(Response.Status.NOT_FOUND, missing.status());

    Drink inactive = activeDrink(99L, "Alt", 200);
    inactive.active = false;
    AppException inactiveEx =
        assertThrows(AppException.class, () -> DrinkEntryService.resolveLineItem(input, inactive));
    assertEquals(Response.Status.BAD_REQUEST, inactiveEx.status());
  }

  @Test
  void validatesCustomEntryModeWhenDrinkIdIsNull() {
    AppUser member = user(1L, "Fabi", true, "member");
    CreateDrinkEntryRequest valid =
        new CreateDrinkEntryRequest(1L, null, 3, "APP", null, "  Sonderrunde  ", 350);
    ValidatedEntryInput input = DrinkEntryValidation.validateCreateRequest(valid, member);
    var resolved = DrinkEntryService.resolveLineItem(input, null);
    assertEquals("Sonderrunde", resolved.label());
    assertEquals(350, resolved.unitPriceCents());
    assertEquals(1050, resolved.totalCents());

    // Missing or invalid label
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, null, 1, "APP", null, "  ", 200), member));
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, null, 1, "APP", null, "L".repeat(81), 200),
                member));
    // Missing or invalid price
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, null, 1, "APP", null, "Custom", null), member));
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, null, 1, "APP", null, "Custom", 0), member));
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, null, 1, "APP", null, "Custom", 100_001), member));

    // Negative custom entry rejected
    AppException negativeCustom =
        assertThrows(
            AppException.class,
            () ->
                DrinkEntryValidation.validateCreateRequest(
                    new CreateDrinkEntryRequest(1L, null, -1, "APP", null, "Chips", 250), member));
    assertEquals(Response.Status.BAD_REQUEST, negativeCustom.status());
    assertEquals("negative_custom_entry_not_allowed", negativeCustom.code());
  }

  @Test
  void enforcesSourceKioskForKioskOnlyCaller() {
    AppUser kioskOnly = user(5L, "Bar iPad", true, "kiosk");
    ValidatedEntryInput fromAppClaim =
        DrinkEntryValidation.validateCreateRequest(
            new CreateDrinkEntryRequest(2L, 10L, 1, "APP", null, null, null), kioskOnly);
    assertEquals("KIOSK", fromAppClaim.source());

    AppUser memberWithKiosk = user(6L, "Fabi", true, "kiosk", "member");
    ValidatedEntryInput appAllowed =
        DrinkEntryValidation.validateCreateRequest(
            new CreateDrinkEntryRequest(2L, 10L, 1, "APP", null, null, null), memberWithKiosk);
    assertEquals("APP", appAllowed.source());

    AppUser admin = user(7L, "Admin", true, "admin");
    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(2L, 10L, 1, "WEB", null, null, null), admin));
  }

  @Test
  void validatesTargetUserRolesAndActiveStatus() {
    assertThrows(AppException.class, () -> DrinkEntryValidation.validateTargetUser(null));
    assertThrows(
        AppException.class,
        () -> DrinkEntryValidation.validateTargetUser(user(1L, "Old", false, "member")));
    assertThrows(
        AppException.class,
        () -> DrinkEntryValidation.validateTargetUser(user(2L, "Newbie", true, "pending")));
    assertThrows(
        AppException.class,
        () -> DrinkEntryValidation.validateTargetUser(user(3L, "Tablet", true, "kiosk")));

    DrinkEntryValidation.validateTargetUser(user(4L, "Max", true, "member"));
    DrinkEntryValidation.validateTargetUser(user(5L, "Kasse", true, "treasurer"));
    DrinkEntryValidation.validateTargetUser(user(6L, "Licht", true, "smarthome"));
    DrinkEntryValidation.validateTargetUser(user(7L, "Boss", true, "admin"));
  }

  @Test
  void sanitizesNoteAndRejectsOversizedNote() {
    AppUser member = user(1L, "Fabi", true, "member");
    ValidatedEntryInput sanitized =
        DrinkEntryValidation.validateCreateRequest(
            new CreateDrinkEntryRequest(
                1L, 10L, 1, "APP", "  Hello\u0000\r\nWorld\u001B!  ", null, null),
            member);
    assertEquals("HelloWorld!", sanitized.note());

    ValidatedEntryInput blankAfterStrip =
        DrinkEntryValidation.validateCreateRequest(
            new CreateDrinkEntryRequest(1L, 10L, 1, "APP", "\u0000\r\n  ", null, null), member);
    assertNull(blankAfterStrip.note());

    assertThrows(
        AppException.class,
        () ->
            DrinkEntryValidation.validateCreateRequest(
                new CreateDrinkEntryRequest(1L, 10L, 1, "APP", "n".repeat(201), null, null),
                member));
  }

  @Test
  void enforcesDeletePermissionsBilledConflictAndGraceWindow() {
    Instant created = Instant.parse("2026-06-01T20:00:00Z");
    DrinkEntry entry = new DrinkEntry();
    entry.id = 42L;
    entry.actorUserId = 10L;
    entry.targetUserId = 20L;
    entry.createdAt = created;
    entry.invoiceId = null;

    AppUser actor = user(10L, "Fabi", true, "member");
    AppUser target = user(20L, "Max", true, "member");
    AppUser bystander = user(30L, "Other", true, "member");
    AppUser treasurer = user(40L, "Kasse", true, "treasurer");
    AppUser admin = user(50L, "Admin", true, "admin");

    // Actor within 15 min (exact boundary allowed)
    DrinkEntryValidation.assertCanDelete(actor, entry, created.plus(Duration.ofMinutes(15)));
    // Actor after 15 min rejected with 403
    AppException late =
        assertThrows(
            AppException.class,
            () ->
                DrinkEntryValidation.assertCanDelete(
                    actor, entry, created.plus(Duration.ofMinutes(15)).plusSeconds(1)));
    assertEquals(Response.Status.FORBIDDEN, late.status());

    // Target allowed even after 15 min
    DrinkEntryValidation.assertCanDelete(target, entry, created.plus(Duration.ofDays(3)));
    // Treasurer & admin allowed even after 15 min
    DrinkEntryValidation.assertCanDelete(treasurer, entry, created.plus(Duration.ofDays(3)));
    DrinkEntryValidation.assertCanDelete(admin, entry, created.plus(Duration.ofDays(3)));
    // Bystander forbidden
    AppException forbidden =
        assertThrows(
            AppException.class,
            () -> DrinkEntryValidation.assertCanDelete(bystander, entry, created.plusSeconds(5)));
    assertEquals(Response.Status.FORBIDDEN, forbidden.status());

    // Billed entry always returns 409 CONFLICT even for admin
    entry.invoiceId = 99L;
    AppException conflict =
        assertThrows(
            AppException.class,
            () -> DrinkEntryValidation.assertCanDelete(admin, entry, created.plusSeconds(5)));
    assertEquals(Response.Status.CONFLICT, conflict.status());
  }

  @Test
  void clampsLimitAndParsesIsoTimestampsStrictly() {
    assertEquals(100, DrinkEntryValidation.parseLimit(null, 100));
    assertEquals(1, DrinkEntryValidation.parseLimit("0", 100));
    assertEquals(1, DrinkEntryValidation.parseLimit("-5", 100));
    assertEquals(200, DrinkEntryValidation.parseLimit("999", 100));
    assertEquals(25, DrinkEntryValidation.parseLimit("25", 100));
    assertThrows(AppException.class, () -> DrinkEntryValidation.parseLimit("abc", 100));

    Instant from = DrinkEntryValidation.parseInstant("2026-06-01T10:00:00Z", "from");
    Instant to = DrinkEntryValidation.parseInstant("2026-06-02T10:00:00Z", "to");
    assertEquals(Instant.parse("2026-06-01T10:00:00Z"), from);
    assertEquals(Instant.parse("2026-06-02T10:00:00Z"), to);
    assertNull(DrinkEntryValidation.parseInstant("  ", "from"));

    assertThrows(AppException.class, () -> DrinkEntryValidation.parseInstant("not-a-date", "from"));
    assertThrows(AppException.class, () -> DrinkEntryValidation.parseInstant("2026-06-01", "from"));
    assertThrows(AppException.class, () -> DrinkEntryValidation.validateDateRange(to, from));
  }

  @Test
  void formatsActivitySummaryForAddRemoveAndUndo() {
    assertEquals(
        "Admin Fabi hat Max 1× Helles eingetragen",
        DrinkEntryService.formatEntrySummary("Admin Fabi", "Max", 1, "Helles"));
    assertEquals(
        "Admin Fabi hat Max 2× Helles entfernt",
        DrinkEntryService.formatEntrySummary("Admin Fabi", "Max", -2, "Helles"));
    String undo = DrinkEntryService.formatUndoSummary("Fabi", "Max", 1, "Helles");
    assertTrue(undo.contains("Fabi") && undo.contains("Max") && undo.contains("Helles"));
  }
}
