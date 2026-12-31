import { randomBytes } from "node:crypto";
import { commissionFor } from "../engines/payroll/commission";
import type { Prisma } from "../generated/prisma/client";
import { addDays, atMinutes, dayOfWeek, dayStart, monthBounds, nairobiDateString, todayString } from "../utils/time";

/**
 * Sample data for the public demo: an invented salon with about two months of history, always dated around today.
 * Ids are fixed, so a visitor who is signed in (or has a full bag) carries on normally after a nightly reset.
 * Phone numbers use the 0700 000 xxx block, and nothing is ever sent to them.
 */
const id = (kind: string, n: number) => `cdemo${kind}${String(n).padStart(5, "0")}`;

export const DEMO_BRANCH_ID = id("branch", 1);
export const DEMO_SALON = "Kanga Lane Studio";
export const DEMO_ACCOUNTS = { OWNER: id("staff", 1), RECEPTIONIST: id("staff", 2), WORKER: id("staff", 3) } as const;

const HISTORY_DAYS = 65; // always covers the whole of last month
const FUTURE_DAYS = 14;
const phone = (n: number) => `+254700000${String(n).padStart(3, "0")}`;
const art = (name: string) => `/demo/${name}.svg`;
const token = () => randomBytes(24).toString("hex");

/** Small seeded generator: the same day always gives the same salon. */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const week = (days: number[], start: string, end: string) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), days.includes(d) ? { start, end } : null]));

const SERVICES = [
  { name: "Classic lash set", category: "Lashes", min: 90, price: 3500, patch: true, wig: false, image: "gallery-lashes", text: "Natural, lightweight lashes for everyday wear." },
  { name: "Volume lash set", category: "Lashes", min: 120, price: 4500, patch: true, wig: false, image: null, text: "Fuller, fluffy lashes with a dramatic finish." },
  { name: "Lash refill (2 to 3 weeks)", category: "Lashes", min: 60, price: 2000, patch: false, wig: false, image: null, text: "Keep your set fresh between full applications." },
  { name: "Knotless braids, medium", category: "Hair & Wigs", min: 240, price: 6500, patch: false, wig: false, image: "gallery-braids", text: "Light, comfortable braids with no tension at the root." },
  { name: "Silk press", category: "Hair & Wigs", min: 90, price: 3000, patch: false, wig: false, image: "gallery-straight", text: "Smooth and bouncy with a heat-protected finish." },
  { name: "Wig install and style", category: "Hair & Wigs", min: 120, price: 5000, sale: 4200, patch: false, wig: true, image: "gallery-bob", text: "Closure or frontal install, cut and styled for you." },
  { name: "Wash, treat and blow-dry", category: "Hair & Wigs", min: 60, price: 1800, patch: false, wig: false, image: "gallery-curls", text: "Deep conditioning treatment and a soft blow-dry." },
  { name: "Cornrows", category: "Hair & Wigs", min: 90, price: 1500, patch: false, wig: false, image: "gallery-cornrows", text: "Neat, long-lasting lines in a style you choose." },
];

// [name, title, works on, start, end, commission, services by index]
const STYLISTS: Array<[string, string, number[], string, string, number, number[]]> = [
  ["Achieng Odera", "Senior braider", [1, 2, 3, 4, 5, 6], "09:00", "18:00", 3500, [3, 7, 6]],
  ["Halima Yusuf", "Lash artist", [1, 2, 3, 4, 5, 6], "09:00", "18:00", 3000, [0, 1, 2]],
  ["Mercy Chebet", "Wig specialist", [2, 3, 4, 5, 6], "10:00", "19:00", 3000, [4, 5, 6]],
];

const CLIENTS = [
  "Wambui Kariuki", "Naliaka Barasa", "Zainab Omar", "Kerubo Nyaboke", "Atieno Ouma", "Muthoni Gitau", "Chelimo Kiptoo", "Mwende Musyoka", "Fatuma Ali", "Nyambura Maina",
  "Akoth Onyango", "Wangari Njoroge", "Jepkosgei Rono", "Moraa Ondieki", "Mumbua Kilonzo", "Amani Baraka", "Nekesa Wafula", "Adhiambo Okello", "Wairimu Ndungu", "Khadija Hassan",
  "Kemunto Mokaya", "Syombua Mutua", "Wanjiku Kimani", "Cherono Langat", "Awino Otieno", "Njeri Mbugua", "Makena Kirimi", "Rehema Juma",
];

const PRODUCTS = [
  { name: "Body wave wig, 18 inch", category: "Wigs", image: "product-wave-wig", cost: 9500, price: 15500, was: 18000, qty: 6, featured: true, text: "Soft body wave with a natural hairline. Can be coloured and heat styled." },
  { name: "Blunt bob wig, 12 inch", category: "Wigs", image: "product-bob-wig", cost: 5200, price: 8900, qty: 9, featured: true, text: "A sharp, glueless bob that is ready to wear in minutes." },
  { name: "Curly headband wig", category: "Wigs", image: "product-curly-wig", cost: 3800, price: 6500, qty: 2, featured: true, text: "Slip it on and go. No glue and no lace." },
  { name: "Copper straight wig, 22 inch", category: "Wigs", image: "product-copper-wig", cost: 11000, price: 19500, qty: 0, featured: false, text: "Long, straight and warm copper from root to tip." },
  { name: "Nourishing hair oil, 100 ml", category: "Hair care", image: "product-oil", cost: 350, price: 850, qty: 34, featured: true, text: "A light oil blend for the scalp and ends." },
  { name: "Wig care shampoo, 250 ml", category: "Hair care", image: "product-shampoo", cost: 420, price: 950, was: 1200, qty: 21, featured: false, text: "Gentle wash that keeps wigs and extensions soft." },
  { name: "Detangling brush", category: "Tools", image: "product-brush", cost: 250, price: 650, qty: 4, featured: false, text: "Flexible bristles that are kind to curls and wigs." },
  { name: "Satin bonnet", category: "Tools", image: "product-bonnet", cost: 180, price: 500, qty: 40, featured: false, text: "Protects your style overnight. One size." },
];

const REVIEWS: Array<[number, string]> = [
  [5, "Booked at night from my phone and the slot was confirmed straight away. My braids are so neat."],
  [5, "Halima is gentle and quick. My lashes lasted almost four weeks."],
  [5, "They started on time, which never happens anywhere else. I will be back."],
  [4, "Lovely silk press and friendly team. Parking was a little tight."],
  [5, "My wig looks completely natural. Mercy took her time with the cut."],
  [5, "I moved my appointment from the link in the message without calling anyone."],
  [4, "Great service. The place was busy but they kept me updated."],
  [5, "Cornrows were not too tight and still look fresh after two weeks."],
  [3, "Good work, but I waited fifteen minutes for my stylist."],
  [5, "Clean, calm and professional from start to finish."],
];

export async function seedDemo(tx: Prisma.TransactionClient, now = new Date()) {
  const today = todayString(now);
  const rnd = random(Number(today.replaceAll("-", "")));
  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)]!;
  const ago = (days: number, hour = 12) => new Date(Math.min(atMinutes(addDays(today, -days), hour * 60).getTime(), now.getTime() - 60_000));
  const branchId = DEMO_BRANCH_ID;

  await tx.branch.create({
    data: {
      id: branchId, name: DEMO_SALON, slug: "kanga-lane", phone: "0700 000 000", address: "Kanga Lane, Nairobi (sample address)",
      tagline: "Braids, wigs and lashes, booked in a minute",
      about: "Kanga Lane Studio is an invented salon. It shows how your own services, photos, prices and team would look on your website.",
      announcement: "This month: KES 800 off every wig install",
      createdAt: ago(200),
      settings: {
        create: {
          minNoticeHours: 2, maxAheadDays: 45, bufferMinutes: 15, cancelWindowHours: 24, depositRequired: true, depositAmount: 500, maxBookingsPerDay: 5, showStylists: true,
          shopDeliveryFee: 300, shopFreeOver: 10_000, openingHours: week([1, 2, 3, 4, 5, 6], "09:00", "19:00"),
        },
      },
    },
  });

  // No passwords: these accounts can only be opened with the demo's one-click sign-in.
  const stylists = STYLISTS.map(([name, title, days, start, end, pct, services], i) => ({ id: id("staff", i + 3), name, title, days, start, end, pct, services }));
  await tx.staff.createMany({
    data: [
      { id: DEMO_ACCOUNTS.OWNER, branchId, name: "Wanjiru Kamau", email: "owner@demo.example", phone: phone(1), role: "OWNER" as const, canSwitchBranches: true, isBookable: false, title: "Owner", createdAt: ago(200) },
      { id: DEMO_ACCOUNTS.RECEPTIONIST, branchId, name: "Grace Akinyi", email: "reception@demo.example", phone: phone(2), role: "RECEPTIONIST" as const, isBookable: false, title: "Front desk", payType: "SALARY_ONLY" as const, monthlySalary: 28_000, createdAt: ago(190) },
      ...stylists.map((s, i) => ({
        id: s.id, branchId, name: s.name, email: `stylist${i + 1}@demo.example`, phone: phone(3 + i), role: "WORKER" as const, title: s.title,
        weeklyHours: week(s.days, s.start, s.end), payType: "COMMISSION_ONLY" as const, commissionPct: s.pct, createdAt: ago(180 - i),
      })),
    ],
  });

  const services = SERVICES.map((s, i) => ({ ...s, id: id("service", i + 1), today: s.sale ?? s.price }));
  await tx.service.createMany({
    data: services.map((s) => ({
      id: s.id, branchId, name: s.name, category: s.category, durationMin: s.min, price: s.price, salePrice: s.sale ?? null, requiresPatchTest: s.patch, isWigService: s.wig,
      description: s.text, imageUrl: s.image ? art(s.image) : null, createdAt: ago(180),
    })),
  });
  await tx.staffService.createMany({ data: stylists.flatMap((s) => s.services.map((i) => ({ staffId: s.id, serviceId: services[i]!.id }))) });

  const clients = CLIENTS.map((name, i) => ({ id: id("client", i + 1), branchId, name, phone: phone(100 + i), isFirstLash: i % 4 === 0, allergies: i === 3 ? "Sensitive to latex glue" : i === 11 ? "Allergic to nickel" : null, createdAt: ago(HISTORY_DAYS + 20 - i) }));
  await tx.client.createMany({ data: clients });

  /* ─── Bookings and what was paid for them ─── */
  const bookings: Array<Prisma.BookingCreateManyInput & { id: string; startAt: Date; endAt: Date; price: number }> = [];
  const payments: Array<Prisma.PaymentCreateManyInput & { createdAt: Date }> = [];
  let receipts = 0;
  const pay = (p: Omit<Prisma.PaymentCreateManyInput, "branchId" | "mpesaReceipt" | "paidAt" | "createdAt">, at: Date) =>
    payments.push({ ...p, branchId, createdAt: at, paidAt: at, mpesaReceipt: p.method === "MPESA" ? `DEMO${String(++receipts).padStart(6, "0")}` : null });

  for (let offset = -HISTORY_DAYS; offset <= FUTURE_DAYS; offset++) {
    const date = addDays(today, offset);
    for (const s of stylists) {
      if (!s.days.includes(dayOfWeek(date))) continue;
      const [open, close] = [Number(s.start.slice(0, 2)) * 60, Number(s.end.slice(0, 2)) * 60];
      // Busy up to today, then thinning out, so there is always a free slot to book.
      const busy = offset < 0 ? 0.72 : offset <= 1 ? 0.6 : Math.max(0.12, 0.5 - offset * 0.035);
      let at = open + pick([0, 0, 30]);
      while (at < close) {
        const service = services[pick(s.services)]!;
        if (at + service.min > close) break;
        if (rnd() > busy) { at += 60; continue; }
        const startAt = atMinutes(date, at);
        const endAt = new Date(startAt.getTime() + service.min * 60_000);
        at += Math.ceil((service.min + 15) / 30) * 30;

        const past = endAt < now;
        const fate = rnd();
        const status = !past ? "CONFIRMED" : offset < 0 && fate > 0.96 ? "CANCELLED" : offset < 0 && fate > 0.91 ? "NO_SHOW" : "COMPLETED";
        const online = rnd() < 0.62;
        let bookedAt = new Date(startAt.getTime() - (1 + Math.floor(rnd() * 5)) * 86_400_000);
        const latest = now.getTime() - 3_600_000;
        if (bookedAt.getTime() > latest) {
          // An appointment further ahead was booked some time in the last week, at a normal waking hour.
          const back = Math.floor(rnd() * 7);
          const minute = 480 + Math.floor(rnd() * 720);
          bookedAt = atMinutes(addDays(today, -back), minute);
          if (bookedAt.getTime() > latest) bookedAt = atMinutes(addDays(today, -back - 1), minute);
        }
        const discount = status === "COMPLETED" && rnd() < 0.05 ? 200 : 0;
        // A few recent clients still owe something, to try "Request payment" on.
        const owes = status === "COMPLETED" && offset < 0 && offset >= -6 && rnd() < 0.12;
        const bookingId = id("booking", bookings.length + 1);
        bookings.push({
          id: bookingId, branchId, clientId: pick(clients).id, staffId: s.id, serviceId: service.id, startAt, endAt, status, source: online ? "ONLINE" : pick(["WALKIN", "PHONE"] as const),
          price: service.today, discount, depositPaid: online ? 500 : 0, paid: status === "COMPLETED" && !owes, manageToken: token(), createdAt: bookedAt,
          cancelledAt: status === "CANCELLED" ? bookedAt : null, reminderSentAt: past ? bookedAt : null, reviewRequestedAt: past ? endAt : null,
        });
        if (online) pay({ bookingId, amount: 500, method: "MPESA", kind: "DEPOSIT" }, bookedAt);
        if (status === "COMPLETED" && !owes) {
          const how = rnd();
          pay({ bookingId, amount: service.today - discount - (online ? 500 : 0), method: how < 0.6 ? "MPESA" : how < 0.93 ? "CASH" : "CARD", kind: "BALANCE" }, endAt);
        }
      }
    }
  }
  await tx.booking.createMany({ data: bookings });

  const done = bookings.filter((b) => b.status === "COMPLETED");
  // Leave the latest visits without a review, so there is one to write.
  const reviewed = done.filter((b) => b.startAt < ago(3)).slice(-REVIEWS.length * 3).filter((_, i) => i % 3 === 0);
  await tx.feedback.createMany({
    data: reviewed.map((b, i) => {
      const [rating, comment] = REVIEWS[i]!;
      return { clientId: b.clientId, bookingId: b.id, rating, comment, isPublished: rating >= 4 && i !== 9, verifiedAt: b.endAt, createdAt: new Date(b.endAt.getTime() + 5 * 3_600_000) };
    }),
  });
  await tx.complaint.createMany({
    data: [
      { branchId, name: CLIENTS[4]!, phone: phone(104), clientId: clients[4]!.id, category: "BOOKING", message: "I came at 10 am but my appointment was listed for 11 am. Please check the reminder time.", createdAt: ago(1, 10) },
      { branchId, name: CLIENTS[9]!, phone: phone(109), clientId: clients[9]!.id, category: "SERVICE", message: "Two of my braids came loose after a few days. Can I have them redone?", status: "RESOLVED", resolutionNote: "Fixed free of charge.", resolvedBy: DEMO_ACCOUNTS.OWNER, resolvedAt: ago(8), createdAt: ago(10) },
    ],
  });

  /* ─── Shop ─── */
  const products = PRODUCTS.map((p, i) => ({ ...p, id: id("product", i + 1) }));
  await tx.stockItem.createMany({
    data: products.map((p, i) => ({
      id: p.id, branchId, name: p.name, sku: `KL-${101 + i}`, category: p.category, description: p.text, images: [art(p.image)], costPrice: p.cost, salePrice: p.price, compareAtPrice: p.was ?? null,
      quantity: p.qty, reorderAt: 5, isPublished: true, isFeatured: p.featured, createdAt: ago(i < 2 ? 6 - i : 60 - i),
    })),
  });
  // [days ago, client, [product, quantity][], delivery, M-Pesa, status]
  const orders: Array<[number, number, Array<[number, number]>, boolean, boolean, "CONFIRMED" | "READY" | "COMPLETED" | "CANCELLED"]> = [
    [24, 2, [[1, 1]], true, true, "COMPLETED"], [17, 7, [[4, 2], [7, 1]], false, true, "COMPLETED"], [12, 13, [[0, 1]], true, true, "COMPLETED"], [9, 18, [[6, 1]], false, false, "CANCELLED"],
    [5, 21, [[2, 1], [5, 1]], true, true, "COMPLETED"], [2, 5, [[1, 1], [4, 1]], false, true, "READY"], [1, 16, [[0, 1]], true, true, "CONFIRMED"], [0, 24, [[5, 1], [7, 2]], true, false, "CONFIRMED"],
  ];
  for (const [i, [days, who, lines, delivery, mpesa, status]] of orders.entries()) {
    const at = ago(days, 11);
    const subtotal = lines.reduce((sum, [p, qty]) => sum + products[p]!.price * qty, 0);
    const deliveryFee = delivery && subtotal < 10_000 ? 300 : 0;
    const paid = status !== "CANCELLED" && (mpesa || status === "COMPLETED");
    const orderId = id("order", i + 1);
    await tx.shopOrder.create({
      data: {
        id: orderId, branchId, clientId: clients[who]!.id, token: token(), name: clients[who]!.name, phone: clients[who]!.phone, fulfilment: delivery ? "DELIVERY" : "PICKUP",
        address: delivery ? "Sample Apartments, House 12" : null, area: delivery ? "Kilimani" : null, subtotal, deliveryFee, total: subtotal + deliveryFee, status, payMethod: mpesa ? "MPESA" : "ON_DELIVERY",
        paymentStatus: paid ? "PAID" : "UNPAID", paidAt: paid ? at : null, cancelReason: status === "CANCELLED" ? "Customer changed their mind" : null, createdAt: at,
        items: { create: lines.map(([p, quantity]) => ({ stockItemId: products[p]!.id, name: products[p]!.name, unitPrice: products[p]!.price, quantity, image: art(products[p]!.image) })) },
      },
    });
    if (paid) pay({ shopOrderId: orderId, amount: subtotal + deliveryFee, method: mpesa ? "MPESA" : "CASH", kind: "BALANCE", notes: `Shop order WO-${1001 + i}` }, at);
  }
  await tx.payment.createMany({ data: payments });
  await tx.pendingPayment.create({ data: { branchId, amount: 1500, mpesaReceipt: "DEMOUNKNWN", phone: phone(107), accountRef: "Walk-in", createdAt: ago(1, 16) } });

  /* ─── Money: expenses, cash-ups and last month's payroll ─── */
  const thisMonth = monthBounds(today).first;
  const lastMonth = monthBounds(addDays(thisMonth, -1)).first;
  const costs: Array<[string, number, string, number]> = [["Rent", 45_000, "Monthly rent", 0], ["Supplies", 12_400, "Braiding hair and lash trays", 3], ["Utilities", 6_200, "Power and water", 6], ["Supplies", 7_800, "Shampoo, oils and towels", 15], ["Marketing", 5_000, "Social media adverts", 18]];
  await tx.expense.createMany({
    data: [lastMonth, thisMonth].flatMap((m) =>
      costs.filter(([, , , d]) => addDays(m, d) <= today).map(([category, amount, note, d]) => ({ branchId, category, amount, note, recordedBy: DEMO_ACCOUNTS.OWNER, spentAt: new Date(Math.min(atMinutes(addDays(m, d), 600).getTime(), now.getTime())) })),
    ),
  });

  const cashOn = (date: string) => payments.filter((p) => p.method === "CASH" && nairobiDateString(p.createdAt) === date).reduce((sum, p) => sum + p.amount, 0);
  const openDays = Array.from({ length: 9 }, (_, i) => addDays(today, -1 - i)).filter((d) => dayOfWeek(d) !== 0);
  await tx.cashUp.createMany({
    data: openDays.map((date, i) => {
      const expectedCash = cashOn(date);
      const difference = i === 3 && expectedCash > 100 ? -100 : 0;
      const approved = i > 0; // yesterday's is waiting for the owner
      return { branchId, businessDate: dayStart(date), expectedCash, countedCash: expectedCash + difference, difference, notes: difference ? "KES 100 short, gave wrong change" : null, locked: approved, approvedBy: approved ? DEMO_ACCOUNTS.OWNER : null, approvedAt: approved ? atMinutes(date, 1170) : null, createdAt: atMinutes(date, 1155) };
    }),
  });

  const earned = (staffId: string, pct: number) =>
    done.filter((b) => b.staffId === staffId && b.paid && nairobiDateString(b.startAt).startsWith(lastMonth.slice(0, 7))).reduce((sum, b) => sum + commissionFor(b.price, b.discount ?? 0, pct), 0);
  await tx.payrollRun.create({
    data: {
      branchId, month: new Date(`${lastMonth}T12:00:00Z`), status: "APPROVED", locked: true, approvedBy: DEMO_ACCOUNTS.OWNER, approvedAt: atMinutes(thisMonth, 0), createdAt: atMinutes(thisMonth, 0),
      lines: {
        create: [
          { staffId: DEMO_ACCOUNTS.RECEPTIONIST, salary: 28_000, commission: 0, finalAmount: 28_000 },
          ...stylists.map((s) => { const commission = earned(s.id, s.pct); return { staffId: s.id, salary: 0, commission, finalAmount: commission }; }),
        ],
      },
    },
  });
  const leave = addDays(today, 8);
  await tx.timeOff.create({ data: { branchId, staffId: null, startAt: atMinutes(addDays(today, FUTURE_DAYS + 5), 0), endAt: atMinutes(addDays(today, FUTURE_DAYS + 6), 0), kind: "HOLIDAY", reason: "Team training day" } });
  if (!bookings.some((b) => b.staffId === stylists[1]!.id && nairobiDateString(b.startAt) === leave)) {
    await tx.timeOff.create({ data: { branchId, staffId: stylists[1]!.id, startAt: atMinutes(leave, 0), endAt: atMinutes(addDays(leave, 1), 0), kind: "LEAVE", reason: "Annual leave" } });
  }

  /* ─── Website: banners, photos and visitor numbers ─── */
  await tx.heroSlide.createMany({
    data: [
      { branchId, imageUrl: art("hero-braids"), eyebrow: "Now booking", headline: "Your next style, booked in a minute", subtext: "Pick a service, choose a time that suits you and get an instant confirmation.", buttonLabel: "Book now", linkTo: "/book", overlay: 25, sortOrder: 0 },
      { branchId, imageUrl: art("hero-wigs"), eyebrow: "Online shop", headline: "Wigs that are ready to wear", subtext: "Order online for delivery, or collect from the salon.", buttonLabel: "Shop wigs", linkTo: "/shop", overlay: 25, sortOrder: 1 },
    ],
  });
  const gallery = [["gallery-braids", "Medium knotless braids"], ["gallery-bob", "Blunt bob install"], ["gallery-curls", "Wash and define"], ["gallery-lashes", "Classic lash set"], ["gallery-cornrows", "Straight-back cornrows"], ["gallery-straight", "Silk press"]] as const;
  await tx.galleryImage.createMany({ data: gallery.map(([name, caption], i) => ({ id: id("photo", i + 1), branchId, url: art(name), publicId: `demo/${name}`, caption, sortOrder: i, likeCount: 48 - i * 6, createdAt: ago(20 - i) })) });

  const steps = ["page_view", "service_selected", "slot_selected", "details_view", "booking_submitted", "booking_confirmed"];
  const reach = [1, 0.46, 0.33, 0.26, 0.2, 0.18]; // share of visitors who get this far
  const events: Prisma.AnalyticsEventCreateManyInput[] = [];
  for (let d = 0; d < 30; d++) {
    for (let v = 0; v < 12 + Math.floor(rnd() * 14); v++) {
      const at = ago(d, 8 + rnd() * 12);
      const far = rnd();
      const source = rnd();
      const visit = { sessionId: `demo-${d}-${v}-visit`, referrer: source < 0.4 ? "instagram.com" : source < 0.6 ? "google.com" : source < 0.7 ? "facebook.com" : null, device: rnd() < 0.82 ? "mobile" : "desktop" };
      steps.forEach((type, i) => { if (far < reach[i]!) events.push({ ...visit, type, path: i === 0 ? "/" : "/book", createdAt: at }); });
    }
  }
  await tx.analyticsEvent.createMany({ data: events });
}
