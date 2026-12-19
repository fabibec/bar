package bar.app.drinks.dto;

public final class DrinkEntryRequests {

  private DrinkEntryRequests() {}

  public record CreateDrinkEntryRequest(
      Long targetUserId,
      Long drinkId,
      Integer quantity,
      String source,
      String note,
      String customLabel,
      Integer customPriceCents) {}
}
