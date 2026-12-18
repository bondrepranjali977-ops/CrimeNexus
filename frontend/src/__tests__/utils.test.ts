import { describe, expect, it } from "vitest";
import { formatBytes, statusBadgeVariant } from "../lib/utils";
import { roleDashboardPath } from "../context/AuthContext";

describe("CrimeNexus Frontend Core Utilities", () => {
  it("maps all 4 roles to their exact dashboard paths", () => {
    expect(roleDashboardPath("user")).toBe("/user/dashboard");
    expect(roleDashboardPath("investigator")).toBe("/investigator/dashboard");
    expect(roleDashboardPath("analyst")).toBe("/analyst/dashboard");
    expect(roleDashboardPath("admin")).toBe("/admin/dashboard");
    expect(roleDashboardPath("unknown")).toBe("/login");
  });

  it("formats file sizes accurately", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(1048576)).toBe("1.0 MB");
  });

  it("maps workflow statuses to semantic badge variants", () => {
    expect(statusBadgeVariant("completed")).toBe("success");
    expect(statusBadgeVariant("verified")).toBe("success");
    expect(statusBadgeVariant("rejected")).toBe("danger");
    expect(statusBadgeVariant("critical")).toBe("danger");
    expect(statusBadgeVariant("under_review")).toBe("warning");
    expect(statusBadgeVariant("submitted")).toBe("info");
  });
});
