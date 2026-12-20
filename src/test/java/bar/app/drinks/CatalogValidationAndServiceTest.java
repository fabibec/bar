package bar.app.drinks;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.drinks.dto.CatalogDTOs.CatalogResponse;
import bar.app.drinks.dto.CatalogRequests.CategoryRequest;
import bar.app.drinks.dto.CatalogRequests.DrinkRequest;
import bar.app.drinks.service.CatalogValidation;
import bar.app.drinks.service.CatalogValidation.ValidatedCategory;
import bar.app.drinks.service.CatalogValidation.ValidatedDrink;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import jakarta.ws.rs.core.Response;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

@QuarkusTest
class CatalogValidationAndServiceTest {

  private static final String DEV_HEADER = "X-Dev-User-Id";

  @Inject EntityManager em;

  private String suffix;
  private Long memberId;
  private Long secondMemberId;
  private Long adminId;

  @BeforeEach
  @Transactional
  void setupCatalogData() {
    suffix = UUID.randomUUID().toString().substring(0, 8);
    em.createNativeStatement("DELETE FROM email_outbox").execute();
    em.createNativeStatement("DELETE FROM payment").execute();
    em.createNativeStatement("DELETE FROM drink_entry").execute();
    em.createNativeStatement("DELETE FROM invoice").execute();
    em.createNativeStatement("DELETE FROM activity_log").execute();
    em.createNativeStatement("DELETE FROM drink WHERE name LIKE 'CatalogPop-%'").execute();

    memberId = insertUser("cat-m1-" + suffix, "Member One", "member");
    secondMemberId = insertUser("cat-m2-" + suffix, "Member Two", "member");
    adminId = insertUser("cat-adm-" + suffix, "Admin User", "admin");
  }

  private Long insertUser(String username, String displayName, String role) {
    Long userId =
        ((Number)
                em.createNativeQuery(
                        "INSERT INTO app_user (username, display_name, email, oidc_sub, avatar_color, active) "
                            + "VALUES (:username, :displayName, :email, :sub, '#007AFF', true) RETURNING id")
                    .setParameter("username", username)
                    .setParameter("displayName", displayName)
                    .setParameter("email", username + "@example.org")
                    .setParameter("sub", "sub-" + username)
                    .ofType(Long.class)
                    .getSingleResult())
            .longValue();
    em.createNativeStatement("INSERT INTO app_user_role (user_id, role) VALUES (:userId, :role)")
        .setParameter("userId", userId)
        .setParameter("role", role)
        .execute();
    return userId;
  }

  private Long insertDrink(String name, int priceCents, boolean active) {
    return ((Number)
            em.createNativeQuery(
                    "INSERT INTO drink (name, price_cents, active, sort_order) "
                        + "VALUES (:name, :price, :active, 0) RETURNING id")
                .setParameter("name", name)
                .setParameter("price", priceCents)
                .setParameter("active", active)
                .ofType(Long.class)
                .getSingleResult())
        .longValue();
  }

  private void insertEntry(
      Long targetUserId,
      Long drinkId,
      String label,
      int quantity,
      Instant createdAt,
      Instant deletedAt) {
    em.createNativeStatement(
            "INSERT INTO drink_entry (target_user_id, actor_user_id, drink_id, label, quantity, "
                + "unit_price_cents, total_cents, source, created_at, deleted_at) "
                + "VALUES (:target, :actor, :drinkId, :label, :qty, 200, :total, 'APP', :createdAt, :deletedAt)")
        .setParameter("target", targetUserId)
        .setParameter("actor", targetUserId)
        .setParameter("drinkId", drinkId)
        .setParameter("label", label)
        .setParameter("qty", quantity)
        .setParameter("total", quantity * 200)
        .setParameter("createdAt", createdAt)
        .setParameter("deletedAt", deletedAt)
        .execute();
  }

  @Test
  void catalogResponseCarriesPopularDrinkIds() {
    CatalogResponse response = new CatalogResponse(List.of(), List.of(), List.of(7L, 3L));
    assertEquals(List.of(7L, 3L), response.popularDrinkIds());
  }

  @Test
  void catalogReturnsEmptyPopularDrinkIdsWhenNoBookingsExist() {
    given()
        .header(DEV_HEADER, memberId)
        .when()
        .get("/api/catalog")
        .then()
        .statusCode(200)
        .body("popularDrinkIds", hasSize(0));
  }

  @Test
  void catalogPopularDrinkIdsRanksAcrossBarExcludesInvalidAndCapsAtEight() {
    List<Long> expectedTop8 = seedPopularDrinksScenario();

    // Member request
    given()
        .header(DEV_HEADER, memberId)
        .when()
        .get("/api/catalog")
        .then()
        .statusCode(200)
        .body("popularDrinkIds", hasSize(8))
        .body(
            "popularDrinkIds",
            contains(
                expectedTop8.get(0).intValue(),
                expectedTop8.get(1).intValue(),
                expectedTop8.get(2).intValue(),
                expectedTop8.get(3).intValue(),
                expectedTop8.get(4).intValue(),
                expectedTop8.get(5).intValue(),
                expectedTop8.get(6).intValue(),
                expectedTop8.get(7).intValue()));

    // Admin with includeInactive=true must still exclude inactive drinks from popularDrinkIds
    given()
        .header(DEV_HEADER, adminId)
        .queryParam("includeInactive", true)
        .when()
        .get("/api/catalog")
        .then()
        .statusCode(200)
        .body("popularDrinkIds", hasSize(8))
        .body(
            "popularDrinkIds",
            contains(
                expectedTop8.get(0).intValue(),
                expectedTop8.get(1).intValue(),
                expectedTop8.get(2).intValue(),
                expectedTop8.get(3).intValue(),
                expectedTop8.get(4).intValue(),
                expectedTop8.get(5).intValue(),
                expectedTop8.get(6).intValue(),
                expectedTop8.get(7).intValue()));
  }

  @Transactional
  List<Long> seedPopularDrinksScenario() {
    Instant base = Instant.now().minus(1, ChronoUnit.HOURS);
    List<Long> drinks = new ArrayList<>();
    for (int i = 0; i < 10; i++) {
      drinks.add(insertDrink("CatalogPop-" + i + "-" + suffix, 200, true));
    }
    Long inactiveDrink = insertDrink("CatalogPop-Inactive-" + suffix, 200, false);

    // Drink 0: 4 (member1) + 5 (member2) = 9 across bar
    insertEntry(memberId, drinks.get(0), "P0", 4, base.plusSeconds(1), null);
    insertEntry(secondMemberId, drinks.get(0), "P0", 5, base.plusSeconds(2), null);
    // Drink 1 & 2: tied qty 6 -> Drink 2 has newer MAX(created_at)
    insertEntry(memberId, drinks.get(1), "P1", 6, base.plusSeconds(10), null);
    insertEntry(secondMemberId, drinks.get(2), "P2", 6, base.plusSeconds(20), null);
    // Drink 3 & 4: tied qty 5 and identical timestamp -> smaller drink_id (drinks.get(3)) first
    Instant tieTs = base.plusSeconds(30);
    insertEntry(memberId, drinks.get(3), "P3", 5, tieTs, null);
    insertEntry(secondMemberId, drinks.get(4), "P4", 5, tieTs, null);
    // Drinks 5, 6, 7: qty 4, 3, 2
    insertEntry(memberId, drinks.get(5), "P5", 4, base.plusSeconds(40), null);
    insertEntry(memberId, drinks.get(6), "P6", 3, base.plusSeconds(50), null);
    insertEntry(memberId, drinks.get(7), "P7", 2, base.plusSeconds(60), null);
    // Drink 8: qty 1 -> pushed out by LIMIT 8
    insertEntry(memberId, drinks.get(8), "P8", 1, base.plusSeconds(70), null);
    // Drink 9: net zero (qty +3, -3) -> excluded
    insertEntry(memberId, drinks.get(9), "P9", 3, base.plusSeconds(80), null);
    insertEntry(memberId, drinks.get(9), "P9", -3, base.plusSeconds(81), null);

    // Exclusions: inactive drink (qty 20), soft-deleted (qty 20), custom null drink_id (qty 20)
    insertEntry(memberId, inactiveDrink, "Inactive", 20, base.plusSeconds(90), null);
    insertEntry(memberId, drinks.get(8), "Deleted", 20, base.plusSeconds(91), base.plusSeconds(95));
    insertEntry(memberId, null, "Custom", 20, base.plusSeconds(96), null);

    return List.of(
        drinks.get(0),
        drinks.get(2),
        drinks.get(1),
        drinks.get(3),
        drinks.get(4),
        drinks.get(5),
        drinks.get(6),
        drinks.get(7));
  }

  @Test
  void acceptsValidCategory() {
    ValidatedCategory result =
        CatalogValidation.validateCategory(new CategoryRequest("  Bier  ", "#FF9500", 10));
    assertEquals("Bier", result.name());
    assertEquals("#FF9500", result.color());
    assertEquals(10, result.sortOrder());
  }

  @Test
  void defaultsCategorySortOrderToZeroWhenOmitted() {
    ValidatedCategory result =
        CatalogValidation.validateCategory(new CategoryRequest("Softdrinks", "#007aff", null));
    assertEquals(0, result.sortOrder());
    assertEquals("#007aff", result.color());
  }

  @ParameterizedTest
  @ValueSource(strings = {"", "   ", "\t", "a\nb", "a\u0000b", "a\u007Fb"})
  void rejectsInvalidCategoryName(String badName) {
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest(badName, "#007AFF", 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_category_name", ex.code());
  }

  @Test
  void rejectsCategoryNameOver40CharsAndAcceptsExact40() {
    String exact40 = "A".repeat(40);
    assertEquals(
        exact40,
        CatalogValidation.validateCategory(new CategoryRequest(exact40, "#007AFF", 0)).name());

    String over40 = "A".repeat(41);
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest(over40, "#007AFF", 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
  }

  @ParameterizedTest
  @ValueSource(
      strings = {"", "red", "#FFF", "#12345", "#1234567", "#GGGGGG", "007AFF", "#007AFF\n"})
  void rejectsInvalidCategoryHexColor(String badColor) {
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest("Bier", badColor, 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_color", ex.code());
  }

  @Test
  void rejectsNullCategoryRequestAndNullColor() {
    assertThrows(AppException.class, () -> CatalogValidation.validateCategory(null));
    assertThrows(
        AppException.class,
        () -> CatalogValidation.validateCategory(new CategoryRequest("Bier", null, 0)));
  }

  @Test
  void acceptsValidDrinkWithBoundaries() {
    ValidatedDrink min =
        CatalogValidation.validateDrink(
            new DrinkRequest(1L, "  Wasser ", 1, "  water_drop ", true, 5), true);
    assertEquals(1L, min.categoryId());
    assertEquals("Wasser", min.name());
    assertEquals(1, min.priceCents());
    assertEquals("water_drop", min.icon());
    assertTrue(min.active());
    assertEquals(5, min.sortOrder());

    ValidatedDrink max =
        CatalogValidation.validateDrink(
            new DrinkRequest(null, "B".repeat(60), 100_000, "   ", null, null), true);
    assertNull(max.categoryId());
    assertEquals(100_000, max.priceCents());
    assertNull(max.icon());
    assertTrue(max.active());
    assertEquals(0, max.sortOrder());
  }

  @ParameterizedTest
  @ValueSource(ints = {0, -1, -250, 100_001, Integer.MIN_VALUE, Integer.MAX_VALUE})
  void rejectsOutOfRangeDrinkPrice(int badPrice) {
    AppException ex =
        assertThrows(
            AppException.class,
            () ->
                CatalogValidation.validateDrink(
                    new DrinkRequest(1L, "Helles", badPrice, "sports_bar", true, 0), true));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_price", ex.code());
  }

  @Test
  void rejectsMissingDrinkPriceOrNameOrOversizedFields() {
    assertThrows(AppException.class, () -> CatalogValidation.validateDrink(null, true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", null, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "   ", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "X".repeat(61), 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles\u0000", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", 200, "i".repeat(33), true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", 200, "bad\nicon", true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(0L, "Helles", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(-5L, "Helles", 200, null, true, 0), true));
  }
}
