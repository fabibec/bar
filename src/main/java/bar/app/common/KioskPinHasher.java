package bar.app.common;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.regex.Pattern;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

public final class KioskPinHasher {

  private static final String PREFIX = "pbkdf2_sha256";
  private static final int ITERATIONS = 210_000;
  private static final int SALT_BYTES = 16;
  private static final int KEY_BITS = 256;
  private static final Pattern PIN_PATTERN = Pattern.compile("^[0-9]{4,8}$");
  private static final SecureRandom RANDOM = new SecureRandom();

  private KioskPinHasher() {}

  public static boolean isValidPinFormat(String pin) {
    return pin != null && PIN_PATTERN.matcher(pin).matches();
  }

  public static String hash(String pin) {
    if (!isValidPinFormat(pin)) {
      throw AppException.badRequest("invalid_pin", "PIN must be 4 to 8 digits");
    }
    byte[] salt = new byte[SALT_BYTES];
    RANDOM.nextBytes(salt);
    byte[] derived = derive(pin.toCharArray(), salt, ITERATIONS, KEY_BITS);
    return PREFIX
        + "$"
        + ITERATIONS
        + "$"
        + Base64.getEncoder().encodeToString(salt)
        + "$"
        + Base64.getEncoder().encodeToString(derived);
  }

  public static boolean verify(String pin, String encodedHash) {
    if (!isValidPinFormat(pin) || encodedHash == null || encodedHash.isBlank()) {
      return false;
    }
    String[] parts = encodedHash.split("\\$");
    if (parts.length != 4 || !PREFIX.equals(parts[0])) {
      return false;
    }
    int iterations;
    byte[] salt;
    byte[] expected;
    try {
      iterations = Integer.parseInt(parts[1]);
      if (iterations < 10_000 || iterations > 1_000_000) {
        return false;
      }
      salt = Base64.getDecoder().decode(parts[2]);
      expected = Base64.getDecoder().decode(parts[3]);
    } catch (IllegalArgumentException e) {
      return false;
    }
    if (salt.length < 8 || expected.length == 0) {
      return false;
    }
    byte[] actual = derive(pin.toCharArray(), salt, iterations, expected.length * 8);
    return MessageDigest.isEqual(expected, actual);
  }

  private static byte[] derive(char[] pin, byte[] salt, int iterations, int keyBits) {
    PBEKeySpec spec = new PBEKeySpec(pin, salt, iterations, keyBits);
    try {
      SecretKeyFactory skf = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
      return skf.generateSecret(spec).getEncoded();
    } catch (GeneralSecurityException e) {
      throw AppException.internalError("pin_hash_error", "Failed to hash PIN", e);
    } finally {
      spec.clearPassword();
    }
  }
}
