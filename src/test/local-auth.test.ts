import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearLocalAccounts,
  currentUser,
  login,
  register,
  setCurrentUser,
  signOut,
} from "@/lib/local-auth";

beforeEach(() => {
  clearLocalAccounts();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearLocalAccounts();
});

describe("local authentication reliability", () => {
  it.each(["client", "professional"] as const)(
    "registers and logs in a %s without Web Crypto",
    async (role) => {
      vi.stubGlobal("crypto", {});

      const profile = await register(`person-${role}@example.test`, "LocalTest123", role);
      setCurrentUser(profile);

      expect(currentUser()).toMatchObject({ role, email: `person-${role}@example.test` });
      await expect(
        login(`person-${role}@example.test`, "LocalTest123", role),
      ).resolves.toMatchObject({ role });
      await expect(login(`person-${role}@example.test`, "WrongPass123", role)).rejects.toThrow(
        "Email ou mot de passe incorrect.",
      );
    },
  );

  it("keeps accounts and profile updates only until logout", async () => {
    const profile = await register("profile@example.test", "LocalTest123", "client");
    setCurrentUser({ ...profile, name: "Temporary Profile", phone: "22111222" });

    expect(currentUser()).toMatchObject({ name: "Temporary Profile", phone: "22111222" });
    signOut();

    expect(currentUser()).toBeNull();
    await expect(login("profile@example.test", "LocalTest123", "client")).rejects.toThrow(
      "Email ou mot de passe incorrect.",
    );
  });

  it("does not write account or session data to browser storage", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const profile = await register("memory@example.test", "LocalTest123", "client");
    setCurrentUser(profile);

    expect(currentUser()).toMatchObject({ email: "memory@example.test", role: "client" });
    expect(setItem).not.toHaveBeenCalled();
  });
});
