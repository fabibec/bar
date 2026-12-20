package bar.app.drinks;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.nullValue;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

@QuarkusTest
class DrinkEntryNegativeGuardTest {

  private static final String DEV_HEADER = "X-Dev-User-Id";

  @Inject EntityManager em;

  private Long memberId;
  private Long treasurerId;
  private Long kioskId;
  private Long hellesDrinkId;
  private Long colaDrinkId;
  private final List<Long> createdUserIds = new ArrayList<>();
  private final List<Long> createdDrinkIds = new ArrayList<>();

  @BeforeEach
  @Transactional
  void setupTestData() {
    String suffix = UUID.randomUUID().toString().substring(0, 8);
    createdUserIds.clear();
    createdDrinkIds.clear();

    memberId = insertUser("neg-member-" + suffix, "Neg Member", "member");
    treasurerId = insertUser("neg-treasurer-" + suffix, "Neg Treasurer", "treasurer", "member");
    kioskId = insertUser("neg-kiosk-" + suffix, "Neg Kiosk", "kiosk");

    hellesDrinkId = insertDrink("NegGuard-Helles-" + suffix, 250);
    colaDrinkId = insertDrink("NegGuard-Cola-" + suffix, 200);
  }

  @AfterEach
  @Transactional
  void cleanupTestData() {
    if (!createdUserIds.isEmpty()) {
      em.createNativeStatement(
              "DELETE FROM activity_log WHERE actor_user_id IN (:ids) OR target_user_id IN (:ids)")
          .setParameter("ids", createdUserIds)
          .execute();
      em.createNativeStatement(
              "DELETE FROM drink_entry WHERE target_user_id IN (:ids) OR actor_user_id IN (:ids)")
          .setParameter("ids", createdUserIds)
          .execute();
      em.createNativeStatement(
              "DELETE FROM invoice WHERE user_id IN (:ids) OR created_by IN (:ids)")
          .setParameter("ids", createdUserIds)
          .execute();
    }
    if (!createdDrinkIds.isEmpty()) {
      em.createNativeStatement("DELETE FROM drink WHERE id IN (:ids)")
          .setParameter("ids", createdDrinkIds)
          .execute();
    }
    if (!createdUserIds.isEmpty()) {
      em.createNativeStatement("DELETE FROM app_user WHERE id IN (:ids)")
          .setParameter("ids", createdUserIds)
          .execute();
    }
  }

  private Long insertUser(String username, String displayName, String... roles) {
    Long userId =
        ((Number)
                em.createNativeQuery(
                        "INSERT INTO app_user (username, display_name, email, active) "
                            + "VALUES (:username, :displayName, :email, true) RETURNING id")
                    .setParameter("username", username)
                    .setParameter("displayName", displayName)
                    .setParameter("email", username + "@example.org")
                    .ofType(Long.class)
                    .getSingleResult())
            .longValue();
    for (String role : roles) {
      em.createNativeStatement("INSERT INTO app_user_role (user_id, role) VALUES (:userId, :role)")
          .setParameter("userId", userId)
          .setParameter("role", role)
          .execute();
    }
    createdUserIds.add(userId);
    return userId;
  }

  private Long insertDrink(String name, int priceCents) {
    Long drinkId =
        ((Number)
                em.createNativeQuery(
                        "INSERT INTO drink (name, price_cents, active, sort_order) "
                            + "VALUES (:name, :price, true, 0) RETURNING id")
                    .setParameter("name", name)
                    .setParameter("price", priceCents)
                    .ofType(Long.class)
                    .getSingleResult())
            .longValue();
    createdDrinkIds.add(drinkId);
    return drinkId;
  }

  @Test
  void rejectsSubtractingWhenOpenCountIsZero() {
    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -1))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_quantity_not_allowed"))
        .body("error.message", containsString("Kein offener Eintrag"));
  }

  @Test
  void rejectsSubtractingMoreThanCurrentOpenQuantity() {
    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", 2))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201);

    // Other drinks do not increase allowance for hellesDrinkId
    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", colaDrinkId, "quantity", 5))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201);

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -3))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_quantity_not_allowed"))
        .body("error.message", containsString("maximal 2×"));
  }

  @Test
  void allowsSubtractingDownToExactZeroThenRejectsFurtherSubtraction() {
    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", 2))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201);

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -2))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201)
        .body("quantity", equalTo(-2))
        .body("totalCents", equalTo(-500));

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -1))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_quantity_not_allowed"));
  }

  @Test
  void billedEntriesDoNotCountAsRemovableOpenEntries() {
    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", 2))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201);

    // Invoice only this test member so the entries receive invoice_id != null
    given()
        .header(DEV_HEADER, treasurerId)
        .contentType(ContentType.JSON)
        .body(Map.of("userIds", List.of(memberId)))
        .when()
        .post("/api/invoices/run")
        .then()
        .statusCode(200)
        .body("createdCount", equalTo(1));

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -1))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_quantity_not_allowed"));
  }

  @Test
  void softDeletedEntriesDoNotCountAsRemovableOpenEntries() {
    Long entryId =
        given()
            .header(DEV_HEADER, memberId)
            .contentType(ContentType.JSON)
            .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", 1))
            .when()
            .post("/api/entries")
            .then()
            .statusCode(201)
            .extract()
            .jsonPath()
            .getLong("id");

    given()
        .header(DEV_HEADER, memberId)
        .when()
        .delete("/api/entries/" + entryId)
        .then()
        .statusCode(204);

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(Map.of("targetUserId", memberId, "drinkId", hellesDrinkId, "quantity", -1))
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_quantity_not_allowed"));
  }

  @Test
  void rejectsNegativeCustomEntry() {
    Map<String, Object> body = new HashMap<>();
    body.put("targetUserId", memberId);
    body.put("drinkId", null);
    body.put("quantity", -1);
    body.put("customLabel", "Chips");
    body.put("customPriceCents", 250);

    given()
        .header(DEV_HEADER, memberId)
        .contentType(ContentType.JSON)
        .body(body)
        .when()
        .post("/api/entries")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("negative_custom_entry_not_allowed"));
  }

  @Test
  void allowsPositiveCustomEntryFromKioskRole() {
    Map<String, Object> body = new HashMap<>();
    body.put("targetUserId", memberId);
    body.put("drinkId", null);
    body.put("source", "KIOSK");
    body.put("customLabel", "Chips");
    body.put("customPriceCents", 250);
    body.put("quantity", 1);

    given()
        .header(DEV_HEADER, kioskId)
        .contentType(ContentType.JSON)
        .body(body)
        .when()
        .post("/api/entries")
        .then()
        .statusCode(201)
        .body("source", equalTo("KIOSK"))
        .body("drinkId", nullValue())
        .body("label", equalTo("Chips"))
        .body("quantity", equalTo(1))
        .body("unitPriceCents", equalTo(250))
        .body("totalCents", equalTo(250));
  }
}
