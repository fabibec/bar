package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.user.entity.AppUser;
import io.quarkus.runtime.StartupEvent;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class DevUserSeeder {

  private static final Logger LOG = Logger.getLogger(DevUserSeeder.class);

  private record SeedUser(
      String username, String displayName, String email, String avatarColor, Set<String> roles) {}

  private static final List<SeedUser> SEED_USERS =
      List.of(
          new SeedUser(
              "admin",
              "Admin Fabi",
              "admin@homebar.local",
              "#EF4444",
              Set.of("admin", "member", "smarthome", "treasurer")),
          new SeedUser(
              "kasse",
              "Kasse Lisa",
              "kasse@homebar.local",
              "#10B981",
              Set.of("member", "treasurer")),
          new SeedUser("max", "Mitglied Max", "max@homebar.local", "#3B82F6", Set.of("member")),
          new SeedUser("kiosk", "Bar Kiosk", "kiosk@homebar.local", "#F59E0B", Set.of("kiosk")),
          new SeedUser("tom", "Wartend Tom", "tom@homebar.local", "#8B5CF6", Set.of("pending")));

  private final AppConfig appConfig;

  @Inject
  public DevUserSeeder(AppConfig appConfig) {
    this.appConfig = appConfig;
  }

  @Transactional
  void onStart(@Observes StartupEvent event) {
    if (!"dev".equals(appConfig.auth().mode())) {
      return;
    }
    int created = 0;
    for (SeedUser seed : SEED_USERS) {
      if (AppUser.findByUsername(seed.username()) != null) {
        continue;
      }
      AppUser user = new AppUser();
      user.oidcSub = null;
      user.username = seed.username();
      user.displayName = seed.displayName();
      user.email = seed.email();
      user.avatarColor = seed.avatarColor();
      user.active = true;
      user.roles = new LinkedHashSet<>(seed.roles());
      user.persist();
      created++;
    }
    if (created > 0) {
      LOG.infof("dev_users_seeded count=%d", created);
    }
  }
}
