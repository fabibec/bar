package bar.app.drinks.dto;

import java.util.List;

public final class CatalogDTOs {

  private CatalogDTOs() {}

  public record CategoryDTO(Long id, String name, String color, int sortOrder) {}

  public record DrinkDTO(
      Long id,
      Long categoryId,
      String name,
      int priceCents,
      String icon,
      boolean active,
      int sortOrder) {}

  public record CatalogResponse(
      List<CategoryDTO> categories, List<DrinkDTO> drinks, List<Long> popularDrinkIds) {}

  public record DeleteDrinkResponse(boolean deleted, boolean deactivated, DrinkDTO drink) {}
}
