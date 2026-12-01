import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mockRequest, resetMockSessionData } from "@/lib/mock";
import type { ChatResponse } from "@/types";

describe("mock chat", () => {
  afterEach(() => {
    resetMockSessionData();
  });

  beforeEach(async () => {
    resetMockSessionData();
    await mockRequest("POST", "/auth/login", {
      email: "client@demo.tn",
      password: "Demo1234",
      role: "client",
    });
  });

  it("books and cancels an appointment when the professional ID is a string", async () => {
    const firstReply = (await mockRequest("POST", "/chat", {
      professional_id: "1",
      message: "Je veux prendre rendez-vous",
    })) as ChatResponse;

    const bookingReply = (await mockRequest("POST", "/chat", {
      conversation_id: firstReply.conversation_id,
      professional_id: "1",
      message: "Oui",
    })) as ChatResponse;

    expect(bookingReply.appointment).toMatchObject({
      professional_id: "1",
      professional_name: "Dr Salma Ben Ali",
    });

    const cancellationReply = (await mockRequest("POST", "/chat", {
      conversation_id: firstReply.conversation_id,
      professional_id: "1",
      message: "Annuler mon rendez-vous",
    })) as ChatResponse;

    expect(cancellationReply).toMatchObject({
      intent: "cancel_appointment",
      appointment: { professional_id: 1, status: "cancelled" },
    });
  });
});
