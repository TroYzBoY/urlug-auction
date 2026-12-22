import { z } from "zod";
import { MAX_BID_CLOCK_SEC, MAX_ROUND_MIN, POINT_MNT } from "./auction";
import { groupNumber } from "./format";
import { parseHouseTime } from "./house-time";
import { MINIMUM_AGE, isOldEnough } from "./legal";

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * INPUT SCHEMAS
 *
 * Shared by the client (for the same messages the user would get anyway) and by
 * the server (where they are the actual gate). Server Functions are ordinary
 * HTTP endpoints — anything reachable from a browser is reachable from curl —
 * so every action parses its arguments through one of these before touching a
 * repository, whatever the form component already checked.
 *
 * Messages are Mongolian: they are user-facing copy and surface directly in the
 * forms.
 * ─────────────────────────────────────────────────────────────────────────────
 */

const MINIMUM_AGE_MESSAGE = `Дуудлага худалдаанд оролцохын тулд ${MINIMUM_AGE} нас хүрсэн байх ёстой.`;

/*
 * Mongolian numbers are 8 digits, whatever they begin with — every operator's
 * prefixes (6, 7, 8, 9 …) are taken, since the SMS gateway reaches them all.
 * Stored normalised — spaces, dashes and brackets stripped, a +976 / 976
 * country code dropped — so "9911 2233", "+976 9911-2233" and "99112233"
 * cannot become three accounts for one person, which is the multi-account
 * rule failing before anyone even tries to break it.
 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((v) =>
    v.replace(/[\s\-().]/g, "").replace(/^(?:\+|00)?976(?=\d{8}$)/, ""),
  )
  .pipe(z.string().regex(/^\d{8}$/, "Утасны дугаар 8 оронтой байна."));

/*
 * Email — where a forgotten password is recovered, and nothing else. Stored
 * lower-cased and trimmed, so "Bat@Gmail.com " and "bat@gmail.com" cannot
 * become two addresses for one inbox (the database compares lower() as well).
 * 254 is the longest address SMTP will carry.
 */
export const emailSchema = z
  .string({ message: "И-мэйл хаягаа бичнэ үү." })
  .trim()
  .toLowerCase()
  .min(1, "И-мэйл хаягаа бичнэ үү.")
  .max(254, "И-мэйл хаяг хэт урт байна.")
  .pipe(z.email("И-мэйл хаяг буруу байна."));

export const passwordSchema = z
  .string()
  .min(8, "Нууц үг дор хаяж 8 тэмдэгт байна.")
  // Bounded because argon2 hashes whatever it is handed: an unbounded field is
  // a way to make the server spend a second per request.
  .max(200, "Нууц үг хэт урт байна.");

/**
 * The GIVEN name (нэр) — what a room calls somebody, and what the bid feed
 * shows. Kept separate from the family name below rather than the two sharing
 * one box: nobody can later split "Мөнхболд Тэмүүлэн" back into its halves, and
 * both orders are idiomatic in Mongolian.
 */
export const nameSchema = z
  .string()
  .trim()
  .min(2, "Нэрээ бичнэ үү.")
  .max(80, "Нэр хэт урт байна.");

/** The family name (овог). */
export const familyNameSchema = z
  .string()
  .trim()
  .min(2, "Овгоо бичнэ үү.")
  .max(80, "Овог хэт урт байна.");

/*
 * Date of birth, not a "I am over 18" checkbox.
 *
 * A checkbox records that someone clicked a checkbox. A date is a fact that can
 * be re-checked later — which matters when the question is asked by a regulator
 * rather than by us, and when the account has since had a birthday.
 */
export const dateOfBirthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Төрсөн огноог сонгоно уу.")
  .refine((v) => !Number.isNaN(Date.parse(v)), "Төрсөн огноо буруу байна.")
  .refine((v) => {
    const d = new Date(v);
    // A future date, or one implying an age past any human lifespan, is a
    // typo rather than a person.
    return d <= new Date() && d >= new Date("1900-01-01");
  }, "Төрсөн огноо буруу байна.")
  .refine((v) => isOldEnough(new Date(v)), MINIMUM_AGE_MESSAGE);

export const registerSchema = z
  .object({
    familyName: familyNameSchema,
    name: nameSchema,
    phone: phoneSchema,
    /*
     * Required: it is one of the two ways a forgotten password comes back, and
     * the one that still works when the phone is lost or the number changed.
     */
    email: emailSchema,
    password: passwordSchema,
    /*
     * Checked on the server, not only in the browser. The confirmation exists
     * to catch a typo in a field nobody can read back, and a typo that reaches
     * the database is an account whose owner cannot sign in to it — recoverable
     * only through a reset, and a support request if that fails.
     *
     * Not `passwordSchema`: the length rule belongs to the password itself, and
     * applying it twice reports "at least 8 characters" against the second box
     * when the real fault is in the first.
     */
    passwordConfirm: z.string(),
    dateOfBirth: dateOfBirthSchema,
    terms: z.literal(true, {
      message: "Дүрэм, нөхцөлийг зөвшөөрөх шаардлагатай.",
    }),
  })
  .refine((v) => v.password === v.passwordConfirm, {
    message: "Нууц үг хоёулаа таарахгүй байна.",
    path: ["passwordConfirm"],
  });

export const loginSchema = z.object({
  phone: phoneSchema,
  password: z.string().min(1, "Нууц үгээ оруулна уу.").max(200),
});

const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "Баталгаажуулах код 6 оронтой.");

export const otpSchema = z.object({
  phone: phoneSchema,
  code: codeSchema,
});

/*
 * Password reset — by SMS or by email, as the bidder chooses. The request
 * names the account by its number or by its address; every later step names
 * it the same way, so the channel travels with each of them.
 */
export const resetTargetSchema = z.discriminatedUnion(
  "channel",
  [
    z.object({ channel: z.literal("sms"), phone: phoneSchema }),
    z.object({ channel: z.literal("email"), email: emailSchema }),
  ],
  { message: "Код авах аргаа сонгоно уу." },
);

export type ResetTarget = z.infer<typeof resetTargetSchema>;

/* Step two: the code alone, checked before any new password is asked for. */
export const resetCodeSchema = z.object({ code: codeSchema });

/* Step three: the same code again — it is consumed only here — and the
   new password, twice. */
export const resetPasswordSchema = z
  .object({
    code: codeSchema,
    password: passwordSchema,
    passwordConfirm: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirm, {
    message: "Нууц үг хоёулаа таарахгүй байна.",
    path: ["passwordConfirm"],
  });

/*
 * A bid. `points` is bounded above as well as below — Number.MAX_SAFE_INTEGER
 * in an INT column is a database error rather than a rejection, and a rejection
 * is what the bidder should see.
 */
/*
 * A press carries no amount: what it costs is the lot's, read by the server
 * under the row lock (src/lib/repo/bids.ts), never a number the browser sent.
 */
export const bidSchema = z.object({
  lotId: z.string().min(1).max(32),
  /*
   * Client-generated, and the reason a retried request after a dropped
   * connection cannot press — and charge — a second time. Format is not
   * enforced beyond length — it is opaque to the server, only its uniqueness
   * matters.
   */
  idempotencyKey: z.string().min(8).max(64),
});

/* ── The bidder's own account ────────────────────────────────────────────── */

export const nameChangeSchema = z.object({
  familyName: familyNameSchema,
  name: nameSchema,
});

/**
 * Changing a password.
 *
 * The current one is required even though the session already proves who is
 * asking. A session is a cookie on a machine, and the machine may have been
 * left unlocked; the password is the thing only its owner knows. Without this
 * field, walking past somebody's laptop is enough to lock them out of their own
 * account.
 */
export const passwordChangeSchema = z
  .object({
    current: z.string().min(1, "Одоогийн нууц үгээ оруулна уу.").max(200),
    password: passwordSchema,
    passwordConfirm: z.string(),
  })
  .refine((v) => v.password === v.passwordConfirm, {
    message: "Шинэ нууц үг хоёулаа таарахгүй байна.",
    path: ["passwordConfirm"],
  })
  .refine((v) => v.password !== v.current, {
    message: "Шинэ нууц үг хуучинтайгаа ижил байна.",
    path: ["password"],
  });

/**
 * Adding or changing the reset address.
 *
 * The current password is required, for a sharper version of the reason it is
 * required to change the password: whoever controls this address can reset
 * the password. Without the check, a minute at somebody's unlocked machine
 * would be enough to point their recovery at your own inbox and take the
 * account later.
 */
export const emailChangeSchema = z.object({
  current: z.string().min(1, "Одоогийн нууц үгээ оруулна уу.").max(200),
  email: emailSchema,
});

export const contactSchema = z.object({
  name: nameSchema,
  contact: z.string().trim().min(3, "Холбогдох мэдээллээ бичнэ үү.").max(120),
  topic: z.string().trim().min(1).max(80),
  message: z
    .string()
    .trim()
    .min(10, "Мессеж дор хаяж 10 тэмдэгт байна.")
    .max(4000, "Мессеж хэт урт байна."),
});

/* ── Admin ──────────────────────────────────────────────────────────────────
 *
 * These carry money and take lots away from people, so the bounds are real
 * bounds rather than sanity checks. `estimateHighPts >= estimateLowPts` and
 * `openingPts` fitting inside an INT are both database constraints too — this
 * layer exists so a mistyped figure comes back as a message rather than a 500.
 */

const LOT_CATEGORIES = [
  "antique",
  "painting",
  "timepiece",
  "jewellery",
  "arms",
  "manuscript",
] as const;

const ptsField = (label: string) =>
  z
    .number({ message: `${label} тоо байна.` })
    .int(`${label} бүхэл тоо байна.`)
    .min(0, `${label} сөрөг байж болохгүй.`)
    // INT in Postgres. A larger number is a database error rather than a
    // rejection, and a rejection is what the operator should see.
    .max(2_000_000_000, `${label} хэт өндөр байна.`);

/*
 * A time an admin typed into a `datetime-local` box, which carries no zone.
 * Read as Ulaanbaatar time and handed on as an ISO instant, so nothing past
 * this point can parse it in the server's zone — production's is UTC, and that
 * opened a lot meant for 20:00 at 04:00 the next morning.
 */
const houseTimeSchema = (message: string) =>
  z
    .string()
    .trim()
    .transform((v) => parseHouseTime(v))
    .refine((d) => !Number.isNaN(d.getTime()), message)
    .transform((d) => d.toISOString());

/*
 * Nothing has to be filled in. An id left empty takes the next free number, a
 * code left empty takes the id, a name left empty becomes «Лот <code>», an
 * opening time left empty is an hour from now, and an estimate left empty is
 * "not given" (`createLot`). On an edit an empty opening time keeps the one
 * stored (`updateLot`).
 */
export const lotSchema = z
  .object({
    /* Appears in the URL, so it is restricted to what is safe there. */
    id: z
      .string()
      .trim()
      .max(32)
      .regex(
        /^[A-Za-z0-9_-]*$/,
        "Лотын дугаар зөвхөн үсэг, тоо, зураас байна.",
      )
      .default(""),
    code: z.string().trim().max(40).default(""),
    title: z.string().trim().max(160).default(""),
    maker: z.string().trim().max(120).default(""),
    year: z.string().trim().max(40).default(""),
    category: z.enum(LOT_CATEGORIES, { message: "Ангиллыг сонгоно уу." }),
    note: z.string().trim().max(4000).default(""),
    provenance: z.string().trim().max(500).default(""),
    condition: z.string().trim().max(500).default(""),
    dimensions: z.string().trim().max(200).default(""),
    estimateLowPts: ptsField("Доод үнэлгээ"),
    estimateHighPts: ptsField("Дээд үнэлгээ"),
    pressCostPts: z
      .number({ message: "Нэг дарах үнэ тоо байна." })
      .int("Нэг дарах үнэ бүхэл тоо байна.")
      .min(1, "Нэг дарах үнэ 1 онооноос багагүй байна.")
      .max(1_000_000, "Нэг дарах үнэ хэт өндөр байна."),
    /*
     * The fee a presser pays once, with their first press in the lot, by the
     * round it falls in — one figure per round, 0 for none. See the entry
     * fees note in db/schema.sql.
     */
    entryFeesPts: z
      .array(
        z
          .number({ message: "Хураамж тоо байна." })
          .int("Хураамж бүхэл тоо байна.")
          .min(0, "Хураамж сөрөг байж болохгүй.")
          .max(1_000_000, "Хураамж хэт өндөр байна."),
      )
      .length(6)
      .default([0, 0, 0, 0, 0, 0]),
    /*
     * Each round's length and bid clock, as the admin set them. 0 (a box left
     * empty) keeps the house schedule for that round — `roundsOf`.
     */
    roundMinutes: z
      .array(
        z
          .number({ message: "Тойргийн хугацаа тоо байна." })
          .int("Тойргийн хугацааг бүхэл минутаар оруулна уу.")
          .min(0, "Тойргийн хугацаа сөрөг байж болохгүй.")
          .max(MAX_ROUND_MIN, "Тойрог 24 цагаас урт байж болохгүй."),
      )
      .length(6)
      .default([0, 0, 0, 0, 0, 0]),
    roundClockSecs: z
      .array(
        z
          .number({ message: "Дарах хугацаа тоо байна." })
          .int("Дарах хугацааг бүхэл секундээр оруулна уу.")
          .min(0, "Дарах хугацаа сөрөг байж болохгүй.")
          .max(MAX_BID_CLOCK_SEC, "Дарах хугацаа 24 цагаас урт байж болохгүй."),
      )
      .length(6)
      .default([0, 0, 0, 0, 0, 0]),
    /*
     * The gallery, as newline-separated `url | alt | credit` lines — the shape
     * a textarea produces. Parsed here so the repository receives a real list
     * and the admin form stays one field rather than five paired inputs that
     * have to be added and removed.
     *
     * An empty `alt` is allowed and normalised to "": a lot photographed
     * before its captions are written should still save.
     *
     * `credit` is optional and usually empty — a house photograph owes nobody
     * one. It is there for a licensed image, where the attribution has to
     * travel with the file rather than live in a note somewhere.
     */
    images: z
      .string()
      .max(4000)
      .default("")
      .transform((raw) =>
        raw
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [url, alt, ...rest] = line.split("|");
            return {
              url: url!.trim(),
              alt: (alt ?? "").trim(),
              /* Anything after the third pipe belongs to the credit — a
                 licence line can legitimately contain one. */
              credit: rest.join("|").trim(),
            };
          })
          .filter((image) => image.url.length > 0),
      )
      .pipe(
        z
          .array(
            z.object({
              /*
               * A path on this site: the catalogue's files or an upload. The
               * image optimiser serves nothing else (next.config.ts), so any
               * other address would save and then break the lot's page.
               */
              url: z
                .string()
                .max(500)
                .regex(
                  /^(?!.*\.\.)\/(media|api\/images)\/[A-Za-z0-9._\/-]+$/,
                  "Зургийн зам буруу — зургийг «Зураг оруулах» товчоор оруулна уу.",
                ),
              alt: z.string().max(200),
              credit: z.string().max(200),
            }),
          )
          .max(12, "Нэг лотод 12-оос олон зураг оруулах боломжгүй."),
      ),
    /* "" when left empty: the repository decides what that means. */
    opensAt: z
      .string()
      .trim()
      .default("")
      .pipe(
        z.union([z.literal(""), houseTimeSchema("Эхлэх хугацаа буруу байна.")]),
      ),
  })
  // An upper estimate left empty means the lower one alone.
  .refine((v) => v.estimateHighPts === 0 || v.estimateHighPts >= v.estimateLowPts, {
    message: "Дээд үнэлгээ доод үнэлгээнээс бага байж болохгүй.",
    path: ["estimateHighPts"],
  });

/*
 * A reason, note or memo an admin may leave empty — nothing on the admin desk
 * has to be typed for an action to go through. A form sends "" for an empty
 * box and null for one it does not have; both read as `fallback`, which is
 * what the audit row or the wallet line then says.
 */
const adminNote = (fallback: string, max = 500) =>
  z
    .preprocess(
      (v) => (typeof v === "string" ? v : ""),
      z.string().trim().max(max, "Тайлбар хэт урт байна."),
    )
    .transform((v) => v || fallback);

/** What an audit row says when the admin gave no reason. */
export const NO_REASON = "Тайлбаргүй";

export const lotControlSchema = z.object({
  lotId: z.string().trim().min(1).max(32),
  reason: adminNote(NO_REASON),
});

/*
 * Choosing a running lot's winner in advance, or with no winner, taking that
 * back. The note is optional either way.
 */
export const designateSchema = z.object({
  lotId: z.string().trim().min(1).max(32),
  winnerUserId: z.number().int().positive().nullable(),
  note: adminNote(""),
});

/* An empty time moves the opening to an hour from now (`rescheduleAuction`). */
export const rescheduleSchema = z.object({
  lotId: z.string().trim().min(1).max(32),
  opensAt: z.preprocess(
    (v) => (typeof v === "string" ? v : ""),
    z
      .string()
      .trim()
      .pipe(z.union([z.literal(""), houseTimeSchema("Хугацаа буруу байна.")])),
  ),
});

export const userStatusSchema = z.object({
  userId: z.number().int().positive(),
  status: z.enum(["active", "suspended", "closed"]),
  reason: adminNote(NO_REASON),
});

export const userRoleSchema = z.object({
  userId: z.number().int().positive(),
  role: z.enum(["bidder", "admin"]),
  reason: adminNote(NO_REASON),
});

/**
 * The most free points that can be handed out in one action.
 *
 * Defined here because this is the one module both the form (client) and the
 * repository (server-only) can import — `src/lib/repo/admin-write.ts` re-checks
 * against it, so the bound holds for a caller that never sees the form.
 *
 * The largest thing a bidder can BUY is 400 points, so this is twenty-five of
 * those. It is not a policy — it is the blast radius of a typo. An admin who
 * means 100 and types 100000 hands out a hundred million tugriks of bidding
 * power against real lots, and there is no undo that can un-bid what the
 * recipient then spends it on.
 */
export const MAX_BONUS_PTS = 10_000;

/*
 * Free points.
 *
 * Positive only, and capped. `adjustSchema` below allows either sign because a
 * correction can go either way; a gift cannot, and the schema is the first of
 * three places that says so — the repository and the SQL are the other two.
 */
export const bonusSchema = z.object({
  userId: z.number().int().positive(),
  deltaPts: z
    .number({ message: "Дүн тоо байна." })
    .int("Дүн бүхэл тоо байна.")
    .positive("Бэлэглэх оноо эерэг тоо байна.")
    .max(
      MAX_BONUS_PTS,
      `Нэг удаад дээд тал нь ${MAX_BONUS_PTS} оноо бэлэглэнэ.`,
    ),
  memo: adminNote("Урамшуулал", 200),
});

export const adjustSchema = z.object({
  userId: z.number().int().positive(),
  deltaPts: z
    .number({ message: "Дүн тоо байна." })
    .int("Дүн бүхэл тоо байна.")
    .refine((v) => v !== 0, "Дүн тэг байж болохгүй.")
    .min(-1_000_000, "Дүн хэт бага байна.")
    .max(1_000_000, "Дүн хэт өндөр байна."),
  memo: z
    .string()
    .trim()
    .min(4, "Тайлбар бичнэ үү — хэрэглэгчийн гүйлгээний түүхэнд харагдана.")
    .max(200),
});

/*
 * An account opened by an admin on somebody's behalf — at the desk, or over the
 * phone.
 *
 * Every field the person would have typed into /register is held to the same
 * rule here, so this form cannot make an account the sign-up form would have
 * refused: an under-18 date of birth is refused here exactly as it is there.
 *
 * `consent` is the operator stating that the person accepted the rules. An
 * account cannot exist without its consent rows (see `createUser`), and when
 * somebody else fills the form in, they are the only one who can vouch for it.
 */
const formText = (v: unknown) => (typeof v === "string" ? v : "");

/*
 * Only the phone is needed — it is what the person signs in with. A name left
 * empty is made from the number, a password left empty is generated and shown
 * to the admin once, and a date of birth left empty is not recorded
 * (`createUserAction`). The consent box comes ticked.
 */
export const adminCreateUserSchema = z.object({
  familyName: z.preprocess(
    formText,
    z.string().trim().max(80, "Овог хэт урт байна."),
  ),
  name: z.preprocess(formText, z.string().trim().max(80, "Нэр хэт урт байна.")),
  phone: phoneSchema,
  password: z.preprocess(
    formText,
    z
      .string()
      .max(200, "Нууц үг хэт урт байна.")
      .refine(
        (v) => v === "" || v.length >= 8,
        "Нууц үг дор хаяж 8 тэмдэгт байна.",
      ),
  ),
  dateOfBirth: z.preprocess(
    formText,
    z.string().trim().pipe(z.union([z.literal(""), dateOfBirthSchema])),
  ),
  consent: z.literal(true, {
    message: "Хэрэглэгч дүрэм, нөхцөлийг зөвшөөрсөн гэдгийг тэмдэглэнэ үү.",
  }),
});

/**
 * The most money one hand-recorded payment can carry.
 *
 * The same blast radius as `MAX_BONUS_PTS`, in tögrög: one extra zero typed on
 * a desk payment would otherwise put ten times the bidding power into a real
 * sale. Larger sums are recorded as more than one payment.
 */
export const MAX_PAYMENT_MNT = MAX_BONUS_PTS * POINT_MNT;

/*
 * Money that reached the house outside the payment provider — cash at the desk,
 * or a transfer straight into the bank account.
 *
 * The amount is in tögrög because that is what the operator is holding or
 * reading off a bank statement; the points follow from it. It must be a whole
 * number of points — a payment that converts to 12.5 points is a typo, not a
 * purchase.
 *
 * A bank transfer must carry its transaction number. That number is what stops
 * one transfer being typed in twice, and it is the first thing anybody asks for
 * when a bidder says the points never arrived.
 */
export const paymentSchema = z
  .object({
    userId: z.number().int().positive(),
    amountMnt: z
      .number({ message: "Дүн тоо байна." })
      .int("Дүн бүхэл тоо байна.")
      .positive("Дүн эерэг тоо байна.")
      .max(
        MAX_PAYMENT_MNT,
        `Нэг удаад дээд тал нь ${groupNumber(MAX_PAYMENT_MNT)}₮ бүртгэнэ.`,
      )
      .refine(
        (v) => v % POINT_MNT === 0,
        `Дүн ${POINT_MNT}₮-д хуваагдах ёстой — 1 оноо = ${POINT_MNT}₮.`,
      ),
    method: z.enum(["cash", "bank"], {
      message: "Төлбөрийн хэлбэрийг сонгоно уу.",
    }),
    providerRef: z
      .string()
      .trim()
      .max(100, "Гүйлгээний дугаар хэт урт байна.")
      .transform((v) => (v === "" ? null : v)),
    memo: z.string().trim().max(200, "Тэмдэглэл хэт урт байна."),
    idempotencyKey: z.string().min(8).max(64),
  })
  .refine((v) => v.method !== "bank" || v.providerRef !== null, {
    message: "Дансны шилжүүлгийн гүйлгээний дугаарыг оруулна уу.",
    path: ["providerRef"],
  });

export type LotInputParsed = z.infer<typeof lotSchema>;

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type BidInput = z.infer<typeof bidSchema>;
export type ContactInput = z.infer<typeof contactSchema>;

/** First message only — forms show one error per field, not a list. */
export function firstError(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Мэдээлэл буруу байна.";
}
