package bar.app.kiosk.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record VerifyPinResponse(boolean valid, boolean pinConfigured, Integer attemptsRemaining) {

  public static VerifyPinResponse unconfigured() {
    return new VerifyPinResponse(true, false, null);
  }

  public static VerifyPinResponse success() {
    return new VerifyPinResponse(true, true, null);
  }

  public static VerifyPinResponse failure(int attemptsRemaining) {
    return new VerifyPinResponse(false, true, attemptsRemaining);
  }
}
