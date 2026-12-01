import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProfessionalDashboardMemory,
  professionalBookingBlockReason,
  readProfessionalDashboard,
  setAppointmentProposal,
  setAppointmentStatus,
  writeProfessionalDashboard,
} from "@/lib/professional-dashboard-store";

const userId = "pro-test-user";

beforeEach(() => {
  clearProfessionalDashboardMemory();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearProfessionalDashboardMemory();
});

describe("professional dashboard session state", () => {
  it("keeps appointment decisions, fees, availability, and blocked time in memory only", () => {
    const state = readProfessionalDashboard(userId);
    const changed = {
      ...state,
      availabilityStatus: "busy" as const,
      weeklyDaysOff: [0, 6],
      services: state.services.map((service) => ({ ...service, price_dt: 65 })),
      appointments: setAppointmentStatus(state.appointments, 2, "confirmed"),
      blockedTimes: [
        { id: "block-1", date: "2026-10-15", startTime: "13:00", endTime: "15:00", label: "Congé" },
      ],
    };

    expect(writeProfessionalDashboard(userId, changed)).toBe(true);
    expect(readProfessionalDashboard(userId)).toEqual(changed);
    clearProfessionalDashboardMemory();

    expect(readProfessionalDashboard(userId)).toMatchObject({
      availabilityStatus: "available",
      weeklyDaysOff: [0, 6],
      blockedTimes: [],
    });
  });

  it("resets temporary changes when session memory is cleared", () => {
    const state = readProfessionalDashboard(userId);
    writeProfessionalDashboard(userId, { ...state, availabilityStatus: "busy" });

    expect(readProfessionalDashboard(userId).availabilityStatus).toBe("busy");
    clearProfessionalDashboardMemory();
    expect(readProfessionalDashboard(userId).availabilityStatus).toBe("available");
  });

  it("blocks bookings during busy status, recurring days off, and custom time blocks", () => {
    const state = readProfessionalDashboard(userId);
    const configured = {
      ...state,
      availabilityStatus: "available" as const,
      weeklyDaysOff: [0, 6],
      blockedTimes: [
        {
          id: "block-1",
          date: "2026-10-13",
          startTime: "13:00",
          endTime: "15:00",
          label: "Congrès",
        },
      ],
    };
    writeProfessionalDashboard(userId, configured);

    expect(professionalBookingBlockReason(userId, "2026-10-13", "13:30")).toBe(
      "Ce créneau est indisponible.",
    );
    expect(professionalBookingBlockReason(userId, "2026-10-13", "12:00")).toBeNull();
    expect(professionalBookingBlockReason(userId, "2026-10-11", "09:00")).toBe(
      "Ce professionnel ne reçoit pas ce jour-là.",
    );
    expect(professionalBookingBlockReason(userId, "2026-10-15", "09:00")).toBe(
      "Ce jour est férié en Tunisie.",
    );
    expect(professionalBookingBlockReason(userId, "2026-10-13", "09:00", 30)).toBeNull();

    writeProfessionalDashboard(userId, { ...configured, availabilityStatus: "busy" });
    expect(professionalBookingBlockReason(userId, "2026-10-13", "09:00")).toBe(
      "Ce professionnel est actuellement occupé.",
    );
  });

  it("stores a proposed date and time on pending appointments only", () => {
    const appointments = readProfessionalDashboard(userId).appointments;
    const proposed = setAppointmentProposal(appointments, 2, "2026-10-20", "15:30");

    expect(proposed.find((appointment) => appointment.id === 2)).toMatchObject({
      status: "pending",
      proposed_date: "2026-10-20",
      proposed_start_time: "15:30",
    });
    const updatedProposal = setAppointmentProposal(proposed, 2, "2026-10-21", "10:00");
    expect(updatedProposal.find((appointment) => appointment.id === 2)).toMatchObject({
      proposed_date: "2026-10-21",
      proposed_start_time: "10:00",
    });
    const accepted = setAppointmentStatus(proposed, 2, "confirmed");
    expect(setAppointmentProposal(accepted, 2, "2026-10-21", "10:00")).toBe(accepted);
    expect(setAppointmentProposal(appointments, 999, "2026-10-20", "15:30")).toBe(appointments);
  });

  it("processes a pending request once and leaves repeated actions unchanged", () => {
    const appointments = readProfessionalDashboard(userId).appointments;
    const accepted = setAppointmentStatus(appointments, 2, "confirmed");

    expect(accepted.find((appointment) => appointment.id === 2)?.status).toBe("confirmed");
    expect(setAppointmentStatus(accepted, 2, "cancelled")).toBe(accepted);
    expect(setAppointmentStatus(accepted, 999, "cancelled")).toBe(accepted);
  });
});
