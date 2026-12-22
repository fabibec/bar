package bar.app.drinks.service;

import bar.app.activity.service.ActivityService;
import bar.app.common.AppException;
import bar.app.drinks.dto.DrinkEntryDTO;
import bar.app.drinks.dto.DrinkEntryRequests.CreateDrinkEntryRequest;
import bar.app.drinks.entity.Drink;
import bar.app.drinks.entity.DrinkEntry;
import bar.app.drinks.service.DrinkEntryValidation.ValidatedEntryInput;
import bar.app.user.entity.AppUser;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.TypedQuery;
import jakarta.transaction.Transactional;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class DrinkEntryService {

  private static final Logger LOG = Logger.getLogger(DrinkEntryService.class);

  private final EntityManager em;
  private final ActivityService activityService;

  @Inject
  public DrinkEntryService(EntityManager em, ActivityService activityService) {
    this.em = em;
    this.activityService = activityService;
  }

  public record ResolvedLineItem(String label, int unitPriceCents, int totalCents) {}

  @Transactional
  public DrinkEntryDTO createEntry(CreateDrinkEntryRequest request, AppUser caller) {
    ValidatedEntryInput input = DrinkEntryValidation.validateCreateRequest(request, caller);

    // Lock the target user row on removals so concurrent decrements cannot race below zero.
    AppUser target =
        input.quantity() < 0
            ? em.find(AppUser.class, input.targetUserId(), LockModeType.PESSIMISTIC_WRITE)
            : AppUser.findById(input.targetUserId());
    DrinkEntryValidation.validateTargetUser(target);

    Drink drink = null;
    if (input.drinkId() != null) {
      drink = Drink.findById(input.drinkId());
    }
    ResolvedLineItem lineItem = resolveLineItem(input, drink);

    if (input.quantity() < 0) {
      if (input.drinkId() == null) {
        throw AppException.badRequest(
            "negative_custom_entry_not_allowed",
            "Freie Ausgaben müssen eine positive Anzahl haben");
      }
      long currentOpenQty = fetchOpenDrinkQuantity(target.id, input.drinkId());
      if (currentOpenQty <= 0 || currentOpenQty + input.quantity() < 0) {
        LOG.warnf(
            "event=drink_entry_negative_rejected actorUserId=%d targetUserId=%d drinkId=%d openQty=%d requestedQty=%d",
            caller.id, target.id, input.drinkId(), currentOpenQty, input.quantity());
        throw AppException.badRequest(
            "negative_quantity_not_allowed",
            currentOpenQty <= 0
                ? "Kein offener Eintrag für " + lineItem.label() + " zum Entfernen vorhanden"
                : "Es können maximal "
                    + currentOpenQty
                    + "× "
                    + lineItem.label()
                    + " entfernt werden");
      }
    }

    DrinkEntry entry = new DrinkEntry();
    entry.targetUserId = target.id;
    entry.actorUserId = caller.id;
    entry.drinkId = drink == null ? null : drink.id;
    entry.label = lineItem.label();
    entry.quantity = input.quantity();
    entry.unitPriceCents = lineItem.unitPriceCents();
    entry.totalCents = lineItem.totalCents();
    entry.source = input.source();
    entry.note = input.note();
    entry.createdAt = Instant.now();
    entry.persist();

    String action = entry.quantity > 0 ? "ADD" : "REMOVE";
    String summary =
        formatEntrySummary(caller.displayName, target.displayName, entry.quantity, entry.label);
    String metadata =
        "{\"entryId\":"
            + entry.id
            + ",\"quantity\":"
            + entry.quantity
            + ",\"unitPriceCents\":"
            + entry.unitPriceCents
            + ",\"totalCents\":"
            + entry.totalCents
            + "}";
    activityService.record("DRINK", action, caller.id, target.id, summary, entry.source, metadata);

    LOG.infof(
        "event=drink_entry_created entryId=%d actorUserId=%d targetUserId=%d quantity=%d totalCents=%d source=%s",
        entry.id, caller.id, target.id, entry.quantity, entry.totalCents, entry.source);

    return toDTO(entry, target.displayName, caller.displayName);
  }

  public List<DrinkEntryDTO> listEntries(
      String rawUserId, String rawFrom, String rawTo, boolean onlyOpen, String rawLimit) {
    Long userId =
        DrinkEntryValidation.parseOptionalPositiveId(rawUserId, "invalid_user_id", "Benutzer-ID");
    Instant from = DrinkEntryValidation.parseInstant(rawFrom, "Startdatum");
    Instant to = DrinkEntryValidation.parseInstant(rawTo, "Enddatum");
    DrinkEntryValidation.validateDateRange(from, to);
    int limit = DrinkEntryValidation.parseLimit(rawLimit, DrinkEntryValidation.DEFAULT_LIST_LIMIT);

    StringBuilder jpql = new StringBuilder("SELECT e FROM DrinkEntry e WHERE e.deletedAt IS NULL");
    Map<String, Object> params = new HashMap<>();

    if (userId != null) {
      jpql.append(" AND e.targetUserId = :userId");
      params.put("userId", userId);
    }
    if (from != null) {
      jpql.append(" AND e.createdAt >= :from");
      params.put("from", from);
    }
    if (to != null) {
      jpql.append(" AND e.createdAt <= :to");
      params.put("to", to);
    }
    if (onlyOpen) {
      jpql.append(" AND e.invoiceId IS NULL");
    }

    jpql.append(" ORDER BY e.createdAt DESC, e.id DESC");

    TypedQuery<DrinkEntry> query = em.createQuery(jpql.toString(), DrinkEntry.class);
    params.forEach(query::setParameter);
    query.setMaxResults(limit);

    List<DrinkEntry> rows = query.getResultList();
    Map<Long, String> displayNames = loadDisplayNames(rows);

    return rows.stream()
        .map(e -> toDTO(e, displayNames.get(e.targetUserId), displayNames.get(e.actorUserId)))
        .toList();
  }

  @Transactional
  public void deleteEntry(Long id, AppUser caller) {
    CatalogValidation.requirePositiveId(id, "invalid_entry_id", "Eintrags-ID");
    DrinkEntry entry = DrinkEntry.findById(id);
    if (entry == null || entry.deletedAt != null) {
      throw AppException.notFound("entry_not_found", "Eintrag nicht gefunden");
    }

    Instant now = Instant.now();
    DrinkEntryValidation.assertCanDelete(caller, entry, now);

    entry.deletedAt = now;
    entry.deletedBy = caller.id;

    AppUser target = AppUser.findById(entry.targetUserId);
    String targetName = target == null ? ("User #" + entry.targetUserId) : target.displayName;
    String summary = formatUndoSummary(caller.displayName, targetName, entry.quantity, entry.label);
    String metadata = "{\"entryId\":" + entry.id + ",\"quantity\":" + entry.quantity + "}";
    activityService.record(
        "DRINK", "UNDO", caller.id, entry.targetUserId, summary, entry.source, metadata);

    LOG.infof(
        "event=drink_entry_deleted entryId=%d actorUserId=%d targetUserId=%d",
        entry.id, caller.id, entry.targetUserId);
  }

  public static ResolvedLineItem resolveLineItem(ValidatedEntryInput input, Drink drink) {
    String label;
    int unitPriceCents;
    if (input.drinkId() != null) {
      if (drink == null) {
        throw AppException.notFound("drink_not_found", "Getränk nicht gefunden");
      }
      if (!drink.active) {
        throw AppException.badRequest("drink_inactive", "Dieses Getränk ist derzeit deaktiviert");
      }
      label = drink.name;
      unitPriceCents = drink.priceCents;
    } else {
      label = input.customLabel();
      unitPriceCents = input.customPriceCents();
    }
    int totalCents;
    try {
      totalCents = Math.multiplyExact(input.quantity(), unitPriceCents);
    } catch (ArithmeticException ex) {
      throw AppException.badRequest("price_overflow", "Gesamtbetrag ist zu groß");
    }
    return new ResolvedLineItem(label, unitPriceCents, totalCents);
  }

  public static String formatEntrySummary(
      String actorDisplayName, String targetDisplayName, int quantity, String label) {
    String verb = quantity > 0 ? "eingetragen" : "entfernt";
    return actorDisplayName
        + " hat "
        + targetDisplayName
        + " "
        + Math.abs(quantity)
        + "× "
        + label
        + " "
        + verb;
  }

  public static String formatUndoSummary(
      String actorDisplayName, String targetDisplayName, int quantity, String label) {
    return actorDisplayName
        + " hat Eintrag von "
        + targetDisplayName
        + " ("
        + Math.abs(quantity)
        + "× "
        + label
        + ") storniert";
  }

  private long fetchOpenDrinkQuantity(Long targetUserId, Long drinkId) {
    Long openQty =
        em.createQuery(
                "SELECT COALESCE(SUM(e.quantity), 0) FROM DrinkEntry e "
                    + "WHERE e.targetUserId = :targetUserId "
                    + "AND e.drinkId = :drinkId "
                    + "AND e.invoiceId IS NULL "
                    + "AND e.deletedAt IS NULL",
                Long.class)
            .setParameter("targetUserId", targetUserId)
            .setParameter("drinkId", drinkId)
            .getSingleResult();
    return openQty == null ? 0L : openQty;
  }

  private Map<Long, String> loadDisplayNames(List<DrinkEntry> rows) {
    Set<Long> userIds = new HashSet<>();
    for (DrinkEntry row : rows) {
      userIds.add(row.targetUserId);
      userIds.add(row.actorUserId);
    }
    if (userIds.isEmpty()) {
      return Map.of();
    }
    List<AppUser> users =
        em.createQuery("SELECT u FROM AppUser u WHERE u.id IN :ids", AppUser.class)
            .setParameter("ids", userIds)
            .getResultList();
    Map<Long, String> map = new HashMap<>(users.size());
    for (AppUser user : users) {
      map.put(user.id, user.displayName);
    }
    return map;
  }

  private static DrinkEntryDTO toDTO(
      DrinkEntry e, String targetDisplayName, String actorDisplayName) {
    return new DrinkEntryDTO(
        e.id,
        e.targetUserId,
        targetDisplayName,
        e.actorUserId,
        actorDisplayName,
        e.drinkId,
        e.label,
        e.quantity,
        e.unitPriceCents,
        e.totalCents,
        e.source,
        e.note,
        e.invoiceId,
        e.createdAt);
  }
}
