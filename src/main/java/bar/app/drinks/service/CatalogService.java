package bar.app.drinks.service;

import bar.app.common.AppException;
import bar.app.drinks.dto.CatalogDTOs.CatalogResponse;
import bar.app.drinks.dto.CatalogDTOs.CategoryDTO;
import bar.app.drinks.dto.CatalogDTOs.DeleteDrinkResponse;
import bar.app.drinks.dto.CatalogDTOs.DrinkDTO;
import bar.app.drinks.dto.CatalogRequests.CategoryRequest;
import bar.app.drinks.dto.CatalogRequests.DrinkRequest;
import bar.app.drinks.entity.Drink;
import bar.app.drinks.entity.DrinkCategory;
import bar.app.drinks.service.CatalogValidation.ValidatedCategory;
import bar.app.drinks.service.CatalogValidation.ValidatedDrink;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceException;
import jakarta.transaction.Transactional;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import org.jboss.logging.Logger;

@ApplicationScoped
public class CatalogService {

  private static final Logger LOG = Logger.getLogger(CatalogService.class);
  private static final String PG_UNIQUE_VIOLATION = "23505";
  private static final int POPULAR_DRINKS_LIMIT = 8;

  private final EntityManager em;

  @Inject
  public CatalogService(EntityManager em) {
    this.em = em;
  }

  public CatalogResponse getCatalog(AppUser caller, boolean includeInactiveRequested) {
    boolean includeInactive = includeInactiveRequested && caller.hasRole(Role.ADMIN);

    List<CategoryDTO> categories =
        em
            .createQuery(
                "SELECT c FROM DrinkCategory c ORDER BY c.sortOrder ASC, c.name ASC",
                DrinkCategory.class)
            .getResultList()
            .stream()
            .map(CatalogService::toCategoryDTO)
            .toList();

    String drinkQuery =
        includeInactive
            ? "SELECT d FROM Drink d ORDER BY d.sortOrder ASC, d.name ASC"
            : "SELECT d FROM Drink d WHERE d.active = true ORDER BY d.sortOrder ASC, d.name ASC";

    List<DrinkDTO> drinks =
        em.createQuery(drinkQuery, Drink.class).getResultList().stream()
            .map(CatalogService::toDrinkDTO)
            .toList();

    List<Long> popularDrinkIds = fetchPopularDrinkIds();

    return new CatalogResponse(categories, drinks, popularDrinkIds);
  }

  private List<Long> fetchPopularDrinkIds() {
    @SuppressWarnings("unchecked")
    List<Object> rows =
        em.createNativeQuery(
                "SELECT e.drink_id "
                    + "FROM drink_entry e "
                    + "JOIN drink d ON d.id = e.drink_id "
                    + "WHERE e.drink_id IS NOT NULL "
                    + "AND e.deleted_at IS NULL "
                    + "AND d.active = true "
                    + "GROUP BY e.drink_id "
                    + "HAVING SUM(e.quantity) > 0 "
                    + "ORDER BY SUM(e.quantity) DESC, MAX(e.created_at) DESC, e.drink_id ASC "
                    + "LIMIT :limit")
            .setParameter("limit", POPULAR_DRINKS_LIMIT)
            .getResultList();

    if (rows.isEmpty()) {
      return List.of();
    }
    List<Long> result = new ArrayList<>(rows.size());
    for (Object row : rows) {
      result.add(((Number) row).longValue());
    }
    return List.copyOf(result);
  }

  @Transactional
  public CategoryDTO createCategory(CategoryRequest request, Long actorUserId) {
    ValidatedCategory valid = CatalogValidation.validateCategory(request);
    assertUniqueCategoryName(valid.name(), null);

    DrinkCategory category = new DrinkCategory();
    category.name = valid.name();
    category.color = valid.color();
    category.sortOrder = valid.sortOrder();
    try {
      category.persistAndFlush();
    } catch (PersistenceException ex) {
      if (isUniqueViolation(ex)) {
        throw AppException.conflict("category_exists", "Category name already exists");
      }
      throw ex;
    }

    LOG.infof(
        "event=catalog_category_created categoryId=%d actorUserId=%s", category.id, actorUserId);
    return toCategoryDTO(category);
  }

  @Transactional
  public CategoryDTO updateCategory(Long id, CategoryRequest request, Long actorUserId) {
    CatalogValidation.requirePositiveId(id, "invalid_category_id", "Category ID");
    ValidatedCategory valid = CatalogValidation.validateCategory(request);

    DrinkCategory category = DrinkCategory.findById(id);
    if (category == null) {
      throw AppException.notFound("category_not_found", "Category not found");
    }
    assertUniqueCategoryName(valid.name(), id);

    category.name = valid.name();
    category.color = valid.color();
    category.sortOrder = valid.sortOrder();
    try {
      em.flush();
    } catch (PersistenceException ex) {
      if (isUniqueViolation(ex)) {
        throw AppException.conflict("category_exists", "Category name already exists");
      }
      throw ex;
    }

    LOG.infof(
        "event=catalog_category_updated categoryId=%d actorUserId=%s", category.id, actorUserId);
    return toCategoryDTO(category);
  }

  @Transactional
  public void deleteCategory(Long id, Long actorUserId) {
    CatalogValidation.requirePositiveId(id, "invalid_category_id", "Category ID");
    DrinkCategory category = DrinkCategory.findById(id);
    if (category == null) {
      throw AppException.notFound("category_not_found", "Category not found");
    }
    category.delete();
    LOG.infof("event=catalog_category_deleted categoryId=%d actorUserId=%s", id, actorUserId);
  }

  @Transactional
  public DrinkDTO createDrink(DrinkRequest request, Long actorUserId) {
    ValidatedDrink valid = CatalogValidation.validateDrink(request, true);
    assertCategoryExistsIfPresent(valid.categoryId());

    Drink drink = new Drink();
    drink.categoryId = valid.categoryId();
    drink.name = valid.name();
    drink.priceCents = valid.priceCents();
    drink.icon = valid.icon();
    drink.active = valid.active();
    drink.sortOrder = valid.sortOrder();
    drink.persist();

    LOG.infof("event=catalog_drink_created drinkId=%d actorUserId=%s", drink.id, actorUserId);
    return toDrinkDTO(drink);
  }

  @Transactional
  public DrinkDTO updateDrink(Long id, DrinkRequest request, Long actorUserId) {
    CatalogValidation.requirePositiveId(id, "invalid_drink_id", "Drink ID");
    ValidatedDrink valid = CatalogValidation.validateDrink(request, false);
    assertCategoryExistsIfPresent(valid.categoryId());

    Drink drink = Drink.findById(id);
    if (drink == null) {
      throw AppException.notFound("drink_not_found", "Drink not found");
    }

    drink.categoryId = valid.categoryId();
    drink.name = valid.name();
    drink.priceCents = valid.priceCents();
    drink.icon = valid.icon();
    if (valid.active() != null) {
      drink.active = valid.active();
    }
    if (valid.sortOrder() != null) {
      drink.sortOrder = valid.sortOrder();
    }

    LOG.infof("event=catalog_drink_updated drinkId=%d actorUserId=%s", drink.id, actorUserId);
    return toDrinkDTO(drink);
  }

  @Transactional
  public DeleteDrinkResponse deleteDrink(Long id, Long actorUserId) {
    CatalogValidation.requirePositiveId(id, "invalid_drink_id", "Drink ID");
    Drink drink = Drink.findById(id);
    if (drink == null) {
      throw AppException.notFound("drink_not_found", "Drink not found");
    }

    Long refCount =
        em.createQuery("SELECT COUNT(e) FROM DrinkEntry e WHERE e.drinkId = :drinkId", Long.class)
            .setParameter("drinkId", id)
            .getSingleResult();

    if (refCount > 0) {
      drink.active = false;
      LOG.infof("event=catalog_drink_deactivated drinkId=%d actorUserId=%s", id, actorUserId);
      return new DeleteDrinkResponse(false, true, toDrinkDTO(drink));
    }

    drink.delete();
    LOG.infof("event=catalog_drink_deleted drinkId=%d actorUserId=%s", id, actorUserId);
    return new DeleteDrinkResponse(true, false, null);
  }

  private void assertUniqueCategoryName(String name, Long excludeId) {
    String jpql =
        excludeId == null
            ? "SELECT COUNT(c) FROM DrinkCategory c WHERE LOWER(c.name) = LOWER(:name)"
            : "SELECT COUNT(c) FROM DrinkCategory c WHERE LOWER(c.name) = LOWER(:name) AND c.id <> :excludeId";
    var query = em.createQuery(jpql, Long.class).setParameter("name", name);
    if (excludeId != null) {
      query.setParameter("excludeId", excludeId);
    }
    if (query.getSingleResult() > 0) {
      throw AppException.conflict("category_exists", "Category name already exists");
    }
  }

  private void assertCategoryExistsIfPresent(Long categoryId) {
    if (categoryId == null) {
      return;
    }
    if (DrinkCategory.findById(categoryId) == null) {
      throw AppException.notFound("category_not_found", "Category not found");
    }
  }

  private static boolean isUniqueViolation(Throwable error) {
    Throwable current = error;
    while (current != null) {
      if (current instanceof SQLException sqlEx
          && PG_UNIQUE_VIOLATION.equals(sqlEx.getSQLState())) {
        return true;
      }
      current = current.getCause();
    }
    return false;
  }

  public static CategoryDTO toCategoryDTO(DrinkCategory c) {
    return new CategoryDTO(c.id, c.name, c.color, c.sortOrder);
  }

  public static DrinkDTO toDrinkDTO(Drink d) {
    return new DrinkDTO(d.id, d.categoryId, d.name, d.priceCents, d.icon, d.active, d.sortOrder);
  }
}
