package bar.app.billing;

import bar.app.security.CurrentUserProvider;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/balances")
@Produces(MediaType.APPLICATION_JSON)
public class BalanceResource {

  private final BalanceService balanceService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public BalanceResource(BalanceService balanceService, CurrentUserProvider currentUserProvider) {
    this.balanceService = balanceService;
    this.currentUserProvider = currentUserProvider;
  }

  @GET
  @Path("/me")
  @RolesAllowed({"member", "treasurer", "admin"})
  public BalanceDTO myBalance() {
    Long userId = currentUserProvider.requireCurrentUserId();
    return balanceService.getBalanceForUser(userId);
  }

  @GET
  @Path("/member/{userId}")
  @RolesAllowed({"kiosk", "member", "treasurer", "admin"})
  public MemberStandDTO getMemberStand(@PathParam("userId") Long userId) {
    return balanceService.getMemberStand(userId);
  }

  @GET
  @RolesAllowed({"treasurer", "admin"})
  public List<BalanceDTO> listBalances() {
    return balanceService.listMemberBalances();
  }
}
