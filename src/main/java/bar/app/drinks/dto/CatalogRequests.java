package bar.app.drinks.dto;

public final class CatalogRequests {

  private CatalogRequests() {}

  public record CategoryRequest(String name, String color, Integer sortOrder) {}

  public record DrinkRequest(
      Long categoryId,
      String name,
      Integer priceCents,
      String icon,
      Boolean active,
      Integer sortOrder) {}
}
