package bar.app.billing;

import bar.app.security.CurrentUserProvider;
import bar.app.user.entity.AppUser;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/invoices")
@Produces(MediaType.APPLICATION_JSON)
public class InvoiceResource {

  private final InvoiceService invoiceService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public InvoiceResource(InvoiceService invoiceService, CurrentUserProvider currentUserProvider) {
    this.invoiceService = invoiceService;
    this.currentUserProvider = currentUserProvider;
  }

  @POST
  @Path("/run")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({"treasurer", "admin"})
  public InvoiceRunResultDTO runInvoices(InvoiceRunRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return invoiceService.runInvoices(request, actorId);
  }

  @GET
  @RolesAllowed({"member", "treasurer", "admin"})
  public List<InvoiceSummaryDTO> listInvoices(
      @QueryParam("status") String status, @QueryParam("userId") Long userId) {
    AppUser currentUser = currentUserProvider.requireCurrentUser();
    return invoiceService.listInvoices(status, userId, currentUser);
  }

  @GET
  @Path("/{id}")
  @RolesAllowed({"member", "treasurer", "admin"})
  public InvoiceDetailDTO getInvoice(@PathParam("id") Long id) {
    AppUser currentUser = currentUserProvider.requireCurrentUser();
    return invoiceService.getInvoiceDetail(id, currentUser);
  }

  @POST
  @Path("/{id}/payments")
  @Consumes(MediaType.APPLICATION_JSON)
  @RolesAllowed({"treasurer", "admin"})
  public InvoiceDetailDTO recordPayment(@PathParam("id") Long id, RecordPaymentRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return invoiceService.recordPayment(id, request, actorId);
  }

  @DELETE
  @Path("/{id}/payments/{paymentId}")
  @RolesAllowed({"treasurer", "admin"})
  public InvoiceDetailDTO deletePayment(
      @PathParam("id") Long id, @PathParam("paymentId") Long paymentId) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return invoiceService.deletePayment(id, paymentId, actorId);
  }

  @POST
  @Path("/{id}/void")
  @RolesAllowed({"treasurer", "admin"})
  public InvoiceDetailDTO voidInvoice(@PathParam("id") Long id) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return invoiceService.voidInvoice(id, actorId);
  }

  @POST
  @Path("/{id}/send-email")
  @RolesAllowed({"treasurer", "admin"})
  public EmailOutboxDTO sendEmail(@PathParam("id") Long id) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return invoiceService.sendInvoiceEmail(id, actorId);
  }
}
