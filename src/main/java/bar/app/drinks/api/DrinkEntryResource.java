package bar.app.drinks.api;

import bar.app.drinks.dto.DrinkEntryDTO;
import bar.app.drinks.dto.DrinkEntryRequests.CreateDrinkEntryRequest;
import bar.app.drinks.service.DrinkEntryService;
import bar.app.security.CurrentUserProvider;
import bar.app.user.entity.AppUser;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;

@Path("/api/entries")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class DrinkEntryResource {

  private final DrinkEntryService drinkEntryService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public DrinkEntryResource(
      DrinkEntryService drinkEntryService, CurrentUserProvider currentUserProvider) {
    this.drinkEntryService = drinkEntryService;
    this.currentUserProvider = currentUserProvider;
  }

  @POST
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public Response create(CreateDrinkEntryRequest request) {
    AppUser caller = currentUserProvider.requireCurrentUser();
    DrinkEntryDTO created = drinkEntryService.createEntry(request, caller);
    return Response.status(Response.Status.CREATED).entity(created).build();
  }

  @GET
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public List<DrinkEntryDTO> list(
      @QueryParam("userId") String userId,
      @QueryParam("from") String from,
      @QueryParam("to") String to,
      @QueryParam("onlyOpen") @DefaultValue("false") boolean onlyOpen,
      @QueryParam("limit") String limit) {
    currentUserProvider.requireCurrentUser();
    return drinkEntryService.listEntries(userId, from, to, onlyOpen, limit);
  }

  @DELETE
  @Path("/{id}")
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public Response delete(@PathParam("id") Long id) {
    AppUser caller = currentUserProvider.requireCurrentUser();
    drinkEntryService.deleteEntry(id, caller);
    return Response.noContent().build();
  }
}
