package bar.app.billing;

import java.util.List;

public record InvoiceRunRequest(List<Long> userIds, String note) {}
