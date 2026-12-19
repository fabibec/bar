package bar.app.user;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.security.ZitadelClaimsExtractor;
import bar.app.user.entity.DirectoryUserDTO;
import bar.app.user.entity.Role;
import bar.app.user.entity.UserValidation;
import jakarta.json.Json;
import jakarta.json.JsonObject;
import jakarta.ws.rs.core.Response;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

class RoleAndUserValidationTest {

  @Test
  void parsesAllValidRolesCaseInsensitively() {
    assertEquals(Role.PENDING, Role.fromString("pending"));
    assertEquals(Role.MEMBER, Role.fromString("MEMBER"));
    assertEquals(Role.SMARTHOME, Role.fromString("SmartHome"));
    assertEquals(Role.TREASURER, Role.fromString("treasurer"));
    assertEquals(Role.KIOSK, Role.fromString("kiosk"));
    assertEquals(Role.ADMIN, Role.fromString("admin"));
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(
      strings = {
        "   ",
        "superadmin",
        "root",
        "admin ",
        " admin",
        "admin\n",
        "admin; DROP TABLE app_user;--",
        "admin' OR '1'='1",
        "<script>alert(1)</script>",
        "../../admin",
        "member\0admin",
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
      })
  void rejectsInvalidAndMaliciousRoles(String raw) {
    AppException ex = assertThrows(AppException.class, () -> Role.fromString(raw));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_role", ex.code());
  }

  @Test
  void validatesRolesListAndRejectsNullEmptyAndOversized() {
    assertEquals(
        Set.of("member", "treasurer"),
        UserValidation.validateRoles(List.of("MEMBER", "treasurer")));
    assertThrows(AppException.class, () -> UserValidation.validateRoles(null));
    assertThrows(AppException.class, () -> UserValidation.validateRoles(List.of()));
    assertThrows(
        AppException.class, () -> UserValidation.validateRoles(Collections.nCopies(17, "member")));
    assertThrows(
        AppException.class, () -> UserValidation.validateRoles(Arrays.asList("member", null)));
  }

  @ParameterizedTest
  @ValueSource(strings = {"#000000", "#FFFFFF", "#3b82f6", "#AbCdEf"})
  void acceptsValidAvatarHexColors(String color) {
    assertEquals(color, UserValidation.validateAvatarColor(color));
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(
      strings = {
        "3B82F6",
        "#FFF",
        "#1234567",
        "#GGGGGG",
        "red",
        "#3B82F6;background:url(javascript:alert(1))",
        "\" onclick=\"alert(1)",
        "#12345\n"
      })
  void rejectsInvalidAndMaliciousAvatarColors(String color) {
    AppException ex =
        assertThrows(AppException.class, () -> UserValidation.validateAvatarColor(color));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_avatar_color", ex.code());
  }

  @ParameterizedTest
  @NullAndEmptySource
  @ValueSource(
      strings = {
        "   ",
        "abc",
        "-1",
        "0",
        "+1",
        "1;DROP",
        "1 OR 1=1",
        "1.5",
        " 1",
        "1 ",
        "99999999999999999999999999"
      })
  void rejectsMalformedPositiveUserIds(String raw) {
    AppException ex =
        assertThrows(AppException.class, () -> UserValidation.parsePositiveUserId(raw));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_user_id", ex.code());
  }

  @Test
  void acceptsValidPositiveUserIds() {
    assertEquals(1L, UserValidation.parsePositiveUserId("1"));
    assertEquals(42L, UserValidation.parsePositiveUserId("42"));
    assertEquals(
        Long.MAX_VALUE, UserValidation.parsePositiveUserId(String.valueOf(Long.MAX_VALUE)));
  }

  @Test
  void validatesDisplayNameAndEmail() {
    assertEquals("Admin Fabi", UserValidation.validateDisplayName("Admin Fabi"));
    assertThrows(AppException.class, () -> UserValidation.validateDisplayName("   "));
    assertThrows(AppException.class, () -> UserValidation.validateDisplayName("Bad\nName"));
    assertThrows(AppException.class, () -> UserValidation.validateDisplayName("a".repeat(81)));

    assertEquals("fabi@example.com", UserValidation.validateEmail("fabi@example.com"));
    assertThrows(AppException.class, () -> UserValidation.validateEmail("not-an-email"));
    assertThrows(AppException.class, () -> UserValidation.validateEmail("a@b\r\nBcc:x@y.com"));
    assertThrows(AppException.class, () -> UserValidation.validateEmail("<x>@example.com"));
    assertThrows(
        AppException.class, () -> UserValidation.validateEmail("a".repeat(250) + "@b.com"));
  }

  @Test
  void extractsZitadelProjectRoleKeysFromMapAndJsonObject() {
    Map<String, Object> roleMap = new LinkedHashMap<>();
    roleMap.put("admin", Map.of("123456", "bar.zitadel.cloud"));
    roleMap.put("Member", Map.of("123456", "bar.zitadel.cloud"));
    roleMap.put("admin; DROP TABLE app_user", Map.of("1", "x"));

    Set<String> fromMap = ZitadelClaimsExtractor.extractProjectRoleKeys(roleMap);
    assertEquals(Set.of("admin", "member"), fromMap);

    JsonObject jsonRoles =
        Json.createObjectBuilder()
            .add("treasurer", Json.createObjectBuilder().add("123", "org.local"))
            .add("kiosk", Json.createObjectBuilder().add("123", "org.local"))
            .add("invalid_role_xyz", Json.createObjectBuilder().add("123", "org.local"))
            .build();

    Set<String> fromJson = ZitadelClaimsExtractor.extractProjectRoleKeys(jsonRoles);
    assertEquals(Set.of("treasurer", "kiosk"), fromJson);

    assertTrue(ZitadelClaimsExtractor.extractProjectRoleKeys(null).isEmpty());
    assertTrue(ZitadelClaimsExtractor.extractProjectRoleKeys("not-a-map").isEmpty());
    assertTrue(ZitadelClaimsExtractor.extractProjectRoleKeys(List.of("admin")).isEmpty());
  }

  @Test
  void directoryUserDtoExposesNoSensitiveFields() {
    List<String> fields =
        Arrays.stream(DirectoryUserDTO.class.getRecordComponents())
            .map(RecordComponent::getName)
            .toList();
    assertEquals(List.of("id", "displayName", "avatarColor"), fields);
    assertFalse(fields.contains("email"));
    assertFalse(fields.contains("oidcSub"));
    assertFalse(fields.contains("roles"));
  }
}
