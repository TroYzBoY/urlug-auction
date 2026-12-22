/**
 * Every user-facing string, in one place.
 *
 * The site ships Mongolian only. Components import `t` and never inline copy.
 *
 * ── Adding a second language ─────────────────────────────────────────────────
 *
 * The groundwork is this file existing and being complete; the remaining work
 * is smaller than it looks, but it is not nothing:
 *
 *   1. Copy this file to `copy.en.ts` and translate the values. `Dictionary`
 *      below makes a missing or misspelled key a TYPE ERROR rather than an
 *      `undefined` rendered into the page.
 *   2. Add `[locale]` to the route segments, or pick from a cookie in
 *      `src/proxy.ts`.
 *   3. Replace the `t` import with a `useTranslations()`-style accessor. That
 *      is the only mechanical edit across components, and it is one codemod.
 *
 * ⚠ Two things do NOT come along for free, and both are in `src/lib/format.ts`:
 * number grouping (hand-rolled, because Intl's mn-MN separator differs between
 * Node and browser ICU builds and mismatches on hydration) and dates (built
 * from UTC parts for the same reason). A second locale needs its own decisions
 * there, not a switch to Intl.
 *
 * The legal pages are a separate problem again: `/terms` and `/privacy` are
 * binding text, and a translation of them needs the same review the original
 * needs. Do not machine-translate those.
 */
import { minutesLabel } from "./format";

export const t = {
  /*
   * RubyX — the house's own name (it was URLUG until the rubyx.mn domain).
   *
   * Left in Latin against a page of Cyrillic on purpose: it reads as a mark
   * rather than as a word, which is what a wordmark wants.
   *
   * Renaming the house is these two lines and nothing else. Everything that
   * shows the name — page titles, the share card, every SMS — reads
   * `brand.name` from here. The logo is an image (src/assets/logo-mark.png,
   * drawn by BrandMark) and the tab icons are cut from it, so they do not
   * change with the name. That was ALMOST true before this rename: a
   * handful of SMS bodies and one legal sentence had "URLUG" typed into them,
   * and they were the only things the rename did not reach. They interpolate
   * now, so the next rename really is two lines.
   */
  brand: {
    name: "RubyX",
    tagline: "Дуудлага худалдааны танхим",
  },

  nav: {
    lots: "Лотууд",
    rules: "Журам",
    about: "Бидний тухай",
    contact: "Холбоо барих",
    back: "Буцах",
    schedule: "Хөтөлбөр",
    enter: "Нэвтрэх",
    register: "Бүртгүүлэх",
    menu: "Цэс",
    close: "Хаах",
  },

  home: {
    headline: ["Хугацаа", "хумигдана."],
    lede: "Тойрог давах тусам дарах хугацаа 5 минутаас 5 секунд болж хумирна. Хамгийн тэвчээртэй нь бус, хамгийн шийдэмгий нь ялна.",
    ctaPrimary: "Танхимд орох",
    /* The hero CTA now opens the catalogue, not a room. "Enter the hall" would
       promise a specific sale and drop you into whichever lot happened to be
       first, which is what it used to do. */
    ctaBrowse: "Лотуудыг үзэх",
    ctaSecondary: "Журмыг үзэх",
    liveNow: "Шууд эхэлсэн",
    rightNow: "Яг одоо",
    /* `lastBid` устгагдсан. Тэр нь LiveTicker-ийн зохиосон тоог шошголж
       байсан бөгөөд шошго нь ч буруу байв — нээлтийн үнийг "сүүлийн хаялт"
       гэж нэрлэж байсан. */
    bidsSoFar: (n: number) => `${n} удаа дарсан`,

    /* The city on the link-preview card (opengraph-image.tsx). */
    slatePlace: "Улаанбаатар",

    indexEyebrow: "Каталог",
    indexTitle: "Жагсаалт",
    indexHintDesktop: "Мөр дээр очиход зураг солигдоно",
    colLot: "Лот",
    colObject: "Бүтээл",
    colEstimate: "Үнэлгээ",
    colPressCost: "Нэг дарах",
    colStatus: "Төлөв",
    liveNowPlural: "Шууд явагдаж байна",
    /* Shown when no lot is live and none is scheduled — the house is between
       sales. Says when to come back rather than merely that nothing is on. */
    houseClosed:
      "Одоогоор явагдаж буй дуудлага худалдаа алга. Товлогдсон лотууд гарангуут энд харагдана — каталогийг доор үзнэ үү.",
    liveCount: (n: number) => `${n} лот шууд явагдаж байна`,
    otherLive: "Бусад шууд лот",
    upcoming: "Хүлээгдэж байна",
    upcomingLede: "Дараагийн лотууд",
    allLots: "Бүх лот",
    /* Used on the featured lot, where "enter the room" is already the hero CTA
       and repeating it verbatim would read as two identical buttons. */
    ctaEnter: "Орж үзэх",
    results: "Үр дүн",
    resultsLede: "Ялагч тодорсон лотууд",
    resultsNote: "Өмнөх худалдааны дүн",
    howItWorks: "Хэрхэн явагддаг",
    pointNote: "1 оноо = 1 000₮",
    statRounds: "тойрог",
    statDuration: "нийт хугацаа",
    statPoint: "нэг оноо",
    statFinal: "сүүлийн тойрог",
  },

  /*
   * The Descent — the cinematic landing at `/`.
   *
   * Floors are *named*, never numbered. A numbered floor is a progress
   * indicator, and a progress indicator tells you how much is left, which is
   * the one thing this piece is built to withhold.
   */
  descent: {
    floors: {
      vestibule: "Үүд",
      hall: "Танхим",
    },

    back: "Буцах",

    /* 02 — the two clocks. */
    clocksEyebrow: "Танхимын дэг",
    clocksTitle: "Хоёр цаг зэрэг явна",
    clocksBidBody:
      "Дарах бүрт дарах хугацаа дахин тоологдоно. Хэн ч дарахгүй хугацаа дуусвал лот дуусахгүй — дараагийн тойрог эхэлж, хариу өгөх хугацаа богиносно.",
    clocksRoundTitle: "Тойргийн хугацаа",
    clocksRoundBody:
      "Тойрог бүр өөрийн хугацаагаар явж, дуусахад дараагийн тойрог эхэлнэ. Энэ хугацаа даралтаар өөрчлөгдөхгүй тул лот хуваарийнхаа хугацаанд заавал дуусна.",

    /* 02 — the hall. */
    hallTitle: "Цаг хугацаа шийднэ.",
    hallLede: "Хамгийн тэвчээртэй нь бус, хамгийн шийдэмгий нь ялна.",
    enter: "Танхимд орох",
  },

  lot: {
    lot: "Лот",
    estimate: "Үнэлгээ",
    /* Нэг удаа дарахын үнэ — лот бүрт админ тогтооно. */
    pressCost: "Нэг дарах",
    /* Анх удаа дарахад нэг удаа төлөх хураамж, тойрог бүрээр. */
    entryFees: "Анх орох хураамж",
    entryFeeLine: (round: number, fee: number) =>
      `${round}-р тойрог: ${fee} оноо`,
    /* Лотын нийт дарсан тоо, бүх оролцогчоор. */
    totalPresses: "Нийт дарсан",
    maker: "Зохиогч",
    year: "Он",
    provenance: "Гарал үүсэл",
    condition: "Хадгалалтын байдал",
    dimensions: "Хэмжээ",
    note: "Тайлбар",
    details: "Дэлгэрэнгүй",
    viewLot: "Лотыг үзэх",
    startsAt: "Эхлэх",
    placeholder: "Гэрэл зураг ороогүй",
    statusSold: "Ялагч тодорсон",
    statusUnsold: "Худалдагдаагүй",
    /* Дууссан ч үр дүн нь хараахан гараагүй лот. */
    hammerRound: "Хаагдсан тойрог",
    result: "Үр дүн",
    bidCount: "Нийт дарсан",

    /* Дагах — гол нь жагсаалт биш, лот эхлэхэд мэдэгдэл очих нь. Тогтсон
       цагт эхэлдэг 2ц45м-ын дуудлагад энэ нь оролцох эсэхийг шийднэ. */
    gallery: "Гэрэл зургууд",
    watch: "Дагах",
    watching: "Дагаж байна",
    watchlist: "Дагаж буй лотууд",
    watchlistEmpty: "Дагаж буй лот алга.",
  },

  room: {
    live: "ШУУД",
    /* Header badge in the room — names the place, not the status. */
    liveRoom: "Шууд танхим",
    /* Үлдэгдэл хүрэхгүй бол ДАРАХААС ӨМНӨ хэлнэ. Сервер ямар ч байсан
       татгалзана; ялгаа нь хүн дарж үзсэний дараа мэдэх үү, өмнө нь мэдэх үү. */
    pressShort: (need: number, have: number) =>
      `Нэг дарахад ${need} оноо шаардана. Танд ${have} оноо байна.`,
    /* Энэ лотод хараахан дараагүй хүнд, дарахаас нь ӨМНӨ. */
    entryFeeNote: (fee: number, round: number) =>
      `Та энэ лотод анх удаа дарж байна: ${round}-р тойргийн орох хураамж ${fee} оноо нэмж нэг удаа хасагдана.`,
    topUp: "Оноо цэнэглэх",
    round: "Тойрог",
    ofRounds: "6 тойргоос",
    /* Лотын нийт дарсан тоо — өрөөний том тоо. */
    totalPresses: "Нийт дарсан",
    noBidsYet: "Хараахан дараагүй",
    /* Хамгийн сүүлд дарсан хүн — цаг дуусвал тэр ялна. */
    leader: "Сүүлд дарсан",
    youLead: "Та сүүлд дарсан — цаг дуусвал та ялна",
    outbid: "Таны араас өөр хүн дарсан",
    bidClock: "Дарах хугацаа",
    roundClock: "Тойрог дуусахад",
    /* Дуусвал лот хаагдахгүй, дараагийн тойрог руу шилжинэ. Танхимд байгаа
       хүнд хамгийн чухал нь эхнийх нь — цаг яагаад ухардгийг хэлж байгаа юм. */
    bidClockHint: "Дарах бүрт дахин тоологдоно",
    feed: "Дарсан түүх",
    feedEmpty: "Анхны даралтыг хүлээж байна",
    /* Лот дууссаны дараа түүхийн дээд талд тусдаа мөрөөр. Даралтууд
       жинхэнэ дарааллаараа доор нь үлдэнэ. */
    feedWinner: "Ялагч",
    you: "Та",
    /* Нийт дарсан тоо, жишээ нь «120 удаа». Хэн хэдэн удаа дарсныг харуулахгүй. */
    times: (n: number) => `${n} удаа`,
    /* Тооны ард, жишээ нь «120 удаа». */
    timesUnit: "удаа",
    yourCount: "Таны дарсан",
    pressCost: "Нэг дарах",
    balance: "Үлдэгдэл",
    placeBid: "Дарах",
    sold: "ЯЛАГЧ ТОДОРЛОО",
    soldNote: "Цаг дууслаа",
    unsold: "Худалдагдсангүй",
    winner: "Ялагч",
    /* Лот хаагдахад дэлгэцийн голд 5 секунд гарах ялагчийн нэр. Сервер нэрийг
       хэлэх хүртэлх агшинд зөвхөн «Ялагч» гарна. */
    revealPending: "Ялагч тодорч байна",
    revealYou: "Баяр хүргэе — та яллаа!",

    /* ── Лот хаагдах агшин ─────────────────────────────────────────────────
     * Сүүлийн тойргийн цаг энэ дэлгэц дээр 0 болсон ч серверийн хариу хараахан
     * ирээгүй хэдэн агшин. Ялагч лот хаагдах мөчид тодордог тул хүлээх зүйл
     * өөр алга — хариу ирмэгц үр дүн гарна. Сервер хоцорсон даралтыг
     * татгалздаг тул товчийг идэвхтэй үлдээх нь утгагүй.
     */
    closingTag: "LOADING",
    closing: "Лот хаагдаж байна",
    closingBody: "Цаг дууслаа. Сүүлийн даралтыг баталгаажуулж байна.",
    closingWait: "Энэ хуудсыг нээлттэй үлдээгээрэй — үр дүн шууд гарч ирнэ.",
    closingYouLast: "Та сүүлд дарсан",
    decisionStandings: "Сүүлд дарсан хүмүүс",

    /* ── Фокус горим ──────────────────────────────────────────────────────
     * Утсан дээр зөвхөн цаг, тойрог, үнэ, хаялтын товч үлдэнэ. Товчны нэр
     * нь дарахад юу болохыг хэлнэ — төлөвийг биш.
     */
    focusOn: "Фокус",
    focusOff: "Бүгдийг харах",
    focusHint: "Зөвхөн цаг, тойрог, товчийг харуулна",
    rulesLink: "Журам",
    connection: "Холболт",
    connected: "Шууд дамжуулалт",
    roundAdvanced: (n: number) => `${n}-р тойрог эхэллээ`,
    roundClockShrunk: (label: string) => `Дарах хугацаа ${label} болов`,

    /* ── Server rejections ────────────────────────────────────────────────
     * One line per reason the back end can turn a bid down. They are written
     * to tell the bidder what to DO, not to name an error class — "sign in",
     * "top up", not "unauthorised", "insufficient funds".
     */
    signInToBid: "Дарахын тулд нэвтэрнэ үү",
    rejectClosed: "Энэ лотын хугацаа дууссан байна.",
    rejectSignIn: "Дарахын тулд нэвтэрнэ үү.",
    rejectVerify: "Утасны дугаараа баталгаажуулсны дараа дарах боломжтой.",
    rejectFunds: "Онооны үлдэгдэл хүрэлцэхгүй байна.",
    rejectSuspended: "Таны бүртгэл түр хаагдсан байна.",
    rejectError: "Даралт бүртгэгдсэнгүй. Дахин оролдоно уу.",
  },

  rules: {
    title: "Журам",
    eyebrow: "Лотын дэг",
    lede: "Лот зургаан тойрогтой. Үндсэн хуваариар нийт 2 цаг 45 минут үргэлжилж, тойрог бүрд дарах хугацаа багасна. Лот бүрийн хуваарь тухайн лотын хуудсанд бичигдсэн байдаг. Цаг дуусахад хамгийн сүүлд дарсан хүн ялна.",
    table: {
      round: "Тойрог",
      bidClock: "Дарах хугацаа",
      duration: "Үргэлжлэх",
      /* Хүснэгтийн доорх тайлбар: лот бүр өөр хуваарьтай байж болно. */
      note: "Энэ бол үндсэн хуваарь. Лот бүр тойргийн өөр хугацаа, дарах хугацаатай байж болох бөгөөд тухайн лотын хуудсанд заасан хуваарь мөрдөгдөнө.",
    },
    pointsTitle: "Нэг дарах үнэ",
    pointsBody:
      "Товчийг дарах бүрт тухайн лотын нэг дарах үнэ таны онооны үлдэгдлээс хасагдана. Үнийг лот бүр дээр зарлана. 1 оноо нь 1 000₮-тэй тэнцэнэ. Үлдэгдэл хүрэлцэхгүй бол дарах боломжгүй.",
    entryFeeTitle: "Анх орох хураамж",
    entryFeeBody:
      "Лот тойрог бүрээр анх орох хураамжтай байж болно. Тухайн лотод анх удаа дарахад тэр тойргийн хураамж нэг дарах үнэ дээр нэмэгдэж нэг удаа хасагдана; дараагийн даралтууд зөвхөн нэг дарах үнэтэй. Хураамжийг лот бүрийн хуудсанд зарлах бөгөөд товчийг дарахаас өмнө харагдана.",
    clocksEndTitle: "Лот хэзээ дуусах вэ",
    clocksEndBody:
      "Зөвхөн 6-р тойрогт. Хамгийн сүүлийн тойрогт шилжих газар байхгүй тул хоёр цагийн аль нэг нь дуусмагц лот хаагдана.",
    winnerTitle: "Хэн ялах вэ",
    winnerBody:
      "Лот хаагдах мөчид товчийг хамгийн сүүлд дарсан хүн ялна. Хэдэн удаа дарсан нь ялахад нөлөөлөхгүй. Ялагч нэмэлт төлбөр төлөхгүй.",
  },

  auth: {
    /* Мессеж илгээгч тасалдсан үед. Хэрэглэгчийн буруу биш гэдгийг хэлж,
       дахин оролдох, эсвэл холбогдох гарц үлдээнэ — "серверийн алдаа" гэсэн
       хоосон хуудас нь сайт бүхэлдээ унасан мэт уншигддаг. */
    codeUndelivered:
      "Баталгаажуулах код илгээх боломжгүй байна. Түр хүлээгээд дахин оролдоно уу — асуудал үргэлжилвэл бидэнтэй холбогдоно уу.",

    /* Овог, нэр тусад нь. Нэг талбарт нийлүүлбэл дараа нь салгах арга байхгүй —
       "Мөнхболд Тэмүүлэн"-ий аль нь овог болохыг машин мэдэхгүй, хоёр дараалал
       хоёулаа монголоор жам ёсны. */
    familyName: "Овог",

    loginTitle: "Нэвтрэх",
    loginLede: "Дуудлага худалдаанд оролцохын тулд бүртгэлдээ нэвтэрнэ үү.",
    registerTitle: "Бүртгүүлэх",
    registerLede:
      "Оролцогчийн бүртгэл үүсгэснээр танд паддлын дугаар олгогдоно.",

    /* Зөвхөн нэр. Овог нь дээрх `familyName` талбарт тусад нь. */
    name: "Нэр",
    phone: "Утасны дугаар",
    password: "Нууц үг",
    passwordConfirm: "Нууц үгээ давтах",
    passwordHint: "Хамгийн багадаа 8 тэмдэгт.",

    showPassword: "Нууц үг харуулах",
    hidePassword: "Нууц үг нуух",
    forgot: "Нууц үгээ мартсан уу?",
    remember: "Намайг сана",

    /* Холбоосууд нь энэ өгүүлбэрийн ард жагсана — нэрсийг хоёр удаа давтахгүй. */
    terms: "Дараах баримт бичгийг уншиж танилцаад зөвшөөрч байна:",

    noAccount: "Бүртгэлгүй юу?",
    haveAccount: "Бүртгэлтэй юу?",

    /* 18+. Насны шаардлагыг чагтаар биш, төрсөн огноогоор шалгана — чагт нь
       "би 18 хүрсэн" гэсэн мэдэгдэл, огноо нь шалгаж болох баримт. */
    dateOfBirth: "Төрсөн огноо",
    dateOfBirthHint: "Оролцоход 18 нас хүрсэн байх шаардлагатай.",
    ageError: "Дуудлага худалдаанд оролцохын тулд 18 нас хүрсэн байх ёстой.",

    /* ── Phone verification and reset ─────────────────────────────────────
     * The number is echoed back so the bidder can see at a glance that they
     * typed it correctly, which is the usual reason a code never arrives.
     */
    codeSent: (phone: string) =>
      `${phone} дугаар руу 6 оронтой код илгээлээ. Код 10 минут хүчинтэй.`,
    code: "Баталгаажуулах код",
    verify: "Баталгаажуулах",
    resend: "Кодыг дахин илгээх",
    working: "Түр хүлээнэ үү…",

    /* ── Email, and the reset that comes by SMS or by email ──────────────── */
    email: "И-мэйл",
    emailHint:
      "Нууц үгээ мартвал сэргээх кодыг SMS эсвэл энэ хаяг руу авч болно.",

    forgotTitle: "Нууц үг сэргээх",
    forgotLede:
      "Сэргээх кодыг SMS эсвэл и-мэйлээр авч болно. Бүртгэлтэй бол код илгээнэ.",
    resetVia: "Кодыг хаанаас авах вэ",
    viaSms: "SMS",
    viaEmail: "И-мэйл",
    /* Accounts from before email was asked for have none on file. */
    forgotNoEmail: "Бүртгэлдээ и-мэйл нэмээгүй бол SMS-ээр сэргээнэ үү.",
    forgotNoPhone:
      "Дугаараа ашиглах боломжгүй бол и-мэйлээр сэргээнэ үү. Аль нь ч болохгүй бол бидэнтэй холбогдоно уу.",
    /* The address is echoed back for the same reason the phone is: a typo is
       the usual reason nothing arrives. And spam folders eat these. */
    resetSent: (email: string) =>
      `${email} хаяг руу 6 оронтой код илгээлээ. Код 10 минут хүчинтэй. Ирэхгүй бол «Спам» хавтсаа шалгана уу.`,
    newPassword: "Шинэ нууц үг",
    newPasswordConfirm: "Шинэ нууц үгээ давтах",
    resetSubmit: "Нууц үг солих",
    sendCode: "Код илгээх",
    otherEmail: "Өөр хаяг оруулах",
    otherPhone: "Өөр дугаар оруулах",
    /* Step three: the code is confirmed, only the new password is left. */
    resetVerified: "Код баталгаажлаа. Шинэ нууц үгээ хоёр удаа оруулна уу.",
    passwordsMismatch: "Нууц үг хоёулаа таарахгүй байна.",
    passwordsMatch: "Нууц үг таарч байна.",
    startOver: "Эхнээс нь эхлэх",

    /* The reset text. Kept inside one SMS part — 65 Cyrillic characters —
       because a second part doubles what every reset costs. */
    resetSmsBody: (brand: string, code: string, minutes: number) =>
      `${brand} нууц үг сэргээх код: ${code}. ${minutes} минут хүчинтэй.`,

    /* The email itself. Plain text: it carries one number, and a styled
       message is one more thing for a spam filter to dislike. */
    resetEmailSubject: "нууц үг сэргээх код",
    resetEmailBody: (brand: string, code: string, minutes: number) =>
      [
        "Сайн байна уу,",
        "",
        `${brand} нууц үг сэргээх код: ${code}`,
        "",
        `Код ${minutes} минутын дотор хүчинтэй. Кодыг хэнд ч бүү хэлээрэй — ${brand}-ийн ажилтан үүнийг хэзээ ч асуухгүй.`,
        "",
        "Та энэ хүсэлтийг илгээгээгүй бол энэ захидлыг үл тоомсорлоно уу. Нууц үг тань өөрчлөгдөхгүй.",
      ].join("\n"),
  },

  lots: {
    eyebrow: "Каталог",
    title: "Лотууд",
    heroTitle: ["Онцгойг ол.", "Өөрийн болго."],
    featured: "Каталогоос",
    collectionTitle: "Таны дараагийн олдвор",
    collectionLede: "Лот бүрд шинэ боломж бий.",
    searchLabel: "Лот хайх",
    searchPlaceholder: "Нэр, брэнд, лотын дугаар…",
    clearSearch: "Хайлтыг арилгах",
    searchEmpty: "Таны хайлтад тохирох лот олдсонгүй.",
    searchEmptyHint: "Өөр нэр, брэнд эсвэл лотын дугаараар хайгаарай.",
    lede: "Шууд явагдаж буй, удахгүй эхлэх болон дуусгавар болсон бүх лот. Лот бүр өөрийн танхимтай — шууд явагдаж буй лот руу орвол тэр дороо дарж эхэлнэ.",
    liveSection: "Шууд явагдаж байна",
    upcomingSection: "Удахгүй эхэлнэ",
    resultsSection: "Дууссан",
    /* ── Хоосон байдал хоёр өөр зүйл ──────────────────────────────────────
     * "Энэ шүүлтүүрт алга" гэдэг нь өөр шүүлтүүрт байгаа гэсэн үг — өөр рүү
     * очих зам заана. Харин каталог бүхэлдээ хоосон бол шүүлтүүр солих нь
     * тус болохгүй; тэр үед "буруу ангилал сонгосон" гэж хэлэх нь хүнийг
     * дэмий эргүүлж, дараа нь гаргана.
     */
    empty: "Энэ ангилалд лот алга.",
    /* Хоосон шүүлтүүрээс лоттой шүүлтүүр рүү чиглүүлнэ. */
    emptyOther: (filter: string) => `«${filter}» лотуудыг үзэх`,
    emptyHouse: "Одоогоор жагсаасан лот алга.",
    emptyHouseHint:
      "Дараагийн дуудлага худалдаа бэлтгэгдэж байна. Журамтай танилцаж, эхлэхэд бэлэн байгаарай.",
    countLabel: (n: number) => `${n} лот`,

    filterLive: "Шууд",
    filterUpcoming: "Удахгүй",
    filterResults: "Дууссан",

    /* ── Нүүр хуудасны шинэ хэсгүүд ─────────────────────────────────────── */
    carouselLabel: "Онцлох лотууд",
    goToSlide: (n: number) => `${n}-р онцлох лот`,
    marqueeLabel: "Шууд явагдаж буй лотууд",
    bidsCount: (n: number) => `${n} удаа дарсан`,
    roundShort: (n: number) => `${n}-р тойрог`,
    startsIn: "Эхлэхэд",
    days: (n: number) => `${n} өдөр`,
    startingNow: "Эхэлж байна",
    /* Картан дээр: шууд лотын оролцогчдын тоо, эхэлсэн цаг. Нэг дарахын үнийг
       картан дээр харуулахгүй — лот руу орсны дараа л мэдэгдэнэ. */
    cardLive: "Шууд",
    participantsUnit: "оролцогч",
    startedAt: "Эхэлсэн",
    watchAdd: "Хадгалах",
    watchRemove: "Хадгалснаас хасах",
    watchSignIn: "Хадгалахын тулд нэвтэрнэ үү",
    quickView: "Хурдан харах",
    quickClose: "Хаах",
    quickOpen: "Лотыг үзэх",
    quickEnter: "Танхимд орох",
    soldEyebrow: "Үр дүн",
    soldTitle: "Саяхны ялагчид",
    soldMeta: (round: number, bids: number) =>
      `${round}-р тойрогт · ${bids} удаа дарсан`,
    soldAll: "Бүх үр дүн",
    howEyebrow: "Хэрхэн явагддаг",
    howTitle: "Гурван алхам, нэг ялагч",
    howSteps: [
      {
        title: "Зургаан тойрог",
        body: "Лот бүр зургаан тойрогтой бөгөөд лотын хуудсанд заасан хугацаанд заавал дуусна (үндсэн хуваариар 2 цаг 45 минут). Товч дарах бүрт хугацаа дахин тоологдоно.",
      },
      {
        title: "Хугацаа хумигдана",
        body: "Хэн ч дарахгүй хугацаа дуусвал дараагийн тойрог эхэлж, хариу өгөх хугацаа 5 минутаас 5 секунд хүртэл богиносно.",
      },
      {
        title: "Сүүлд дарсан нь ялна",
        body: "6-р тойрогт цаг дуусмагц лот хаагдаж, товчийг хамгийн сүүлд дарсан оролцогч лотыг авна.",
      },
    ],
    statsEyebrow: "Тоогоор",
    statLots: "Нийт лот",
    statBidsToday: "Сүүлийн 24 цагийн даралт",
    statBidders: "Оролцогч",

    prev: "Өмнөх",
    next: "Дараах",
    pageLabel: (n: number) => `${n}-р хуудас`,
    showing: (from: number, to: number, total: number) =>
      `${total}-аас ${from}–${to}`,
  },

  contact: {
    eyebrow: "Холбоо барих",
    headline: ["Бидэнтэй", "холбогдоорой."],
    lede: "Бүртгэл, оноо цэнэглэх, ялсан лотоо хүлээн авах талаар асуух зүйл байвал бидэнд бичээрэй. Ажлын өдөрт хариу өгнө.",

    detailsTitle: "Хаяг, холбоо",
    addressLabel: "Хаяг",
    address: "Улаанбаатар, Чингэлтэй дүүрэг, 4-р хороо",
    phoneLabel: "Утас",
    phone: "+976 96699101",
    emailLabel: "И-мэйл",
    email: "info@rubyx.mn",
    hoursLabel: "Ажиллах цаг",
    hours: "Даваа–Баасан · 10:00–19:00",

    formTitle: "Мессеж илгээх",
    fieldName: "Овог нэр",
    fieldContact: "Утас эсвэл и-мэйл",
    fieldTopic: "Сэдэв",
    fieldMessage: "Мессеж",
    topics: [
      "Ерөнхий асуулт",
      "Бүртгэл, нэвтрэлт",
      "Оноо, төлбөр",
      "Ялсан лот хүлээн авах",
    ],
    send: "Илгээх",
    sent: "Мессеж хүлээн авлаа. Ажлын өдөрт хариу өгнө.",
  },

  about: {
    eyebrow: "Бидний тухай",
    headline: ["Цаг хугацаа", "шийднэ."],
    lede: "RubyX бол зургаан тойрогтой, тойрог бүрд дарах хугацаа нь хумигддаг онлайн дуудлага худалдааны танхим. Цаг дуусах мөчид хамгийн сүүлд дарсан нь ялна.",

    storyTitle: "Яагаад зургаан тойрог вэ",
    storyBody:
      "Сонгодог дуудлага худалдаа цагаар үргэлжилж, оролцогчид эцэст нь ядраад шийдвэрээ хойшлуулдаг. Бид эсрэгээр нь хийсэн: тойрог давах тусам дарах хугацаа хумигдаж, 5 минутаас 5 секунд болно. Сүүлийн тойрогт бодох цаг үлддэггүй — зөвхөн шийдэх цаг үлддэг.",

    principlesTitle: "Зарчим",
    principles: [
      {
        title: "Ил тод байдал",
        body: "Даралт бүр бодит цагт, бүх оролцогчид ижил хугацаанд харагдана.",
      },
      {
        title: "Шалгагдсан гарал үүсэл",
        body: "Танхимд орох лот бүр гарал үүсэл, хадгалалтын байдлын шалгуур давсан байна. Тодорхойгүй зүйлийг бид тодорхойгүй гэж бичдэг.",
      },
      {
        title: "Тэгш боломж",
        body: "Тойргийн дундаас нэгдсэн оролцогч тухайн тойргийн дугаараар үржүүлсэн доод хэмжээгээр эхэлдэг. Хожуу ирсэн нь давуу тал болдоггүй.",
      },
    ],

    numbersTitle: "Тоо баримт",
    contactTitle: "Холбоо барих",
    contactBody:
      "Лот тавих, оролцогчоор бүртгүүлэх, эсхүл үнэлгээ хийлгэх талаар бидэнтэй холбогдоно уу.",
    contactNote: "Улаанбаатар хот",
  },

  /* Сайтад анх орох үед нэг удаа гарах анхааруулга
     (src/components/site/EntryNotice.tsx). Энд дурдсан бүхэн /terms болон
     /rules-д аль хэдийн бичигдсэн — шинэ нөхцөл нэмэхгүй, зөвхөн хамгийн
     чухлыг нь урьдчилан хэлнэ. */
  notice: {
    eyebrow: "Анхааруулга",
    title: "Оролцохын өмнө",
    lede: "RubyX дээрх дуудлага худалдаа хурд, шийдвэр дээр суурилдаг. Нэгдэхээсээ өмнө дараах зүйлийг анхааралтай уншина уу.",
    points: [
      "Товч дарах бүрт таны онооноос нэг дарах үнэ хасагдана. Лот ялсан эсэхээс үл хамааран зарцуулсан оноо буцаагдахгүй.",
      "Ялалт хэнд ч баталгаатай биш — олон удаа дарсан нь ялна гэсэн үг биш.",
      "Зөвхөн 18 нас хүрсэн хүн оролцоно.",
      "Алдсан ч амьдралд тань нөлөөлөхгүй хэмжээний мөнгөөр л оролцоорой.",
    ],
    responsibility:
      "Платформыг ашиглах, дуудлага худалдаанд оролцох эсэхээ та өөрөө шийдэх бөгөөд түүнээс үүдэх үр дагаврын хариуцлагыг бүрэн хүлээнэ.",
    readMore: "Дэлгэрэнгүй:",
    accept: "Ойлголоо, зөвшөөрч байна",
  },

  /* Огноо сонгох хайрцгууд (src/components/site/DateSelect.tsx). Хөтчийн
     өөрийн «mm/dd/yyyy» хэлбэрийн оронд. */
  date: {
    year: "Он",
    month: "Сар",
    day: "Өдөр",
    hour: "Цаг",
    minute: "Минут",
    monthName: (m: number) => `${m}-р сар`,
  },

  footer: {
    rights: "Бүх эрх хуулиар хамгаалагдсан",
    contact: "Холбоо барих",
    terms: "Үйлчилгээний нөхцөл",
    privacy: "Нууцлалын бодлого",

    /* Багануудын гарчиг. Долоон холбоосыг бүлэглэлгүй нэг эгнээнд тавихад
       уншигч аль нь юу болохыг ялгаж чаддаггүй — гарчиг нь тэр ажлыг хийнэ. */
    groupCatalogue: "Каталог",
    groupHouse: "Танхим",
    groupLegal: "Эрх зүй",

    /*
     * Дуудлага худалдаа зохион байгуулагч нь хэн болохыг ил заана — ялагч
     * хэнтэй гэрээ байгуулж байгаагаа мэдэх ёстой.
     */
    company: "Ruby Treasures ХХК",
    address: "Улаанбаатар, Чингэлтэй дүүрэг, 4-р хороо",
    /* The "18+" itself is the badge beside it (Footer.tsx). */
    ageNotice: "Оролцоход насны шаардлага тавигдана",
  },

  /* ── Legal pages ────────────────────────────────────────────────────────
   * Эдгээр нь эрх зүйн бичиг баримтын СУУРЬ бөгөөд хуульчаар хянуулаагүй.
   * Нээхээс өмнө хянуулах ёстой — `things-to-do.md`-г үзнэ үү.
   */
  legal: {
    lastUpdated: "Сүүлд шинэчилсэн",
    contactPrompt: "Асуулт, хүсэлт байвал:",
  },

  terms: {
    eyebrow: "Эрх зүй",
    title: "Үйлчилгээний нөхцөл",
    lede: "Энэхүү нөхцөл нь RubyX платформыг ашиглах, дуудлага худалдаанд оролцох, төлбөр тооцоо хийхтэй холбоотой талуудын эрх, үүргийг тодорхойлно.",
  },

  privacy: {
    eyebrow: "Эрх зүй",
    title: "Нууцлалын бодлого",
    lede: "Бид ямар мэдээлэл цуглуулж, юунд ашиглаж, хэнтэй хуваалцаж, хэрхэн хамгаалж, хэр удаан хадгалдаг, мөн та ямар эрхтэй болохыг энд тайлбарлав.",
  },

  /* Messages sent to a user, by text or in the bell. `name` is «title» (code). */
  notify: {
    wonSms: (name: string) =>
      `Баяр хүргэе! Та ${name} лотын ялагч боллоо. Ажлын 7 хоногийн дотор бидэнтэй холбогдоно уу.`,
    wonBell: (name: string) =>
      `🎉 Баяр хүргэе! Та ${name} лотын ялагч боллоо. Лотоо хүлээн авахын тулд ажлын 7 хоногийн дотор бидэнтэй холбогдоно уу.`,
  },

  account: {
    profileTitle: "Миний бүртгэл",
    profileLede: "Таны үлдэгдэл, мэдээлэл, тохиргоо.",
    walletTitle: "Хэтэвч",
    walletLede: "Оноо худалдан авах, гүйлгээний түүхээ харах.",

    balance: "Үлдэгдэл",
    bidsPlaced: "Нийт дарсан",
    lotsEntered: "Оролцсон лот",
    lotsWon: "Хожсон лот",
    spent: "Зарцуулсан",

    name: "Нэр",
    paddle: "Паддлын дугаар",
    phone: "Утас",
    memberSince: "Бүртгүүлсэн",
    signOut: "Гарах",

    bidHistory: "Дарсан түүх",
    bidHistoryEmpty: "Та хараахан дараагүй байна.",
    wonLots: "Хожсон лотууд",
    wonLotsEmpty: "Хожсон лот алга.",
    /* Ялагчид 7 хоногийн дотор холбогдох үүрэгтэй — /terms-д заасан. */
    winnerAction:
      "Ажлын 7 хоногийн дотор бидэнтэй холбогдож лотоо хүлээн авах нөхцөлөө тохирно уу.",

    packages: "Онооны багц",
    /* Хэтэвчний картууд. Текст цөөн: дүн, үнэ, хямдрал, товч. */
    topupCta: "Цэнэглэх",
    topupPending: "Түр хүлээнэ үү…",
    discountOff: (pct: number) => `-${pct}%`,
    saves: (mnt: string) => `${mnt}₮ хэмнэнэ`,
    customTitle: "Дурын дүн",
    customRange: (min: string, max: string) => `${min} – ${max} оноо`,
    customLabel: "Цэнэглэх оноо",
    badTopupPoints: (min: string, max: string) =>
      `${min}-аас ${max} хүртэлх бүхэл тоогоор оноо оруулна уу.`,
    buy: "Худалдан авах",
    transactions: "Гүйлгээний түүх",
    transactionsEmpty: "Гүйлгээ алга.",
    topupHistory: "Цэнэглэлтийн түүх",
    paidNotice: (points: number) => `${points} оноо дансанд нэмэгдлээ.`,

    verifyFirst: "Оноо худалдан авахын өмнө утасны дугаараа баталгаажуулна уу.",
    notSignedIn: "Нэвтэрч орно уу.",

    notifications: "Мэдэгдэл",
    notificationsEmpty: "Мэдэгдэл алга.",
    /* Дээд тал нь ийм тоо харуулна; түүнээс дээш бол "9+". */
    unreadCap: 9,
    notificationsAll: "Бүгдийг харах",
    notificationsNew: "шинэ",

    settings: "Тохиргоо",
    settingsLede: "Нэр, и-мэйл, нууц үгээ өөрчлөх.",

    /* The profile's three tabs and its two cards. */
    tabInfo: "Миний мэдээлэл",
    tabWon: "Ялсан лотууд",
    tabSecurity: "Аюулгүй байдал",
    edit: "Засах",
    add: "Нэмэх",
    cancel: "Болих",
    verified: "Баталгаажсан",
    unverified: "Баталгаажаагүй",
    summary: (lots: number, won: number, presses: number) =>
      `${lots} лотод оролцсон · ${won} ялалт · ${presses} удаа дарсан`,
    wonOn: "Ялсан",
    displayName: "Харагдах нэр",
    displayNameHint:
      "Дуудлага худалдааны танхимд таныг паддлын дугаараар харуулна — нэр тань бусад оролцогчид харагдахгүй.",
    nameSave: "Нэр хадгалах",
    passwordChange: "Нууц үг солих",
    passwordChangeHint:
      "Солиход бүх төхөөрөмжөөс гарна. Та энэ цонхондоо нэвтэрсэн хэвээр үлдэнэ.",
    currentPassword: "Одоогийн нууц үг",
    newPassword: "Шинэ нууц үг",
    newPasswordConfirm: "Шинэ нууц үгээ давтах",
    saving: "Хадгалж байна…",

    /* The reset address. Changing it needs the password: whoever holds this
       inbox can reset the account. */
    email: "И-мэйл",
    emailNone: "Нэмээгүй",
    emailChange: "И-мэйл хадгалах",
    emailChangeHint:
      "Нууц үгээ мартвал сэргээх кодыг SMS эсвэл энэ хаяг руу авч болно. Өөрчлөхөд одоогийн нууц үг шаардлагатай.",
    emailMissing:
      "Танд и-мэйл бүртгэгдээгүй байна. Нууц үгээ мартвал сэргээх боломжгүй — доор нэмнэ үү.",

    settlements: "Төлбөр хүлээгдэж буй",
    settlementsEmpty: "Төлөх зүйл алга.",
    dueBy: "Хугацаа",
    overdue: "Хугацаа хэтэрсэн",
    settlementStatus: {
      due: "Төлөгдөөгүй",
      paid: "Төлөгдсөн",
      waived: "Чөлөөлсөн",
      forfeited: "Хүчингүй",
    } as Record<string, string>,

    kind: {
      topup: "Цэнэглэлт",
      join_fee: "Лотод орох хураамж",
      press: "Товч дарсан",
      hammer_settlement: "Лотын төлбөр",
      refund: "Буцаалт",
      adjustment: "Тохируулга",
      bonus: "Урамшуулал",
    } as Record<string, string>,

    status: {
      pending: "Хүлээгдэж буй",
      paid: "Төлөгдсөн",
      failed: "Амжилтгүй",
      expired: "Хугацаа дууссан",
    } as Record<string, string>,
  },

  admin: {
    title: "Удирдлага",
    lede: "Лот, хэрэглэгч, гүйлгээ, статистик.",
    forbidden: "Танд энэ хуудсанд хандах эрх алга.",

    statLots: "Нийт лот",
    statLive: "Шууд явж буй",
    statUsers: "Хэрэглэгч",
    statTopups: "Цэнэглэлт (₮)",

    lots: "Лотууд",
    users: "Хэрэглэгчид",

    /* ── Instant ялагч ───────────────────────────────────────────────────
     * Лот хаагдахад ялагч автоматаар тодорно: сүүлд дарсан хүн, эсвэл лот
     * явагдаж байхад админы урьдчилан сонгосон Instant ялагч. Хаагдсаны дараа
     * гараар шийдэх зүйл үлддэггүй.
     */
    instantWinner: "Instant ялагч",
    /* Даралт ороогүй лот — сонгох хэсэг яагаад алга байгааг хэлнэ. */
    designateAfterPress:
      "Хэн нэгэн дармагц Instant ялагчийг энд сонгох боломжтой.",
    pickWinner: "Ялагчийг сонгох",
    designateHint:
      "Лот хаагдахгүй, ердийнхөөрөө үргэлжилнэ. Цаг дуусахад хэн сүүлд дарснаас үл хамааран сонгосон оролцогч ялагчаар зарлагдана. Сонгоогүй бол хамгийн сүүлд дарсан хүн ялна.",
    designateSubmit: "Instant ялагчаар сонгох",
    designateChange: "Instant ялагчийг солих",
    designateClear: "Instant ялагчийг цуцлах",
    designatedNow: (who: string) =>
      `Instant ялагч: ${who} — лот дуусахад зарлагдана.`,
    designated: (paddle: string) =>
      `${paddle} Instant ялагчаар сонгогдлоо. Лот дуусахад зарлагдана.`,
    designationCleared:
      "Instant ялагч цуцлагдлаа. Лот дуусахад хамгийн сүүлд дарсан хүн ялна.",
    designatedBadge: "Instant",
    /* Оролцогч бүрийн хүснэгт. */
    biddersHeading: "Оролцогчид",
    biddersColName: "Оролцогч",
    biddersColBids: "Дарсан тоо",
    biddersColSpent: "Зарцуулсан оноо",
    biddersColRound: "Сүүлд дарсан тойрог",
    biddersColBalance: "Үлдэгдэл оноо",
    lastPresserBadge: "Сүүлд дарсан",
    suspendedMark: "түр хаагдсан",
    winnerNotePlaceholder: "Тайлбар (заавал биш)",
    winnerOverrideWarning:
      "⚠ Та сүүлд дарсан хүнээс өөр хүнийг сонгож байна. Шалтгааныг тайлбартаа заавал бичнэ үү.",
    closedNow: "Лот хаагдлаа.",

    /* Сүүлд дарсан хүн ялсан лот — эсвэл энэ журмаас өмнө цагаар зарагдсан. */
    awardedByClock: "Сүүлд дарсан хүн ялсан",
    awardedBy: (paddle: string) => `${paddle} Instant ялагч сонгосон`,
    lotPage: "Лотын удирдлага",
    backToDashboard: "Самбар руу",
    viewRoom: "Танхимыг үзэх",
    lotState: "Төлөв",
    lotNotFound: "Лот олдсонгүй.",
    ledgerDriftWarning:
      "⚠ Дараах хэрэглэгчдийн кэшлэгдсэн үлдэгдэл гүйлгээний нийлбэртэй таарахгүй байна. Энэ нь мөнгө үүсэж эсвэл алга болсныг илтгэнэ.",

    /* ── Ирсэн мессеж ────────────────────────────────────────────────────
     * /contact-аас ирсэн бичиг. Хариулаагүй нь эхэнд — хамгийн удаан хүлээсэн
     * хүн хамгийн түрүүнд харагдах ёстой.
     */
    contactInbox: "Ирсэн мессеж",
    contactEmpty: "Ирсэн мессеж алга.",
    contactUnhandled: (n: number) => `${n} хариулаагүй`,
    contactFrom: "Илгээгч",
    contactReach: "Холбоо барих",
    contactTopic: "Сэдэв",
    contactMarkHandled: "Хариулсан гэж тэмдэглэх",
    contactHandled: "Хариулсан",
    contactMarked: "Хариулсан гэж тэмдэглэлээ.",

    lotTitle: "Лотын нэр",

    exportButton: "Excel татах",
    exportHint:
      "Цэнэглэлт, лотын төлбөр, гүйлгээ — гурван хуудастай .xlsx файл.",

    /* ── Controls ────────────────────────────────────────────────────────
     * Устгах чанартай үйлдэл бүр шалтгаан шаарддаг. Аудитын мөр нь "юу
     * болсныг" хэлнэ; "яагаад" гэдгийг тухайн үед нь бичүүлж байж л мэднэ.
     */
    newLot: "Шинэ лот",
    create: "Үүсгэх",
    lotId: "Лотын дугаар",
    lotCode: "Код",
    category: "Ангилал",
    images: "Гэрэл зургууд",
    imagesHint: "/media/lots/101/01.jpg | Урд тал | Зураг: Нэр (CC BY 4.0)",
    imagesNote:
      "Оруулсан зураг бүр энд мөр болж нэмэгдэнэ: зам | тайлбар | эх сурвалж. Эхнийх нь нүүр зураг. Эх сурвалжийг зөвхөн лицензтэй (CC BY гэх мэт) зурагт бичнэ.",
    imagePaths: "Зургийн жагсаалт (гараар засах)",
    upload: "Зураг оруулах",
    uploading: "Оруулж байна…",
    uploadFailed: "Зураг оруулж чадсангүй. Дахин оролдоно уу.",
    uploadUnreadable:
      "Энэ зургийг уншиж чадсангүй — JPEG, PNG эсвэл WebP оруулна уу.",
    imageCover: "Нүүр",
    imageMakeCover: "Нүүр болгох",
    imageRemove: "Зургийг хасах",
    editLot: "Лотын мэдээлэл засах",
    save: "Хадгалах",
    scheduleLocked:
      "Лот нээгдсэн тул нэг дарах үнэ, эхлэх цаг, тойргийн хуваарь, хураамжийг өөрчлөх боломжгүй. Нэр, тайлбар, зургийг засаж болно.",
    /* Лот үүсгэх маягт. Аль ч талбар заавал биш. */
    pressCost: "Нэг дарах үнэ (оноо)",
    optionalNote:
      "Бүх талбар заавал биш — хоосон үлдээсэн ч лот үүснэ. Дараа нь засаж болно.",
    lotTitleAuto: "Хоосон бол «Лот 004» гэх мэт",
    opensAtAuto: "Эхлэх цагийг сонгоогүй бол 1 цагийн дараа эхэлнэ.",
    moreDetails: "Нэмэлт мэдээлэл",
    rounds: "Тойргийн хуваарь",
    roundsNote:
      "Тойрог бүр хэдэн минут үргэлжлэх, дарах хугацаа хэдэн секунд байх, тухайн тойрогт анх орж буй хүн хэдэн оноо хураамж төлөхийг тохируулна. Хоосон хугацаа үндсэн хуваарийг авна, хоосон хураамж хураамжгүй.",
    roundCol: "Тойрог",
    roundMinutes: "Хугацаа (мин)",
    roundClock: "Дарах хугацаа (сек)",
    roundFee: "Анх орох хураамж (оноо)",
    roundsTotal: (min: number) =>
      `Нийт: ${minutesLabel(min)} (дарах хугацаа дуусвал лот эрт хаагдаж болно).`,
    entryFeeRound: (round: number) => `${round}-р тойрог`,
    categories: {
      antique: "Эртний эдлэл",
      painting: "Уран зураг",
      timepiece: "Цаг",
      jewellery: "Үнэт эдлэл",
      arms: "Зэвсэг",
      manuscript: "Гар бичмэл",
    },
    lotIdAuto: "Хоосон бол автоматаар",
    lotCodeAuto: "Хоосон бол дугаар",
    preview: "Урьдчилан харах",
    previewHint: "Каталогид ингэж харагдана.",
    previewUntitled: "Лотын нэр",
    /* Сервер UTC бүсэд ажилладаг ч оруулсан цагийг Улаанбаатарын цаг гэж уншина. */
    houseTime: "Улаанбаатарын цагаар",
    low: "доод",
    high: "дээд",

    manage: "Удирдах",
    close: "Хаах",
    cancel: "Цуцлах",
    reschedule: "Хойшлуулах",
    confirmClose: "Тийм, хаа",
    confirmCancel: "Тийм, цуцал",
    deleteLot: "Устгах",
    confirmDelete: "Тийм, устга",
    deleteWarningOpen:
      "Лот сайтаас бүр мөсөн устгагдана. Энэ лотод зарцуулсан бүх оноо дарсан хүн бүрт буцаагдана. Буцаах боломжгүй.",
    deleteWarningDone:
      "Дууссан лот сайтаас бүр мөсөн устгагдана — ялагч, даралтын бүртгэл хамт устна. Зарцуулсан оноо буцаагдахгүй. Буцаах боломжгүй.",
    lotDeleted: (refunds: number) =>
      refunds > 0
        ? `Лот устгагдаж, ${refunds} хүнд оноо буцаагдлаа.`
        : "Лот устгагдлаа.",
    applyStatus: "Төлөв өөрчлөх",
    applyRole: "Эрх өөрчлөх",
    roleNote:
      "bidder — энгийн оролцогч. admin — удирдлагын самбарт нэвтэрнэ. Эрх бууруулбал тухайн хэрэглэгчийн бүх сесс тэр дороо цуцлагдана.",
    applyAdjust: "Оноо тохируулах",
    reasonPlaceholder: "Шалтгаан (заавал биш)",
    memoPlaceholder: "Тайлбар (хэрэглэгч харна)",

    /* ── Үнэгүй оноо ─────────────────────────────────────────────────────
     * Бэлэг ба засвар хоёр өөр зүйл. Засварыг чимээгүй хийнэ; бэлгийг эзэнд нь
     * хэлж байж бэлэг болно. Тиймээс тусдаа маягт, тусдаа бүртгэл.
     */
    grantBonus: "Үнэгүй оноо бэлэглэх",
    applyBonus: "Бэлэглэх",
    bonusNote:
      "Хэрэглэгчид төлбөргүй оноо нэмнэ — угтах бэлэг, урамшуулал, уучлалт. Хэрэглэгчид мэдэгдэл очиж, хэтэвчний түүхэнд «Урамшуулал» гэж харагдана.",
    bonusAmountPlaceholder: (max: number) => `Оноо (1–${max})`,
    bonusMemoPlaceholder: "Учир нь (заавал биш, хэрэглэгч харна)",
    bonusGranted: (points: number, balance: number) =>
      `${points} оноо бэлэглэлээ. Шинэ үлдэгдэл: ${balance} оноо.`,

    /* ── Гараар бүртгэх төлбөр ───────────────────────────────────────────
     * Бэлнээр эсвэл данс руу шууд төлсөн мөнгө. Бэлэг биш, засвар ч биш —
     * хүн төлсөн тул «Цэнэглэлт»-д тоологдоно.
     */
    recordPayment: "Төлбөр бүртгэж оноо нэмэх",
    paymentNote: (pointMnt: number) =>
      `Бэлнээр эсвэл данс руу шилжүүлж төлсөн мөнгийг бүртгэнэ (1 оноо = ${pointMnt}₮). «Цэнэглэлт»-д тоологдож, Excel тайланд гарна. Хэрэглэгчид мэдэгдэл очно.`,
    paymentAmountPlaceholder: "Дүн (₮)",
    paymentPoints: (points: number) => `= ${points} оноо`,
    paymentMethodCash: "Бэлэн мөнгө",
    paymentMethodBank: "Дансны шилжүүлэг",
    paymentRefBank: "Гүйлгээний дугаар",
    paymentRefCash: "Баримтын дугаар (заавал биш)",
    paymentMemoPlaceholder: "Тэмдэглэл (заавал биш)",
    applyPayment: "Бүртгэх",
    paymentRecorded: (amount: string, points: number, balance: number) =>
      `${amount}₮ бүртгэгдэж ${points} оноо нэмэгдлээ. Шинэ үлдэгдэл: ${balance} оноо.`,
    paymentDuplicate: "Энэ төлбөр аль хэдийн бүртгэгдсэн — дахин нэмээгүй.",
    paymentRefTaken:
      "Энэ гүйлгээний дугаар өмнө нь бүртгэгдсэн байна. Нэг төлбөрийг хоёр удаа оруулах боломжгүй.",
    paymentBadAmount: "Дүн буруу байна.",

    /* ── Хэрэглэгчийн өмнөөс бүртгэл нээх ────────────────────────────────
     * Биечлэн эсвэл утсаар ирсэн хүнд. Утас нь баталгаажсан гэж бүртгэгдэнэ —
     * оператор тухайн хүнтэй шууд харьцаж байгаа нь SMS кодын орлох шалгалт.
     */
    newUser: "Шинэ хэрэглэгч",
    createUserNote:
      "Хэрэглэгчийн өмнөөс энгийн оролцогчийн бүртгэл нээнэ. Зөвхөн утасны дугаар хэрэгтэй: нэр хоосон бол дугаараас үүснэ, нууц үг хоосон бол автоматаар үүсч энд нэг удаа харагдана. Утас баталгаажсан гэж бүртгэгдэх тул SMS код шаардахгүй. Хэрэглэгч нэвтэрсний дараа «Профайл» хэсгээс нууц үгээ сольж болно.",
    userConsent:
      "Хэрэглэгч дүрэм, үйлчилгээний нөхцөл, нууцлалын бодлогыг зөвшөөрсөн.",
    createUser: "Бүртгэл үүсгэх",
    userCreated: (paddle: string) => `Бүртгэл үүслээ — паддл ${paddle}.`,
    passwordAuto: "Хоосон бол автоматаар үүснэ",
    userSearch: "Паддл, нэр эсвэл утасны дугаараар хайх",
    userSearchEmpty: (q: string) => `«${q}» гэсэн хэрэглэгч олдсонгүй.`,
    userCreatedWithPassword: (paddle: string, password: string) =>
      `Бүртгэл үүслээ — паддл ${paddle}. Нууц үг: ${password} — хэрэглэгчид өгнө үү. Энэ нууц үг дахин харагдахгүй.`,
    userPhoneTaken: "Энэ утасны дугаараар бүртгэл аль хэдийн байна.",

    closeWarning:
      "Лот тэр дороо хаагдаж, ялагч нь шууд тодорно: Instant ялагч сонгосон бол тэр, үгүй бол хамгийн сүүлд дарсан хүн. Буцаах боломжгүй.",
    cancelWarning:
      "Лот хүчингүй болж, хэн ч ялахгүй. Энэ лотод зарцуулсан бүх оноо дарсан хүн бүрт буцаагдана. Буцаах боломжгүй.",
    adjustNote:
      "Энэ гүйлгээ хэрэглэгчийн хэтэвчний түүхэнд харагдана. Чимээгүй засвар бол гаднаас нь хулгайгаас ялгагдахгүй.",
  },

  /* ── Алдааны хуудас ──────────────────────────────────────────────────────
   * Серверийн алдааны дэлгэрэнгүйг харуулахгүй — зөвхөн код. Хүн бидэнд
   * хандахад тэр кодоор логоос яг тэр алдааг олно.
   */
  error: {
    eyebrow: "Алдаа",
    title: "Ямар нэг зүйл буруу боллоо",
    body: "Хуудсыг ачаалах үед алдаа гарлаа. Дахин оролдоно уу. Асуудал давтагдвал доорх кодыг бидэнд илгээгээрэй.",
    retry: "Дахин оролдох",
    code: "Алдааны код",
  },

  common: {
    /* Зөвхөн товч дарж шилжих үед харагдана. Танхимд толгой хэсгийн дор лотын
       зураг, цаг, үнэ байдаг тул гар/дэлгэц уншигчаар хаялтын самбар хүртэл
       очих зам урт. */
    skipToContent: "Үндсэн хэсэг рүү очих",
    loading: "Ачаалж байна",
    notFound: "Хуудас олдсонгүй",
    backHome: "Нүүр хуудас",
    point: "оноо",
    min: "мин",
    sec: "сек",
    /* Lowercase, for running into a sentence or an ordinal ("1-р тойрог").
       room.round is the capitalised standalone label. */
    roundWord: "тойрог",
  },
} as const;

/**
 * The shape every locale must fill.
 *
 * Derived from the Mongolian dictionary rather than declared by hand, so it
 * cannot fall behind: adding a key here makes every other locale fail to
 * compile until it has one too. That is the point — a missing translation
 * should be a build error, not a blank space in a bidder's face.
 */
export type Dictionary = typeof t;
