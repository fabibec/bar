package bar.app.drinks.api;

import bar.app.drinks.dto.CatalogDTOs.CatalogResponse;
import bar.app.drinks.dto.CatalogDTOs.CategoryDTO;
import bar.app.drinks.dto.CatalogDTOs.DeleteDrinkResponse;
import bar.app.drinks.dto.CatalogDTOs.DrinkDTO;
import bar.app.drinks.dto.CatalogRequests.CategoryRequest;
import bar.app.drinks.dto.CatalogRequests.DrinkRequest;
import bar.app.drinks.service.CatalogService;
import bar.app.security.CurrentUserProvider;
import bar.app.user.entity.AppUser;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;

@Path("/api/catalog")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class CatalogResource {

  private final CatalogService catalogService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public CatalogResource(CatalogService catalogService, CurrentUserProvider currentUserProvider) {
    this.catalogService = catalogService;
    this.currentUserProvider = currentUserProvider;
  }

  @GET
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public CatalogResponse getCatalog(
      @QueryParam("includeInactive") @DefaultValue("false") boolean includeInactive) {
    AppUser caller = currentUserProvider.requireCurrentUser();
    return catalogService.getCatalog(caller, includeInactive);
  }

  @POST
  @Path("/categories")
  @RolesAllowed("admin")
  public Response createCategory(CategoryRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    CategoryDTO created = catalogService.createCategory(request, actorId);
    return Response.status(Response.Status.CREATED).entity(created).build();
  }

  @PUT
  @Path("/categories/{id}")
  @RolesAllowed("admin")
  public CategoryDTO updateCategory(@PathParam("id") Long id, CategoryRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return catalogService.updateCategory(id, request, actorId);
  }

  @DELETE
  @Path("/categories/{id}")
  @RolesAllowed("admin")
  public Response deleteCategory(@PathParam("id") Long id) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    catalogService.deleteCategory(id, actorId);
    return Response.noContent().build();
  }

  @POST
  @Path("/drinks")
  @RolesAllowed("admin")
  public Response createDrink(DrinkRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    DrinkDTO created = catalogService.createDrink(request, actorId);
    return Response.status(Response.Status.CREATED).entity(created).build();
  }

  @PUT
  @Path("/drinks/{id}")
  @RolesAllowed("admin")
  public DrinkDTO updateDrink(@PathParam("id") Long id, DrinkRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return catalogService.updateDrink(id, request, actorId);
  }

  @DELETE
  @Path("/drinks/{id}")
  @RolesAllowed("admin")
  public DeleteDrinkResponse deleteDrink(@PathParam("id") Long id) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return catalogService.deleteDrink(id, actorId);
  }
}
