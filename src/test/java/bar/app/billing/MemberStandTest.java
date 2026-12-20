package bar.app.billing;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.nullValue;
import static org.junit.jupiter.api.Assertions.assertFalse;

import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

@QuarkusTest
class MemberStandTest {

  private static final String DEV_HEADER = "X-Dev-User-Id";

  @Inject EntityManager em;

  private String suffix;
  private Long kioskId;
  private Long aliceId;
  private String aliceEmail;
  private String aliceSub;
  private Long bobId;
  private Long pendingId;
  private Long inactiveMemberId;
  private Long cleanMemberId;
  private Long ginTonicDrinkId;
  private Long hellesDrinkId;
  private Long colaDrinkId;
  private Long deletedDrinkId;
  private Long inactiveDrinkId;
  private Long billedWineDrinkId;

  @BeforeEach
  @Transactional
  void setupData() {
    suffix = UUID.randomUUID().toString().substring(0, 8);
    em.createNativeStatement("DELETE FROM email_outbox").execute();
    em.createNativeStatement("DELETE FROM payment").execute();
    em.createNativeStatement("DELETE FROM drink_entry").execute();
    em.createNativeStatement("DELETE FROM invoice").execute();
    em.createNativeStatement("DELETE FROM activity_log").execute();
    em.createNativeStatement("DELETE FROM drink WHERE name LIKE 'StandTest-%'").execute();

    kioskId =
        insertUser(
            "kiosk-" + suffix,
            "Bar Kiosk",
            "kiosk-" + suffix + "@example.org",
            "sub-kiosk-" + suffix,
            "#111111",
            true,
            "kiosk");
    aliceEmail = "alice-secret-" + suffix + "@example.org";
    aliceSub = "sub-alice-secret-" + suffix;
    aliceId =
        insertUser(
            "alice-" + suffix, "Alice Example", aliceEmail, aliceSub, "#10B981", true, "member");
    bobId =
        insertUser(
            "bob-" + suffix,
            "Bob Example",
            "bob-" + suffix + "@example.org",
            "sub-bob-" + suffix,
            "#3B82F6",
            true,
            "member");
    pendingId =
        insertUser(
            "pending-" + suffix,
            "Pending User",
            "pending-" + suffix + "@example.org",
            "sub-pending-" + suffix,
            "#6B7280",
            true,
            "pending");
    inactiveMemberId =
        insertUser(
            "inactive-" + suffix,
            "Inactive Member",
            "inactive-" + suffix + "@example.org",
            "sub-inactive-" + suffix,
            "#EF4444",
            false,
            "member");
    cleanMemberId =
        insertUser(
            "clean-" + suffix,
            "Clean Member",
            "clean-" + suffix + "@example.org",
            "sub-clean-" + suffix,
            "#8B5CF6",
            true,
            "member");

    ginTonicDrinkId = insertDrink("StandTest-GinTonic-" + suffix, 500, true);
    hellesDrinkId = insertDrink("StandTest-Helles-" + suffix, 250, true);
    colaDrinkId = insertDrink("StandTest-Cola-" + suffix, 200, true);
    deletedDrinkId = insertDrink("StandTest-Deleted-" + suffix, 300, true);
    inactiveDrinkId = insertDrink("StandTest-Inactive-" + suffix, 400, false);
    billedWineDrinkId = insertDrink("StandTest-Wine-" + suffix, 600, true);

    Instant base = Instant.now().minus(2, ChronoUnit.HOURS);

    // Grouped drinks for Alice:
    // - "Gin Tonic" @ 500 (catalog drink): qty 2 => 1000
    // - "Helles" @ 250 (catalog drink): qty 1 + qty 2 => qty 3, 750
    // - "Cola" @ 200 (catalog drink): qty 2 + qty -2 => net qty 0 (excluded from grouped &
    // favorites)
    insertEntry(
        aliceId,
        kioskId,
        ginTonicDrinkId,
        "Gin Tonic",
        2,
        500,
        "KIOSK",
        base.plusSeconds(10),
        null,
        null);
    insertEntry(
        aliceId, aliceId, hellesDrinkId, "Helles", 1, 250, "APP", base.plusSeconds(20), null, null);
    insertEntry(
        aliceId,
        kioskId,
        hellesDrinkId,
        "Helles",
        2,
        250,
        "KIOSK",
        base.plusSeconds(30),
        null,
        null);
    insertEntry(
        aliceId, aliceId, colaDrinkId, "Cola", 2, 200, "APP", base.plusSeconds(40), null, null);
    insertEntry(
        aliceId, aliceId, colaDrinkId, "Cola", -2, 200, "APP", base.plusSeconds(50), null, null);

    // Soft-deleted entry (must be excluded completely, including from favoriteDrinkIds)
    insertEntry(
        aliceId,
        aliceId,
        deletedDrinkId,
        "Deleted Shot",
        5,
        300,
        "APP",
        base.plusSeconds(60),
        null,
        base.plusSeconds(65));

    // Add 13 more custom entries (drink_id = NULL) so total unbilled active entries > 15 (LIMIT 15)
    for (int i = 1; i <= 13; i++) {
      insertEntry(
          aliceId,
          kioskId,
          null,
          "Wasser #" + String.format("%02d", i),
          1,
          100,
          "KIOSK",
          base.plusSeconds(100L + i),
          null,
          null);
    }

    // Invoices for Alice: one OPEN with partial payment, one PAID, one VOID
    Long openInvId =
        insertInvoice("BAR-OPEN-" + suffix, aliceId, "OPEN", 900, LocalDate.of(2027, 1, 15));
    insertPayment(openInvId, 400);
    Long paidInvId =
        insertInvoice("BAR-PAID-" + suffix, aliceId, "PAID", 600, LocalDate.of(2026, 12, 1));
    insertPayment(paidInvId, 600);
    insertInvoice("BAR-VOID-" + suffix, aliceId, "VOID", 500, LocalDate.of(2026, 12, 5));

    // Billed entry on PAID invoice: excluded from open totals, still counted for favoriteDrinkIds
    insertEntry(
        aliceId,
        aliceId,
        billedWineDrinkId,
        "Billed Wine",
        1,
        600,
        "APP",
        base.plusSeconds(200),
        paidInvId,
        null);
    // Billed entry for inactive drink: must be excluded from favoriteDrinkIds
    insertEntry(
        aliceId,
        aliceId,
        inactiveDrinkId,
        "Old Inactive",
        10,
        400,
        "APP",
        base.plusSeconds(210),
        paidInvId,
        null);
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

  private Long insertUser(
      String username,
      String displayName,
      String email,
      String oidcSub,
      String avatarColor,
      boolean active,
      String... roles) {
    Long userId =
        ((Number)
                em.createNativeQuery(
                        "INSERT INTO app_user (username, display_name, email, oidc_sub, avatar_color, active) "
                            + "VALUES (:username, :displayName, :email, :oidcSub, :avatarColor, :active) "
                            + "RETURNING id")
                    .setParameter("username", username)
                    .setParameter("displayName", displayName)
                    .setParameter("email", email)
                    .setParameter("oidcSub", oidcSub)
                    .setParameter("avatarColor", avatarColor)
                    .setParameter("active", active)
                    .ofType(Long.class)
                    .getSingleResult())
            .longValue();
    for (String role : roles) {
      em.createNativeStatement("INSERT INTO app_user_role (user_id, role) VALUES (:userId, :role)")
          .setParameter("userId", userId)
          .setParameter("role", role)
          .execute();
    }
    return userId;
  }

  private void insertEntry(
      Long targetUserId,
      Long actorUserId,
      Long drinkId,
      String label,
      int quantity,
      int unitPriceCents,
      String source,
      Instant createdAt,
      Long invoiceId,
      Instant deletedAt) {
    int total = quantity * unitPriceCents;
    em.createNativeStatement(
            "INSERT INTO drink_entry (target_user_id, actor_user_id, drink_id, label, quantity, "
                + "unit_price_cents, total_cents, source, created_at, invoice_id, deleted_at) "
                + "VALUES (:target, :actor, :drinkId, :label, :qty, :unit, :total, :source, :createdAt, :invoiceId, :deletedAt)")
        .setParameter("target", targetUserId)
        .setParameter("actor", actorUserId)
        .setParameter("drinkId", drinkId)
        .setParameter("label", label)
        .setParameter("qty", quantity)
        .setParameter("unit", unitPriceCents)
        .setParameter("total", total)
        .setParameter("source", source)
        .setParameter("createdAt", createdAt)
        .setParameter("invoiceId", invoiceId)
        .setParameter("deletedAt", deletedAt)
        .execute();
  }

  private Long insertInvoice(
      String invoiceNumber, Long userId, String status, int totalCents, LocalDate dueDate) {
    return ((Number)
            em.createNativeQuery(
                    "INSERT INTO invoice (invoice_number, user_id, status, total_cents, due_date) "
                        + "VALUES (:num, :userId, :status, :total, :due) RETURNING id")
                .setParameter("num", invoiceNumber)
                .setParameter("userId", userId)
                .setParameter("status", status)
                .setParameter("total", totalCents)
                .setParameter("due", dueDate)
                .ofType(Long.class)
                .getSingleResult())
        .longValue();
  }

  private void insertPayment(Long invoiceId, int amountCents) {
    em.createNativeStatement(
            "INSERT INTO payment (invoice_id, amount_cents, method) VALUES (:inv, :amt, 'PAYPAL')")
        .setParameter("inv", invoiceId)
        .setParameter("amt", amountCents)
        .execute();
  }

  @Test
  void kioskCanViewMemberStandWithoutLeakingPii() {
    // Expected totals:
    // openEntries: Gin Tonic (1000) + Helles (750) + Cola net (0) + 13 * Wasser (1300) = 3050
    // openEntriesCount: 5 + 13 = 18 rows
    // openInvoices: BAR-OPEN remaining 900 - 400 = 500
    // totalDueCents: 3050 + 500 = 3550
    // favoriteDrinkIds: Helles (qty 3), Gin Tonic (qty 2), Billed Wine (qty 1)
    //   (excludes Cola net 0, Deleted Shot, Old Inactive, custom Wasser)
    String rawJson =
        given()
            .header(DEV_HEADER, kioskId)
            .when()
            .get("/api/balances/member/" + aliceId)
            .then()
            .statusCode(200)
            .body("userId", equalTo(aliceId.intValue()))
            .body("displayName", equalTo("Alice Example"))
            .body("avatarColor", equalTo("#10B981"))
            .body("openEntriesCents", equalTo(3050))
            .body("openEntriesCount", equalTo(18))
            .body("openInvoicesCents", equalTo(500))
            .body("openInvoicesCount", equalTo(1))
            .body("totalDueCents", equalTo(3550))
            .body("groupedOpenDrinks", hasSize(15))
            .body("groupedOpenDrinks[0].drinkId", equalTo(ginTonicDrinkId.intValue()))
            .body("groupedOpenDrinks[0].label", equalTo("Gin Tonic"))
            .body("groupedOpenDrinks[0].quantity", equalTo(2))
            .body("groupedOpenDrinks[0].unitPriceCents", equalTo(500))
            .body("groupedOpenDrinks[0].totalCents", equalTo(1000))
            .body("groupedOpenDrinks[1].drinkId", equalTo(hellesDrinkId.intValue()))
            .body("groupedOpenDrinks[1].label", equalTo("Helles"))
            .body("groupedOpenDrinks[1].quantity", equalTo(3))
            .body("groupedOpenDrinks[1].unitPriceCents", equalTo(250))
            .body("groupedOpenDrinks[1].totalCents", equalTo(750))
            .body("groupedOpenDrinks[2].drinkId", nullValue())
            .body("groupedOpenDrinks[2].label", equalTo("Wasser #01"))
            .body("groupedOpenDrinks.label", not(hasItem("Cola")))
            .body("recentOpenEntries", hasSize(15))
            .body("recentOpenEntries[0].label", equalTo("Wasser #13"))
            .body("recentOpenEntries[0].source", equalTo("KIOSK"))
            .body("openInvoices", hasSize(1))
            .body("openInvoices[0].invoiceNumber", equalTo("BAR-OPEN-" + suffix))
            .body("openInvoices[0].dueDate", equalTo("2027-01-15"))
            .body("openInvoices[0].totalCents", equalTo(900))
            .body("openInvoices[0].paidCents", equalTo(400))
            .body("openInvoices[0].remainingCents", equalTo(500))
            .body(
                "favoriteDrinkIds",
                contains(
                    hellesDrinkId.intValue(),
                    ginTonicDrinkId.intValue(),
                    billedWineDrinkId.intValue()))
            .extract()
            .asString();

    assertFalse(rawJson.contains("email"));
    assertFalse(rawJson.contains("oidcSub"));
    assertFalse(rawJson.contains("roles"));
    assertFalse(rawJson.contains("username"));
    assertFalse(rawJson.contains(aliceEmail));
    assertFalse(rawJson.contains(aliceSub));
    assertFalse(rawJson.contains("Deleted Shot"));
    assertFalse(rawJson.contains("Billed Wine"));
  }

  @Test
  void favoriteDrinkIdsRanksByQuantityTieBreaksAndCapsAtEight() {
    List<Long> rankedIds = seedBobFavoriteScenario();

    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/" + bobId)
        .then()
        .statusCode(200)
        .body("favoriteDrinkIds", hasSize(8))
        .body(
            "favoriteDrinkIds",
            contains(
                rankedIds.get(0).intValue(),
                rankedIds.get(1).intValue(),
                rankedIds.get(2).intValue(),
                rankedIds.get(3).intValue(),
                rankedIds.get(4).intValue(),
                rankedIds.get(5).intValue(),
                rankedIds.get(6).intValue(),
                rankedIds.get(7).intValue()));
  }

  @Transactional
  List<Long> seedBobFavoriteScenario() {
    Instant base = Instant.now().minus(1, ChronoUnit.HOURS);
    List<Long> drinks = new ArrayList<>();
    for (int i = 0; i < 10; i++) {
      drinks.add(insertDrink("StandTest-Fav-" + i + "-" + suffix, 200, true));
    }
    Long inactive = insertDrink("StandTest-Fav-Inactive-" + suffix, 200, false);

    // Drink 0: qty 9 (highest)
    insertEntry(bobId, bobId, drinks.get(0), "D0", 9, 200, "APP", base.plusSeconds(1), null, null);
    // Drink 1 & 2: tied qty 5 -> Drink 2 is newer, so Drink 2 ranks before Drink 1
    insertEntry(bobId, bobId, drinks.get(1), "D1", 5, 200, "APP", base.plusSeconds(10), null, null);
    insertEntry(bobId, bobId, drinks.get(2), "D2", 5, 200, "APP", base.plusSeconds(20), null, null);
    // Drink 3 & 4: tied qty 4 AND same timestamp -> smaller drink_id (drinks.get(3)) first
    Instant tieTs = base.plusSeconds(30);
    insertEntry(bobId, bobId, drinks.get(3), "D3", 4, 200, "APP", tieTs, null, null);
    insertEntry(bobId, bobId, drinks.get(4), "D4", 4, 200, "APP", tieTs, null, null);
    // Drinks 5, 6, 7: qty 3, 2, 2 (7 newer than 6)
    insertEntry(bobId, bobId, drinks.get(5), "D5", 3, 200, "APP", base.plusSeconds(40), null, null);
    insertEntry(bobId, bobId, drinks.get(6), "D6", 2, 200, "APP", base.plusSeconds(50), null, null);
    insertEntry(bobId, bobId, drinks.get(7), "D7", 2, 200, "APP", base.plusSeconds(60), null, null);
    // Drinks 8 & 9: qty 1 -> pushed out by LIMIT 8
    insertEntry(bobId, bobId, drinks.get(8), "D8", 1, 200, "APP", base.plusSeconds(70), null, null);
    insertEntry(bobId, bobId, drinks.get(9), "D9", 1, 200, "APP", base.plusSeconds(80), null, null);

    // Exclusions: inactive drink (qty 20), negative net drink, soft-deleted, custom null drink_id
    insertEntry(
        bobId, bobId, inactive, "Inactive", 20, 200, "APP", base.plusSeconds(90), null, null);
    insertEntry(
        bobId, bobId, drinks.get(9), "D9-cancel", -2, 200, "APP", base.plusSeconds(91), null, null);
    insertEntry(
        bobId,
        bobId,
        drinks.get(8),
        "D8-del",
        20,
        200,
        "APP",
        base.plusSeconds(92),
        null,
        base.plusSeconds(95));
    insertEntry(bobId, bobId, null, "Custom", 20, 200, "APP", base.plusSeconds(96), null, null);

    return List.of(
        drinks.get(0),
        drinks.get(2),
        drinks.get(1),
        drinks.get(3),
        drinks.get(4),
        drinks.get(5),
        drinks.get(7),
        drinks.get(6));
  }

  @Test
  void memberCanViewAnotherMembersStand() {
    given()
        .header(DEV_HEADER, bobId)
        .when()
        .get("/api/balances/member/" + aliceId)
        .then()
        .statusCode(200)
        .body("userId", equalTo(aliceId.intValue()))
        .body("totalDueCents", equalTo(3550));
  }

  @Test
  void cleanMemberReturnsZerosAndEmptyLists() {
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/" + cleanMemberId)
        .then()
        .statusCode(200)
        .body("userId", equalTo(cleanMemberId.intValue()))
        .body("openEntriesCents", equalTo(0))
        .body("openEntriesCount", equalTo(0))
        .body("openInvoicesCents", equalTo(0))
        .body("openInvoicesCount", equalTo(0))
        .body("totalDueCents", equalTo(0))
        .body("groupedOpenDrinks", hasSize(0))
        .body("recentOpenEntries", hasSize(0))
        .body("openInvoices", hasSize(0))
        .body("favoriteDrinkIds", hasSize(0));
  }

  @Test
  void pendingCallerIsForbidden() {
    given()
        .header(DEV_HEADER, pendingId)
        .when()
        .get("/api/balances/member/" + aliceId)
        .then()
        .statusCode(403);
  }

  @Test
  void invalidTargetsAndIdsAreRejected() {
    // Targeting pending user -> 400
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/" + pendingId)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_target_user"));

    // Targeting kiosk user -> 400
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/" + kioskId)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_target_user"));

    // Targeting inactive member -> 400
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/" + inactiveMemberId)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_target_user"));

    // Missing user -> 404
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/999999999")
        .then()
        .statusCode(404)
        .body("error.code", equalTo("user_not_found"));

    // Zero / negative userId -> 400
    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/0")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_user_id"));

    given()
        .header(DEV_HEADER, kioskId)
        .when()
        .get("/api/balances/member/-5")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_user_id"));
  }
}
