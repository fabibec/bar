package bar.app.activity.service;

import bar.app.activity.dto.ActivityLogDTO;
import bar.app.activity.entity.ActivityCategory;
import bar.app.activity.entity.ActivityLog;
import bar.app.activity.entity.ActivitySource;
import bar.app.common.AppException;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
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
public class ActivityService {

  private static final Logger LOG = Logger.getLogger(ActivityService.class);

  public static final int DEFAULT_LIMIT = 50;
  public static final int MIN_LIMIT = 1;
  public static final int MAX_LIMIT = 200;
  private static final int MAX_ACTION_LENGTH = 64;
  private static final int MAX_SUMMARY_LENGTH = 500;
  private static final int MAX_METADATA_LENGTH = 4000;

  private final EntityManager em;

  @Inject
  public ActivityService(EntityManager em) {
    this.em = em;
  }

  @Transactional
  public ActivityLog record(
      String category,
      String action,
      Long actorUserId,
      Long targetUserId,
      String summary,
      String source,
      String metadataJson) {
    ActivityCategory validatedCategory = ActivityCategory.fromString(category);
    ActivitySource validatedSource =
        source == null || source.isBlank() ? ActivitySource.APP : ActivitySource.fromString(source);
    String cleanAction = sanitizeAction(action);
    String cleanSummary = sanitizeSummary(summary);
    String cleanMetadata = sanitizeMetadata(metadataJson);

    ActivityLog entry = new ActivityLog();
    entry.category = validatedCategory.name();
    entry.action = cleanAction;
    entry.actorUserId = actorUserId;
    entry.targetUserId = targetUserId;
    entry.summary = cleanSummary;
    entry.source = validatedSource.name();
    entry.metadataJson = cleanMetadata;
    entry.createdAt = Instant.now();
    entry.persist();

    // Never log emails, secrets, PINs, or raw metadata payloads.
    LOG.infof(
        "event=activity_recorded category=%s action=%s source=%s actorUserId=%s targetUserId=%s",
        entry.category, entry.action, entry.source, entry.actorUserId, entry.targetUserId);
    return entry;
  }

  public List<ActivityLogDTO> list(
      AppUser caller, String rawLimit, String rawCategory, String rawUserId) {
    int limit = parseLimit(rawLimit);
    ActivityCategory categoryFilter = ActivityCategory.parseOptional(rawCategory);
    Long userIdFilter = parseOptionalPositiveId(rawUserId);

    boolean privileged = caller.hasRole(Role.ADMIN) || caller.hasRole(Role.TREASURER);
    boolean isMember = caller.hasRole(Role.MEMBER);
    boolean isKiosk = caller.hasRole(Role.KIOSK);

    if (!privileged && !isMember && !isKiosk) {
      return List.of();
    }

    StringBuilder jpql = new StringBuilder("SELECT a FROM ActivityLog a WHERE 1=1");
    Map<String, Object> params = new HashMap<>();

    if (categoryFilter != null) {
      jpql.append(" AND a.category = :categoryFilter");
      params.put("categoryFilter", categoryFilter.name());
    }

    if (userIdFilter != null) {
      jpql.append(" AND (a.targetUserId = :userIdFilter OR a.actorUserId = :userIdFilter)");
      params.put("userIdFilter", userIdFilter);
    }

    if (!privileged) {
      if (isMember) {
        jpql.append(
            " AND (a.category = 'DRINK' OR (a.category IN ('INVOICE', 'PAYMENT') AND a.targetUserId = :callerId))");
        params.put("callerId", caller.id);
      } else {
        jpql.append(" AND a.category = 'DRINK'");
      }
    }

    jpql.append(" ORDER BY a.createdAt DESC, a.id DESC");

    TypedQuery<ActivityLog> query = em.createQuery(jpql.toString(), ActivityLog.class);
    params.forEach(query::setParameter);
    query.setMaxResults(limit);

    List<ActivityLog> rows = query.getResultList();
    Map<Long, String> displayNames = loadDisplayNames(rows);

    return rows.stream()
        .map(row ->
            new ActivityLogDTO(
                row.id,
                row.category,
                row.action,
                row.actorUserId,
                row.actorUserId == null ? null : displayNames.get(row.actorUserId),
                row.targetUserId,
                row.targetUserId == null ? null : displayNames.get(row.targetUserId),
                row.summary,
                row.metadataJson,
                row.source,
                row.createdAt))
        .toList();
  }

  public static boolean canView(AppUser caller, String category, Long targetUserId) {
    if (caller == null || category == null) {
      return false;
    }
    if (caller.hasRole(Role.ADMIN) || caller.hasRole(Role.TREASURER)) {
      return true;
    }
    if (caller.hasRole(Role.MEMBER)) {
      if (ActivityCategory.DRINK.name().equals(category)) {
        return true;
      }
      return (ActivityCategory.INVOICE.name().equals(category)
              || ActivityCategory.PAYMENT.name().equals(category))
          && caller.id != null
          && caller.id.equals(targetUserId);
    }
    if (caller.hasRole(Role.KIOSK)) {
      return ActivityCategory.DRINK.name().equals(category);
    }
    return false;
  }

  public static int parseLimit(String rawLimit) {
    if (rawLimit == null || rawLimit.isBlank()) {
      return DEFAULT_LIMIT;
    }
    int parsed;
    try {
      parsed = Integer.parseInt(rawLimit.trim());
    } catch (NumberFormatException e) {
      throw AppException.badRequest("invalid_limit", "Limit muss eine Ganzzahl sein");
    }
    if (parsed < MIN_LIMIT) {
      return MIN_LIMIT;
    }
    return Math.min(parsed, MAX_LIMIT);
  }

  public static Long parseOptionalPositiveId(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      long id = Long.parseLong(raw.trim());
      if (id <= 0) {
        throw AppException.badRequest(
            "invalid_user_id", "Benutzer-ID muss eine positive Ganzzahl sein");
      }
      return id;
    } catch (NumberFormatException e) {
      throw AppException.badRequest(
          "invalid_user_id", "Benutzer-ID muss eine positive Ganzzahl sein");
    }
  }

  public static String sanitizeAction(String action) {
    if (action == null) {
      throw AppException.badRequest("invalid_action", "Aktivitätsaktion ist erforderlich");
    }
    String stripped = stripControlChars(action).trim();
    if (stripped.isEmpty() || stripped.length() > MAX_ACTION_LENGTH) {
      throw AppException.badRequest(
          "invalid_action",
          "Aktivitätsaktion muss 1 bis " + MAX_ACTION_LENGTH + " Zeichen lang sein");
    }
    return stripped;
  }

  public static String sanitizeSummary(String summary) {
    if (summary == null) {
      throw AppException.badRequest(
          "invalid_summary", "Aktivitätszusammenfassung ist erforderlich");
    }
    String stripped = stripControlChars(summary).trim();
    if (stripped.isEmpty() || stripped.length() > MAX_SUMMARY_LENGTH) {
      throw AppException.badRequest(
          "invalid_summary",
          "Aktivitätszusammenfassung muss 1 bis " + MAX_SUMMARY_LENGTH + " Zeichen lang sein");
    }
    return stripped;
  }

  public static String sanitizeMetadata(String metadataJson) {
    if (metadataJson == null || metadataJson.isBlank()) {
      return null;
    }
    String stripped = metadataJson.replace("\u0000", "").trim();
    if (stripped.isEmpty()) {
      return null;
    }
    if (stripped.length() > MAX_METADATA_LENGTH) {
      throw AppException.badRequest(
          "invalid_metadata",
          "Aktivitätsmetadaten dürfen höchstens " + MAX_METADATA_LENGTH + " Zeichen lang sein");
    }
    return stripped;
  }

  private Map<Long, String> loadDisplayNames(List<ActivityLog> rows) {
    Set<Long> userIds = new HashSet<>();
    for (ActivityLog row : rows) {
      if (row.actorUserId != null) {
        userIds.add(row.actorUserId);
      }
      if (row.targetUserId != null) {
        userIds.add(row.targetUserId);
      }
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

  private static String stripControlChars(String value) {
    StringBuilder sb = new StringBuilder(value.length());
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch >= 0x20 && ch != 0x7F) {
        sb.append(ch);
      }
    }
    return sb.toString();
  }
}
