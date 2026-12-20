package bar.app.billing;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.greaterThan;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.quarkus.test.junit.QuarkusTest;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

@QuarkusTest
class InvoiceLifecycleTest {

  private static final String DEV_HEADER = "X-Dev-User-Id";

  @Inject EntityManager em;

  private Long adminId;
  private Long treasurerId;
  private Long aliceId;
  private Long bobId;

  @BeforeEach
  @Transactional
  void setupUsersAndResetData() {
    String suffix = UUID.randomUUID().toString().substring(0, 8);
    em.createNativeStatement("DELETE FROM email_outbox").execute();
    em.createNativeStatement("DELETE FROM payment").execute();
    em.createNativeStatement("DELETE FROM drink_entry").execute();
    em.createNativeStatement("DELETE FROM invoice").execute();
    em.createNativeStatement("DELETE FROM activity_log").execute();
    em.createNativeStatement(
            "UPDATE bar_settings SET bar_name = 'Die Bar', paypal_me_template = '', iban = '', "
                + "account_holder = '', invoice_due_days = 14, email_from_name = 'Die Bar Kasse', "
                + "email_intro = 'Hier ist deine aktuelle Getränkeabrechnung.', kiosk_pin_hash = NULL "
                + "WHERE id = 1")
        .execute();

    adminId =
        insertUser(
            "admin-" + suffix, "Admin User", "admin-" + suffix + "@example.org", "admin", "member");
    treasurerId =
        insertUser(
            "treasurer-" + suffix,
            "Treasurer User",
            "treasurer-" + suffix + "@example.org",
            "treasurer",
            "member");
    aliceId = insertUser("alice-" + suffix, "Alice", "alice-" + suffix + "@example.org", "member");
    bobId = insertUser("bob-" + suffix, "Bob", "bob-" + suffix + "@example.org", "member");
  }

  private Long insertUser(String username, String displayName, String email, String... roles) {
    Long userId =
        ((Number)
                em.createNativeQuery(
                        "INSERT INTO app_user (username, display_name, email, active) "
                            + "VALUES (:username, :displayName, :email, true) RETURNING id")
                    .setParameter("username", username)
                    .setParameter("displayName", displayName)
                    .setParameter("email", email)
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

  @Transactional
  Long insertEntry(
      Long targetUserId, Long actorUserId, String label, int quantity, int unitPriceCents) {
    int total = quantity * unitPriceCents;
    return ((Number)
            em.createNativeQuery(
                    "INSERT INTO drink_entry (target_user_id, actor_user_id, label, quantity, "
                        + "unit_price_cents, total_cents, source) "
                        + "VALUES (:target, :actor, :label, :qty, :unit, :total, 'APP') RETURNING id")
                .setParameter("target", targetUserId)
                .setParameter("actor", actorUserId)
                .setParameter("label", label)
                .setParameter("qty", quantity)
                .setParameter("unit", unitPriceCents)
                .setParameter("total", total)
                .ofType(Long.class)
                .getSingleResult())
        .longValue();
  }

  @Test
  void fullInvoiceLifecyclePaymentVoidAndOutbox() {
    // Configure settings as admin
    given()
        .header(DEV_HEADER, adminId)
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "barName", "Test Bar",
                "paypalMeTemplate", "https://paypal.me/testbar",
                "iban", "DE89370400440532013000",
                "accountHolder", "Bar Verein",
                "invoiceDueDays", 10,
                "emailFromName", "Test Bar Kasse",
                "emailIntro", "Danke für deinen Besuch!",
                "newKioskPin", "1234"))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(200)
        .body("barName", equalTo("Test Bar"))
        .body("kioskPinConfigured", equalTo(true))
        .body("kioskPinHash", equalTo(null));

    // Verify GET /api/settings never leaks hash
    String settingsJson =
        given()
            .header(DEV_HEADER, treasurerId)
            .when()
            .get("/api/settings")
            .then()
            .statusCode(200)
            .body("kioskPinConfigured", equalTo(true))
            .extract()
            .asString();
    assertFalse(settingsJson.contains("pbkdf2_sha256"));
    assertFalse(settingsJson.contains("kioskPinHash"));

    // Seed entries for Alice (including XSS payload in label) and Bob
    insertEntry(aliceId, aliceId, "Helles", 2, 200);
    insertEntry(aliceId, aliceId, "<script>alert(1)</script>", 1, 450);
    insertEntry(bobId, bobId, "Cola", 1, 150);

    // Check Alice's balance before invoicing
    given()
        .header(DEV_HEADER, aliceId)
        .when()
        .get("/api/balances/me")
        .then()
        .statusCode(200)
        .body("openEntriesCents", equalTo(850))
        .body("openEntriesCount", equalTo(2))
        .body("openInvoicesCents", equalTo(0))
        .body("totalDueCents", equalTo(850));

    // Run invoices for all users
    Response runResponse =
        given()
            .header(DEV_HEADER, treasurerId)
            .contentType(ContentType.JSON)
            .body(Map.of("note", "Monatsabrechnung"))
            .when()
            .post("/api/invoices/run")
            .then()
            .statusCode(200)
            .body("createdCount", equalTo(2))
            .body("totalCents", equalTo(1000))
            .extract()
            .response();

    List<Map<String, Object>> createdInvoices = runResponse.jsonPath().getList("invoices");
    Long aliceInvoiceId =
        createdInvoices.stream()
            .filter(m -> ((Number) m.get("userId")).longValue() == aliceId)
            .map(m -> ((Number) m.get("id")).longValue())
            .findFirst()
            .orElseThrow();
    Long bobInvoiceId =
        createdInvoices.stream()
            .filter(m -> ((Number) m.get("userId")).longValue() == bobId)
            .map(m -> ((Number) m.get("id")).longValue())
            .findFirst()
            .orElseThrow();

    // Double-billing prevention: running invoice run again creates 0 invoices
    given()
        .header(DEV_HEADER, treasurerId)
        .contentType(ContentType.JSON)
        .body(Map.of())
        .when()
        .post("/api/invoices/run")
        .then()
        .statusCode(200)
        .body("createdCount", equalTo(0))
        .body("totalCents", equalTo(0));

    // Alice can view her own invoice detail with PayPal URL and IBAN
    given()
        .header(DEV_HEADER, aliceId)
        .when()
        .get("/api/invoices/" + aliceInvoiceId)
        .then()
        .statusCode(200)
        .body("totalCents", equalTo(850))
        .body("remainingCents", equalTo(850))
        .body("paypalUrl", equalTo("https://paypal.me/testbar/8.50EUR"))
        .body("iban", equalTo("DE89370400440532013000"))
        .body("accountHolder", equalTo("Bar Verein"));

    // RBAC: Alice cannot view Bob's invoice or treasurer endpoints
    given()
        .header(DEV_HEADER, aliceId)
        .when()
        .get("/api/invoices/" + bobInvoiceId)
        .then()
        .statusCode(403);
    given()
        .header(DEV_HEADER, aliceId)
        .when()
        .get("/api/invoices?userId=" + bobId)
        .then()
        .statusCode(403);
    given().header(DEV_HEADER, aliceId).when().get("/api/balances").then().statusCode(403);
    given().header(DEV_HEADER, aliceId).when().get("/api/outbox").then().statusCode(403);
    given().header(DEV_HEADER, aliceId).when().get("/api/settings").then().statusCode(403);
    given()
        .header(DEV_HEADER, treasurerId)
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Hack", "invoiceDueDays", 14))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(403);

    // Send email in dev mode -> QUEUED in outbox, HTML escaped
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .post("/api/invoices/" + aliceInvoiceId + "/send-email")
        .then()
        .statusCode(200)
        .body("status", equalTo("QUEUED"))
        .body("htmlBody", not(containsString("<script>")))
        .body("htmlBody", containsString("&lt;script&gt;alert(1)&lt;/script&gt;"))
        .body("htmlBody", containsString("https://paypal.me/testbar/8.50EUR"))
        .body("htmlBody", containsString("DE89370400440532013000"));

    // Verify outbox lists it
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .get("/api/outbox?limit=10")
        .then()
        .statusCode(200)
        .body("size()", greaterThan(0))
        .body("invoiceId", hasItem(aliceInvoiceId.intValue()));

    // Partial payment on Alice's invoice
    Response pay1Resp =
        given()
            .header(DEV_HEADER, treasurerId)
            .contentType(ContentType.JSON)
            .body(Map.of("amountCents", 350, "method", "PAYPAL", "note", "Teilzahlung"))
            .when()
            .post("/api/invoices/" + aliceInvoiceId + "/payments")
            .then()
            .statusCode(200)
            .body("status", equalTo("OPEN"))
            .body("paidCents", equalTo(350))
            .body("remainingCents", equalTo(500))
            .extract()
            .response();
    Long payment1Id =
        ((Number) pay1Resp.jsonPath().getList("payments", Map.class).get(0).get("id")).longValue();

    // Balance reflects remaining unpaid amount on open invoice (500 cents)
    given()
        .header(DEV_HEADER, aliceId)
        .when()
        .get("/api/balances/me")
        .then()
        .statusCode(200)
        .body("openEntriesCents", equalTo(0))
        .body("openInvoicesCents", equalTo(500))
        .body("totalDueCents", equalTo(500));

    // Overpayment rejected
    given()
        .header(DEV_HEADER, treasurerId)
        .contentType(ContentType.JSON)
        .body(Map.of("amountCents", 501, "method", "CASH"))
        .when()
        .post("/api/invoices/" + aliceInvoiceId + "/payments")
        .then()
        .statusCode(400);

    // Void rejected when payments exist
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .post("/api/invoices/" + aliceInvoiceId + "/void")
        .then()
        .statusCode(409);

    // Remaining payment transitions invoice to PAID
    given()
        .header(DEV_HEADER, treasurerId)
        .contentType(ContentType.JSON)
        .body(Map.of("amountCents", 500, "method", "BANK"))
        .when()
        .post("/api/invoices/" + aliceInvoiceId + "/payments")
        .then()
        .statusCode(200)
        .body("status", equalTo("PAID"))
        .body("paidCents", equalTo(850))
        .body("remainingCents", equalTo(0));

    // Delete first payment reopens invoice to OPEN
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .delete("/api/invoices/" + aliceInvoiceId + "/payments/" + payment1Id)
        .then()
        .statusCode(200)
        .body("status", equalTo("OPEN"))
        .body("paidCents", equalTo(500))
        .body("remainingCents", equalTo(350));

    // Void Bob's unpaid invoice unlinks entries so they appear in open balance again
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .post("/api/invoices/" + bobInvoiceId + "/void")
        .then()
        .statusCode(200)
        .body("status", equalTo("VOID"));

    // Voiding again returns 409
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .post("/api/invoices/" + bobInvoiceId + "/void")
        .then()
        .statusCode(409);

    // Sending email for void invoice returns 400
    given()
        .header(DEV_HEADER, treasurerId)
        .when()
        .post("/api/invoices/" + bobInvoiceId + "/send-email")
        .then()
        .statusCode(400);

    // Bob's entry is open again and can be re-invoiced
    given()
        .header(DEV_HEADER, bobId)
        .when()
        .get("/api/balances/me")
        .then()
        .statusCode(200)
        .body("openEntriesCents", equalTo(150))
        .body("openInvoicesCents", equalTo(0));

    Response reRun =
        given()
            .header(DEV_HEADER, treasurerId)
            .contentType(ContentType.JSON)
            .body(Map.of("userIds", List.of(bobId)))
            .when()
            .post("/api/invoices/run")
            .then()
            .statusCode(200)
            .body("createdCount", equalTo(1))
            .body("totalCents", equalTo(150))
            .extract()
            .response();
    assertNotNull(reRun.jsonPath().getString("invoices[0].invoiceNumber"));
    assertTrue(reRun.jsonPath().getString("invoices[0].invoiceNumber").startsWith("BAR-"));

    // Clear Kiosk PIN
    given()
        .header(DEV_HEADER, adminId)
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Test Bar", "invoiceDueDays", 14, "clearKioskPin", true))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(200)
        .body("kioskPinConfigured", equalTo(false));

    // Reject invalid PayPal URL
    given()
        .header(DEV_HEADER, adminId)
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "barName", "Test Bar",
                "invoiceDueDays", 14,
                "paypalMeTemplate", "javascript:alert(1)"))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(400);

    // Verify activity log recorded key events
    long logCount =
        ((Number)
                em.createNativeQuery("SELECT COUNT(*) FROM activity_log")
                    .ofType(Long.class)
                    .getSingleResult())
            .longValue();
    assertEquals(true, logCount >= 6);
  }
}
