package bar.app.config;

public record ConfigDTO(
    String authMode,
    String zitadelIssuer,
    String zitadelClientId,
    String zitadelScope,
    String barName,
    boolean passwordLoginEnabled,
    boolean registrationEnabled,
    boolean googleLoginEnabled,
    boolean passkeyLoginEnabled) {}
