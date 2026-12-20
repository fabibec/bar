package bar.app.common;

import io.quarkus.runtime.annotations.RegisterForReflection;

@RegisterForReflection
public record ErrorResponse(ErrorDetail error) {

  @RegisterForReflection
  public record ErrorDetail(String code, String message) {}

  public static ErrorResponse of(String code, String message) {
    return new ErrorResponse(new ErrorDetail(code, message));
  }
}
