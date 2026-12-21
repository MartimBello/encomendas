import { describe, expect, it } from "vitest";
import { labelPrintStatusVariant, printNodeStateToStatus } from "@/lib/label-print-queue";

describe("label print queue statuses", () => {
  it("maps the stable PrintNode states used by the queue", () => {
    expect(printNodeStateToStatus("new")).toBe("submitted");
    expect(printNodeStateToStatus("sent_to_client")).toBe("sent_to_client");
    expect(printNodeStateToStatus("done")).toBe("done");
    expect(printNodeStateToStatus("error")).toBe("error");
    expect(printNodeStateToStatus("expired")).toBe("expired");
    expect(printNodeStateToStatus("client_downloaded")).toBeNull();
  });

  it("highlights completed and failed jobs differently", () => {
    expect(labelPrintStatusVariant("done")).toBe("accepted");
    expect(labelPrintStatusVariant("error")).toBe("rejected");
    expect(labelPrintStatusVariant("submitted")).toBe("pending");
  });
});
