import { describe, expect, it } from "vitest";
import {
  firstError,
  NO_REASON,
  adminCreateUserSchema,
  bonusSchema,
  designateSchema,
  loginSchema,
  lotControlSchema,
  lotSchema,
  rescheduleSchema,
  userStatusSchema,
  registerSchema,
  resetCodeSchema,
  resetPasswordSchema,
  resetTargetSchema,
} from "./validation";
import { MINIMUM_AGE } from "./legal";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SIGN-UP AND SIGN-IN SCHEMAS
 *
 * These exist because of a bug that reached a running site: `AuthForm`'s
 * `Field` component never forwarded a `name` attribute, so the name, phone and
 * password-confirmation inputs were not submitted at all. The register action
 * read null and reported "expected string, received null"; the login action
 * read null and reported "wrong phone or password", which is why it went
 * unnoticed for so long — the generic message that protects the login form from
 * enumeration also hid a broken form.
 *
 * The missing attribute itself is now a compiler error (`name` is required on
 * `Field`). What is pinned here is the contract the action depends on: which
 * fields must be present, and what a missing one does.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const VALID = {
  familyName: "Мөнхболд",
  name: "Батбаяр",
  phone: "99112233",
  email: "bat@example.com",
  password: "test-password-123",
  passwordConfirm: "test-password-123",
  dateOfBirth: "1995-06-15",
  terms: true,
};

describe("registerSchema", () => {
  /*
   * Овог and нэр are separate fields and both are required. A single combined
   * box cannot be split back afterwards — both orders read naturally in
   * Mongolian, so nothing can tell which half is which — which is why this is
   * pinned rather than left to the form.
   */
  it("requires the family name as well as the given name", () => {
    expect(
      registerSchema.safeParse({ ...VALID, familyName: undefined }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ ...VALID, name: undefined }).success,
    ).toBe(false);
  });

  it("keeps the two apart rather than joining them", () => {
    const parsed = registerSchema.safeParse(VALID);
    expect(parsed.success && parsed.data.familyName).toBe("Мөнхболд");
    expect(parsed.success && parsed.data.name).toBe("Батбаяр");
  });

  it("accepts a complete registration", () => {
    const parsed = registerSchema.safeParse(VALID);
    expect(parsed.success).toBe(true);
  });

  /*
   * The exact failure the broken form produced. Worth a test of its own: a
   * field that is absent and a field that is empty are different inputs, and
   * only the first one tells you the form never sent it.
   */
  it.each(["name", "phone", "email", "password", "passwordConfirm", "dateOfBirth"])(
    "rejects %s arriving as null, which is what an unsubmitted field looks like",
    (field) => {
      const parsed = registerSchema.safeParse({ ...VALID, [field]: null });
      expect(parsed.success).toBe(false);
    },
  );

  it("rejects a confirmation that does not match", () => {
    const parsed = registerSchema.safeParse({
      ...VALID,
      passwordConfirm: "test-password-124",
    });
    expect(parsed.success).toBe(false);
    expect(firstError(parsed.error!)).toMatch(/таарахгүй/);
  });

  /*
   * The length rule belongs to the password, not to the confirmation. Both
   * boxes holding the same too-short string should complain about the password
   * once rather than name the second box, which is not where the fault is.
   */
  it("blames the password, not the confirmation, when both are too short", () => {
    const parsed = registerSchema.safeParse({
      ...VALID,
      password: "short",
      passwordConfirm: "short",
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error!.issues[0]!.path).toEqual(["password"]);
  });

  it("takes an 8-digit number whatever it begins with", () => {
    for (const phone of ["60112233", "70112233", "88112233", "99112233"]) {
      const parsed = registerSchema.safeParse({ ...VALID, phone });
      expect(parsed.success && parsed.data.phone).toBe(phone);
    }
  });

  it("drops a +976 country code, so one number is one account", () => {
    for (const phone of ["+976 9911 2233", "976-9911-2233", "0097699112233"]) {
      const parsed = registerSchema.safeParse({ ...VALID, phone });
      expect(parsed.success && parsed.data.phone).toBe("99112233");
    }
  });

  it("still refuses what is not an 8-digit number", () => {
    for (const phone of ["9911223", "991122334", "9911 22ab", ""]) {
      expect(registerSchema.safeParse({ ...VALID, phone }).success).toBe(false);
    }
  });

  it("normalises a spaced phone number rather than rejecting it", () => {
    const parsed = registerSchema.safeParse({ ...VALID, phone: "9911 2233" });
    expect(parsed.success && parsed.data.phone).toBe("99112233");
  });

  /*
   * Required, because a forgotten password is recovered by email and only by
   * email — an account without one could never get back in.
   */
  it("requires an email", () => {
    expect(registerSchema.safeParse({ ...VALID, email: "" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...VALID, email: "not-an-address" }).success).toBe(false);
  });

  /*
   * Lower-cased and trimmed, so one inbox cannot become two accounts by its
   * capitals — the database's unique index compares lower() as well.
   */
  it("normalises the email's case and surrounding space", () => {
    const parsed = registerSchema.safeParse({ ...VALID, email: "  Bat@Example.COM " });
    expect(parsed.success && parsed.data.email).toBe("bat@example.com");
  });

  it("refuses an unticked terms box", () => {
    const parsed = registerSchema.safeParse({ ...VALID, terms: false });
    expect(parsed.success).toBe(false);
  });

  it("refuses someone under the minimum age", () => {
    /*
     * A date of birth one day short of eighteen: this person turns 18
     * tomorrow, so today they must be refused.
     *
     * ⚠ Formatted from LOCAL parts, not `toISOString()`.
     *
     * `isOldEnough` compares local calendar fields, so the fixture has to be
     * built in the same calendar. `toISOString()` converts to UTC first, and
     * anywhere east of Greenwich that shifts the date back a day for part of
     * every morning — in UTC+8 it did so before 08:00 local. The fixture then
     * described somebody who is exactly eighteen, the schema correctly accepted
     * them, and the test failed. It passed all afternoon and failed at dawn,
     * which is the worst way for a test to be wrong.
     */
    const almost = new Date();
    almost.setFullYear(almost.getFullYear() - MINIMUM_AGE);
    almost.setDate(almost.getDate() + 1);

    const localDate = [
      almost.getFullYear(),
      String(almost.getMonth() + 1).padStart(2, "0"),
      String(almost.getDate()).padStart(2, "0"),
    ].join("-");

    const parsed = registerSchema.safeParse({
      ...VALID,
      dateOfBirth: localDate,
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts someone on their eighteenth birthday", () => {
    /*
     * The other side of the same boundary, and the one a bug here would be
     * heard about: a bidder turned away on the day they become eligible.
     */
    const today = new Date();
    today.setFullYear(today.getFullYear() - MINIMUM_AGE);

    const localDate = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, "0"),
      String(today.getDate()).padStart(2, "0"),
    ].join("-");

    const parsed = registerSchema.safeParse({
      ...VALID,
      dateOfBirth: localDate,
    });
    expect(parsed.success).toBe(true);
  });
});

describe("loginSchema", () => {
  it("accepts a phone and password", () => {
    const parsed = loginSchema.safeParse({
      phone: "99112233",
      password: "test-password-123",
    });
    expect(parsed.success).toBe(true);
  });

  /* The failure that looked like a wrong password for as long as it existed. */
  it("rejects a phone arriving as null", () => {
    const parsed = loginSchema.safeParse({
      phone: null,
      password: "test-password-123",
    });
    expect(parsed.success).toBe(false);
  });
});

/*
 * The password reset goes by SMS or by email, as the bidder chooses. The
 * channel decides which half of the target is read; the other is ignored.
 */
describe("password reset schemas", () => {
  const PASSWORD = {
    code: "123456",
    password: "new-password-123",
    passwordConfirm: "new-password-123",
  };

  it("takes a number for SMS and an address for email", () => {
    expect(
      resetTargetSchema.safeParse({ channel: "sms", phone: "9911 2233", email: null }).data,
    ).toEqual({ channel: "sms", phone: "99112233" });
    expect(
      resetTargetSchema.safeParse({ channel: "email", phone: null, email: "Bat@Example.com" })
        .data,
    ).toEqual({ channel: "email", email: "bat@example.com" });
  });

  it("refuses a target that does not match its channel", () => {
    expect(resetTargetSchema.safeParse({ channel: "sms", email: "bat@example.com" }).success).toBe(
      false,
    );
    expect(resetTargetSchema.safeParse({ channel: "email", phone: "99112233" }).success).toBe(
      false,
    );
  });

  it("refuses a request with no channel, in Mongolian", () => {
    const parsed = resetTargetSchema.safeParse({ phone: "99112233" });
    expect(parsed.success).toBe(false);
    expect(firstError(parsed.error!)).toMatch(/аргаа сонгоно/);
  });

  it("checks a code on its own before any password is asked for", () => {
    expect(resetCodeSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(resetCodeSchema.safeParse({ code: "12345" }).success).toBe(false);
  });

  it("accepts the code and a matching new password", () => {
    expect(resetPasswordSchema.safeParse(PASSWORD).success).toBe(true);
  });

  it("refuses a new password whose confirmation differs", () => {
    const parsed = resetPasswordSchema.safeParse({
      ...PASSWORD,
      passwordConfirm: "something-else",
    });
    expect(parsed.success).toBe(false);
    expect(firstError(parsed.error!)).toMatch(/таарахгүй/);
  });

  it("refuses a new password shorter than eight characters", () => {
    const parsed = resetPasswordSchema.safeParse({
      ...PASSWORD,
      password: "short",
      passwordConfirm: "short",
    });
    expect(parsed.success).toBe(false);
  });
});

describe("lotSchema", () => {
  /* What the form sends when only the required boxes are filled. */
  const MINIMAL = {
    id: "",
    code: "",
    title: "Мөнгөн аяга",
    category: "antique",
    estimateLowPts: 0,
    estimateHighPts: 0,
    pressCostPts: 2,
    images: "",
    opensAt: "2026-11-01T20:00",
  };

  it("reads a name, an opening time and a press price", () => {
    const parsed = lotSchema.safeParse(MINIMAL);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).toMatchObject({
      id: "",
      code: "",
      maker: "",
      note: "",
      images: [],
      pressCostPts: 2,
      // Read as Ulaanbaatar time, eight hours ahead of UTC.
      opensAt: "2026-11-01T12:00:00.000Z",
    });
  });

  it("takes a lot with every box left empty", () => {
    const parsed = lotSchema.safeParse({
      id: "",
      code: "",
      title: "  ",
      category: "antique",
      estimateLowPts: 0,
      estimateHighPts: 0,
      pressCostPts: 1,
      images: "",
      opensAt: "",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    // The repository names it and schedules it.
    expect(parsed.data).toMatchObject({ title: "", opensAt: "" });
  });

  it("still refuses an opening time it cannot read", () => {
    expect(
      lotSchema.safeParse({ ...MINIMAL, opensAt: "маргааш" }).success,
    ).toBe(false);
  });

  it("reads each round's length and bid clock, empty ones as unset", () => {
    const parsed = lotSchema.safeParse({
      ...MINIMAL,
      roundMinutes: [10, 0, 30, 0, 0, 5],
      roundClockSecs: [120, 0, 0, 0, 0, 3],
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.roundMinutes).toEqual([10, 0, 30, 0, 0, 5]);
    expect(parsed.data.roundClockSecs).toEqual([120, 0, 0, 0, 0, 3]);
    // Left out entirely, every round keeps the house schedule.
    const plain = lotSchema.parse(MINIMAL);
    expect(plain.roundMinutes).toEqual([0, 0, 0, 0, 0, 0]);
    expect(plain.roundClockSecs).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("refuses a round or a bid clock no sale could run on", () => {
    const six = (v: number) => [v, 0, 0, 0, 0, 0];
    for (const bad of [-1, 2.5, Number.NaN, 24 * 60 + 1]) {
      expect(
        lotSchema.safeParse({ ...MINIMAL, roundMinutes: six(bad) }).success,
      ).toBe(false);
    }
    for (const bad of [-1, 0.5, 24 * 3600 + 1]) {
      expect(
        lotSchema.safeParse({ ...MINIMAL, roundClockSecs: six(bad) }).success,
      ).toBe(false);
    }
  });

  it("refuses a press that costs nothing, or a fraction", () => {
    for (const pressCostPts of [0, -1, 1.5, Number.NaN]) {
      expect(lotSchema.safeParse({ ...MINIMAL, pressCostPts }).success).toBe(
        false,
      );
    }
  });

  it("takes an upper estimate left empty as the lower one alone", () => {
    expect(
      lotSchema.safeParse({ ...MINIMAL, estimateLowPts: 1200 }).success,
    ).toBe(true);
    expect(
      lotSchema.safeParse({
        ...MINIMAL,
        estimateLowPts: 1200,
        estimateHighPts: 900,
      }).success,
    ).toBe(false);
  });
});

describe("the admin desk asks for nothing it can do without", () => {
  it("takes a lot control, a status change and a choice with no reason", () => {
    expect(lotControlSchema.parse({ lotId: "001", reason: null }).reason).toBe(
      NO_REASON,
    );
    expect(lotControlSchema.parse({ lotId: "001", reason: "  " }).reason).toBe(
      NO_REASON,
    );
    expect(
      userStatusSchema.parse({ userId: 3, status: "suspended", reason: "" })
        .reason,
    ).toBe(NO_REASON);
    expect(
      designateSchema.safeParse({ lotId: "001", winnerUserId: 3, note: "" })
        .success,
    ).toBe(true);
  });

  it("gives free points with only the amount", () => {
    expect(bonusSchema.parse({ userId: 3, deltaPts: 25, memo: "" }).memo).toBe(
      "Урамшуулал",
    );
    // The amount is the action itself; there is nothing to give without it.
    expect(
      bonusSchema.safeParse({ userId: 3, deltaPts: Number(""), memo: "" })
        .success,
    ).toBe(false);
  });

  it("moves an opening with no time given", () => {
    expect(rescheduleSchema.parse({ lotId: "001", opensAt: "" }).opensAt).toBe(
      "",
    );
    expect(
      rescheduleSchema.safeParse({ lotId: "001", opensAt: "маргааш" }).success,
    ).toBe(false);
  });

  it("opens an account from a phone number alone", () => {
    const parsed = adminCreateUserSchema.parse({
      familyName: "",
      name: null,
      phone: "6611 2233",
      password: "",
      dateOfBirth: "",
      consent: true,
    });
    expect(parsed).toMatchObject({
      familyName: "",
      name: "",
      phone: "66112233",
      password: "",
      dateOfBirth: "",
    });
  });

  it("still holds what is typed to the sign-up rules", () => {
    const base = { phone: "66112233", consent: true };
    expect(
      adminCreateUserSchema.safeParse({ ...base, password: "short" }).success,
    ).toBe(false);
    expect(
      adminCreateUserSchema.safeParse({
        ...base,
        dateOfBirth: `${new Date().getFullYear() - 10}-01-01`,
      }).success,
    ).toBe(false);
  });
});
