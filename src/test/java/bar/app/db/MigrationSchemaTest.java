package bar.app.db;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import jakarta.inject.Inject;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.sql.Statement;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

@QuarkusTest
@TestProfile(MigrationSchemaTest.DbOnlyProfile.class)
class MigrationSchemaTest {

  private static final String CHECK_VIOLATION = "23514";

  @Inject DataSource dataSource;

  public static class DbOnlyProfile implements QuarkusTestProfile {
    @Override
    public Map<String, String> getConfigOverrides() {
      return Map.of(
          "quarkus.datasource.devservices.enabled", "true",
          "quarkus.datasource.devservices.image-name", "timescale/timescaledb:latest-pg17",
          "quarkus.flyway.migrate-at-start", "true",
          "quarkus.hibernate-orm.schema-management.strategy", "validate",
          "quarkus.oidc.enabled", "false",
          "quarkus.oidc.auth-server-url", "https://issuer.invalid",
          "quarkus.oidc.client-id", "test-client",
          "quarkus.quinoa.enabled", "false",
          "app.auth.mode", "dev");
    }
  }

  @Test
  void timescaleRetentionPoliciesAreConfiguredFor14Days() throws SQLException {
    try (Connection conn = dataSource.getConnection();
        PreparedStatement ps =
            conn.prepareStatement(
                """
                SELECT hypertable_name, config->>'drop_after' AS drop_after
                FROM timescaledb_information.jobs
                WHERE proc_name = 'policy_retention'
                ORDER BY hypertable_name
                """);
        ResultSet rs = ps.executeQuery()) {
      Set<String> found = new HashSet<>();
      while (rs.next()) {
        String table = rs.getString("hypertable_name");
        String dropAfter = rs.getString("drop_after");
        assertEquals("14 days", dropAfter, "Retention interval mismatch for " + table);
        found.add(table);
      }
      assertEquals(Set.of("climate_sensor_state", "switch_state"), found);
    }
  }

  @Test
  void timescaleCompressionPoliciesRemainPresent() throws SQLException {
    try (Connection conn = dataSource.getConnection();
        PreparedStatement ps =
            conn.prepareStatement(
                """
                SELECT hypertable_name
                FROM timescaledb_information.jobs
                WHERE proc_name = 'policy_compression'
                """);
        ResultSet rs = ps.executeQuery()) {
      Set<String> found = new HashSet<>();
      while (rs.next()) {
        found.add(rs.getString("hypertable_name"));
      }
      assertEquals(Set.of("climate_sensor_state", "switch_state"), found);
    }
  }

  @Test
  void coreTablesAndIndexesExist() throws SQLException {
    Set<String> expectedTables =
        Set.of(
            "heating_config",
            "app_user",
            "app_user_role",
            "drink_category",
            "drink",
            "invoice",
            "drink_entry",
            "payment",
            "email_outbox",
            "activity_log",
            "bar_settings");
    Set<String> expectedIndexes =
        Set.of(
            "idx_drink_entry_target_created",
            "idx_drink_entry_invoice",
            "idx_activity_log_created",
            "idx_invoice_user_status",
            "idx_payment_invoice",
            "idx_email_outbox_created");

    try (Connection conn = dataSource.getConnection()) {
      Set<String> tables =
          queryStrings(conn, "SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
      assertTrue(
          tables.containsAll(expectedTables), "Missing tables: " + diff(expectedTables, tables));

      Set<String> indexes =
          queryStrings(conn, "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'");
      assertTrue(
          indexes.containsAll(expectedIndexes),
          "Missing indexes: " + diff(expectedIndexes, indexes));
    }
  }

  @Test
  void seedDefaultsAreLoadedAndIdempotent() throws SQLException, IOException {
    try (Connection conn = dataSource.getConnection()) {
      conn.setAutoCommit(false);
      try {
        assertEquals(1, count(conn, "SELECT COUNT(*) FROM heating_config WHERE id = 1"));
        assertEquals(1, count(conn, "SELECT COUNT(*) FROM bar_settings WHERE id = 1"));
        int categoriesBefore = count(conn, "SELECT COUNT(*) FROM drink_category");
        int drinksBefore = count(conn, "SELECT COUNT(*) FROM drink");
        assertTrue(categoriesBefore >= 4, "Expected at least 4 starter drink categories");
        assertTrue(drinksBefore >= 9, "Expected at least 9 starter drinks");

        String seedSql = readResource("/db/migration/V2.0.1__Seed_Defaults.sql");
        try (Statement st = conn.createStatement()) {
          st.execute(seedSql);
        }

        assertEquals(categoriesBefore, count(conn, "SELECT COUNT(*) FROM drink_category"));
        assertEquals(drinksBefore, count(conn, "SELECT COUNT(*) FROM drink"));
      } finally {
        conn.rollback();
      }
    }
  }

  @ParameterizedTest
  @ValueSource(strings = {"superadmin", "owner", "", "ADMIN"})
  void rejectsInvalidUserRole(String invalidRole) throws SQLException {
    withRollback(conn -> {
      long userId = insertUser(conn, "role-test-" + invalidRole.hashCode());
      assertCheckViolation(
          conn, "INSERT INTO app_user_role (user_id, role) VALUES (?, ?)", userId, invalidRole);
    });
  }

  @Test
  void acceptsAllAllowedUserRoles() throws SQLException {
    List<String> validRoles =
        List.of("pending", "member", "smarthome", "treasurer", "kiosk", "admin");
    withRollback(conn -> {
      long userId = insertUser(conn, "valid-roles-user");
      try (PreparedStatement ps =
          conn.prepareStatement("INSERT INTO app_user_role (user_id, role) VALUES (?, ?)")) {
        for (String role : validRoles) {
          ps.setLong(1, userId);
          ps.setString(2, role);
          ps.executeUpdate();
        }
      }
      assertEquals(
          validRoles.size(),
          count(conn, "SELECT COUNT(*) FROM app_user_role WHERE user_id = " + userId));
    });
  }

  @ParameterizedTest
  @ValueSource(ints = {0, -1, -500, 100001})
  void rejectsInvalidDrinkPriceCents(int invalidPrice) throws SQLException {
    withRollback(conn ->
        assertCheckViolation(
            conn, "INSERT INTO drink (name, price_cents) VALUES ('Bad Drink', ?)", invalidPrice));
  }

  @ParameterizedTest
  @ValueSource(ints = {0, 21, -21, 100})
  void rejectsInvalidDrinkEntryQuantity(int invalidQty) throws SQLException {
    withRollback(conn -> {
      long userId = insertUser(conn, "qty-test-user");
      assertCheckViolation(
          conn,
          """
          INSERT INTO drink_entry
            (target_user_id, actor_user_id, label, quantity, unit_price_cents, total_cents, source)
          VALUES (?, ?, 'Helles', ?, 200, ?, 'APP')
          """,
          userId,
          userId,
          invalidQty,
          invalidQty * 200);
    });
  }

  @Test
  void allowsNegativeCorrectionQuantityInDrinkEntry() throws SQLException {
    withRollback(conn -> {
      long userId = insertUser(conn, "correction-user");
      try (PreparedStatement ps =
          conn.prepareStatement(
              """
              INSERT INTO drink_entry
                (target_user_id, actor_user_id, label, quantity, unit_price_cents, total_cents, source)
              VALUES (?, ?, 'Helles', -1, 200, -200, 'APP')
              """)) {
        ps.setLong(1, userId);
        ps.setLong(2, userId);
        assertEquals(1, ps.executeUpdate());
      }
    });
  }

  @Test
  void rejectsInvalidDrinkEntrySource() throws SQLException {
    withRollback(conn -> {
      long userId = insertUser(conn, "source-test-user");
      assertCheckViolation(
          conn,
          """
          INSERT INTO drink_entry
            (target_user_id, actor_user_id, label, quantity, unit_price_cents, total_cents, source)
          VALUES (?, ?, 'Helles', 1, 200, 200, 'CLI')
          """,
          userId,
          userId);
    });
  }

  @Test
  void rejectsOutOfRangeHeatingConfig() throws SQLException {
    withRollback(conn -> {
      assertCheckViolation(conn, "UPDATE heating_config SET target_temperature = 9.9 WHERE id = 1");
      assertCheckViolation(
          conn, "UPDATE heating_config SET target_temperature = 30.1 WHERE id = 1");
      assertCheckViolation(conn, "UPDATE heating_config SET hysteresis_c = 0.05 WHERE id = 1");
      assertCheckViolation(conn, "UPDATE heating_config SET hysteresis_c = 3.1 WHERE id = 1");
    });
  }

  @Test
  void rejectsInvalidInvoicePaymentOutboxActivityAndSettingsConstraints() throws SQLException {
    withRollback(conn -> {
      long userId = insertUser(conn, "constraint-user");
      assertCheckViolation(
          conn,
          """
          INSERT INTO invoice (invoice_number, user_id, status, total_cents, due_date)
          VALUES ('INV-BAD-1', ?, 'DRAFT', 100, CURRENT_DATE)
          """,
          userId);
      assertCheckViolation(
          conn,
          """
          INSERT INTO invoice (invoice_number, user_id, status, total_cents, due_date, email_status)
          VALUES ('INV-BAD-2', ?, 'OPEN', 100, CURRENT_DATE, 'PENDING')
          """,
          userId);
      assertCheckViolation(
          conn,
          """
          INSERT INTO invoice (invoice_number, user_id, status, total_cents, due_date)
          VALUES ('INV-BAD-3', ?, 'OPEN', -1, CURRENT_DATE)
          """,
          userId);

      long invoiceId = insertInvoice(conn, userId, "INV-OK-1");
      assertCheckViolation(
          conn, "INSERT INTO payment (invoice_id, amount_cents) VALUES (?, 0)", invoiceId);
      assertCheckViolation(
          conn,
          """
          INSERT INTO email_outbox (recipient_email, subject, html_body, text_body, status)
          VALUES ('a@example.com', 's', '<p>h</p>', 't', 'UNKNOWN')
          """);
      assertCheckViolation(
          conn,
          """
          INSERT INTO activity_log (category, action, summary, source)
          VALUES ('OTHER', 'test', 'bad category', 'APP')
          """);
      assertCheckViolation(
          conn,
          """
          INSERT INTO activity_log (category, action, summary, source)
          VALUES ('SYSTEM', 'test', 'bad source', 'WEB')
          """);
      assertCheckViolation(conn, "INSERT INTO bar_settings (id) VALUES (2)");
      assertCheckViolation(conn, "UPDATE bar_settings SET invoice_due_days = 0 WHERE id = 1");
      assertCheckViolation(conn, "UPDATE bar_settings SET invoice_due_days = 91 WHERE id = 1");
    });
  }

  private void withRollback(SqlAction action) throws SQLException {
    try (Connection conn = dataSource.getConnection()) {
      conn.setAutoCommit(false);
      try {
        action.run(conn);
      } finally {
        conn.rollback();
      }
    }
  }

  private long insertUser(Connection conn, String username) throws SQLException {
    try (PreparedStatement ps =
        conn.prepareStatement(
            "INSERT INTO app_user (username, display_name) VALUES (?, ?) RETURNING id")) {
      ps.setString(1, username);
      ps.setString(2, username);
      try (ResultSet rs = ps.executeQuery()) {
        assertTrue(rs.next());
        return rs.getLong(1);
      }
    }
  }

  private long insertInvoice(Connection conn, long userId, String number) throws SQLException {
    try (PreparedStatement ps =
        conn.prepareStatement(
            """
            INSERT INTO invoice (invoice_number, user_id, status, total_cents, due_date)
            VALUES (?, ?, 'OPEN', 500, CURRENT_DATE)
            RETURNING id
            """)) {
      ps.setString(1, number);
      ps.setLong(2, userId);
      try (ResultSet rs = ps.executeQuery()) {
        assertTrue(rs.next());
        return rs.getLong(1);
      }
    }
  }

  private void assertCheckViolation(Connection conn, String sql, Object... params)
      throws SQLException {
    Savepoint sp = conn.setSavepoint();
    SQLException ex =
        assertThrows(
            SQLException.class,
            () -> {
              try (PreparedStatement ps = conn.prepareStatement(sql)) {
                for (int i = 0; i < params.length; i++) {
                  ps.setObject(i + 1, params[i]);
                }
                ps.executeUpdate();
              }
            });
    conn.rollback(sp);
    assertEquals(CHECK_VIOLATION, ex.getSQLState(), "Unexpected SQLState: " + ex.getMessage());
  }

  private Set<String> queryStrings(Connection conn, String sql) throws SQLException {
    Set<String> result = new HashSet<>();
    try (PreparedStatement ps = conn.prepareStatement(sql);
        ResultSet rs = ps.executeQuery()) {
      while (rs.next()) {
        result.add(rs.getString(1));
      }
    }
    return result;
  }

  private int count(Connection conn, String sql) throws SQLException {
    try (PreparedStatement ps = conn.prepareStatement(sql);
        ResultSet rs = ps.executeQuery()) {
      assertTrue(rs.next());
      return rs.getInt(1);
    }
  }

  private Set<String> diff(Set<String> expected, Set<String> actual) {
    Set<String> missing = new HashSet<>(expected);
    missing.removeAll(actual);
    return missing;
  }

  private String readResource(String path) throws IOException {
    try (InputStream in = MigrationSchemaTest.class.getResourceAsStream(path)) {
      if (in == null) {
        throw new IOException("Resource not found: " + path);
      }
      return new String(in.readAllBytes(), StandardCharsets.UTF_8);
    }
  }

  @FunctionalInterface
  private interface SqlAction {
    void run(Connection conn) throws SQLException;
  }
}
