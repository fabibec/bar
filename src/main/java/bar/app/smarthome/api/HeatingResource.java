package bar.app.smarthome.api;

import bar.app.common.AppException;
import bar.app.smarthome.dto.DeviceSnapshotDTO;
import bar.app.smarthome.dto.HeatingRequests.SetAutoRequest;
import bar.app.smarthome.dto.HeatingRequests.TargetRequest;
import bar.app.smarthome.dto.HeatingRequests.TimerRequest;
import bar.app.smarthome.dto.HeatingRequests.UpdateConfigRequest;
import bar.app.smarthome.service.DeviceService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/api/heating")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class HeatingResource {

  private final DeviceService deviceService;

  @Inject
  public HeatingResource(DeviceService deviceService) {
    this.deviceService = deviceService;
  }

  @GET
  @RolesAllowed({"member", "smarthome", "admin"})
  public DeviceSnapshotDTO getSnapshot() {
    return deviceService.snapshot();
  }

  @PUT
  @RolesAllowed({"smarthome", "admin"})
  public DeviceSnapshotDTO updateConfig(UpdateConfigRequest request) {
    return deviceService.updateConfig(request);
  }

  @POST
  @Path("/toggle")
  @RolesAllowed({"smarthome", "admin"})
  public DeviceSnapshotDTO toggle() {
    return deviceService.toggle();
  }

  @POST
  @Path("/auto")
  @RolesAllowed({"smarthome", "admin"})
  public DeviceSnapshotDTO setAuto(SetAutoRequest request) {
    if (request == null || request.enabled() == null) {
      throw AppException.badRequest("missing_enabled", "Feld 'enabled' ist erforderlich");
    }
    return deviceService.setAuto(request.enabled());
  }

  @POST
  @Path("/target")
  @RolesAllowed({"smarthome", "admin"})
  public DeviceSnapshotDTO setTarget(TargetRequest request) {
    if (request == null) {
      throw AppException.badRequest("missing_body", "Anfragedaten sind erforderlich");
    }
    return deviceService.adjustTarget(request.delta(), request.value());
  }

  @POST
  @Path("/timer")
  @RolesAllowed({"smarthome", "admin"})
  public DeviceSnapshotDTO adjustTimer(TimerRequest request) {
    if (request == null || request.deltaHours() == null) {
      throw AppException.badRequest("missing_delta_hours", "Feld 'deltaHours' ist erforderlich");
    }
    return deviceService.adjustTimer(request.deltaHours());
  }
}
