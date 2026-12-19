package bar.app.billing;

import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/outbox")
@Produces(MediaType.APPLICATION_JSON)
public class OutboxResource {

  private final InvoiceService invoiceService;

  @Inject
  public OutboxResource(InvoiceService invoiceService) {
    this.invoiceService = invoiceService;
  }

  @GET
  @RolesAllowed({"treasurer", "admin"})
  public List<EmailOutboxDTO> listOutbox(@QueryParam("limit") Integer limit) {
    return invoiceService.listOutbox(limit);
  }
}
