import type { AiAdminSettings, AiMember } from "@/lib/churroaiShared";
import type { Course, CurriculumModule } from "@/types/course";

/** The numbers Admin → Churro AI leads with. */
/** Admin → Churro AI's headline numbers and lists. */
export interface AiOverview {
  calculatorEnabled: boolean;
  members: number;
  newThisWeek: number;
  /** Members who have paid for a pass at least once. */
  buyers: number;
  activePasses: number;
  /** Members whose pass will be charged again automatically. */
  autoRenewing: number;
  passesSold: number;
  /** In rupees, foreign-currency sales converted at the day's rate. */
  revenue: number;
  revenueThisMonth: number;
  /** `amount` is in `currency`, as the buyer paid. */
  recentSales: {
    id: string;
    name: string;
    email: string;
    amount: number;
    currency: string;
    paidAt?: string;
    invoiceNumber: string;
  }[];
  /** Passes running out in the next 14 days, soonest first. */
  expiring: AiMember[];
  providers: { email: "dummy" | "brevo"; payments: "dummy" | "razorpay" };
}

export interface AiAdminSummary {
  members: number;
  activePasses: number;
  /** Paid pass sales, whole rupees. */
  revenue: number;
}

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  token?: string;
  /** Seconds to cache. Omit for always-fresh (per-user data). */
  revalidate?: number;
  /** Cache tags, so admin saves can expire exactly this data via updateTag. */
  tags?: string[];
}

/**
 * Thin wrapper over the Express API. Everything the site renders comes through
 * here, so the frontend holds no database credentials.
 */
export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, token, revalidate, tags, headers, ...rest } = options;

  const response = await fetch(`${API_URL}/api${path}`, {
    ...rest,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    // Per-user reads must never be cached across requests.
    cache: revalidate === undefined ? "no-store" : undefined,
    next: revalidate === undefined ? undefined : { revalidate, tags },
  });

  const text = await response.text();
  const data = text ? JSON.parse(text) : {};

  if (!response.ok) {
    throw new ApiError(response.status, data.error ?? "Request failed.");
  }
  return data as T;
}

/** Every admin-editable dataset gets one tag; saving expires it site-wide. */
export const CACHE_TAGS = {
  courses: "courses",
  testimonials: "testimonials",
  posts: "posts",
  chef: "chef",
  billing: "billing",
  site: "site",
} as const;

/* ------------------------------------------------------------ catalogue -- */

export async function fetchCourses(): Promise<Course[]> {
  const { courses } = await api<{ courses: Course[] }>("/courses", {
    revalidate: 300,
    tags: [CACHE_TAGS.courses],
  });
  return courses;
}

export async function fetchFeaturedCourses(): Promise<Course[]> {
  const { courses } = await api<{ courses: Course[] }>("/courses?featured=true", {
    revalidate: 300,
    tags: [CACHE_TAGS.courses],
  });
  return courses;
}

export async function fetchCourse(slug: string): Promise<Course | null> {
  try {
    const { course } = await api<{ course: Course }>(`/courses/${slug}`, {
      revalidate: 300,
      tags: [CACHE_TAGS.courses],
    });
    return course;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/* ---------------------------------------------------------------- admin -- */

export interface AdminStats {
  courses: number;
  paidOrders: number;
  customers: number;
  revenue: number;
}

export interface AdminCourse extends Course {
  published: boolean;
  enrollmentCount: number;
}

export interface GstBreakdown {
  totalAmount: number;
  gstRate: number;
  taxableValue: number;
  gstAmount: number;
  cgstAmount: number;
  sgstAmount: number;
}

export type OrderStatus = "created" | "paid" | "failed" | "expired";

/** One row in the billing/audit screen. */
export interface AdminOrder {
  id: string;
  invoiceNumber: string;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  courseTitle: string;
  /** In `currency`, as the buyer paid; `amountInr` is the same in rupees. */
  amount: number;
  currency: string;
  amountInr: number;
  listPrice: number;
  status: OrderStatus;
  provider: "dummy" | "razorpay";
  gst: GstBreakdown;
  createdAt?: string;
  paidAt?: string;
  emailSentAt?: string;
  emailError: string;
}

/** One row in the customers screen — a paying student, rolled up across all their orders. */
export interface AdminCustomer {
  email: string;
  name: string;
  phone: string;
  totalSpent: number;
  orderCount: number;
  firstPurchaseAt?: string;
  lastPurchaseAt?: string;
}

/** One customer's full purchase history. */
export interface AdminCustomerDetail extends AdminCustomer {
  orders: {
    id: string;
    courseTitle: string;
    amount: number;
    currency: string;
    invoiceNumber: string;
    paidAt?: string;
    emailSentAt?: string;
  }[];
}

/** Everything the printable invoice needs, for one order. */
export interface AdminOrderDetail {
  id: string;
  /** A course purchase, or a Churro AI pass. */
  kind: "course" | "ai_pass";
  /** Pass orders: the access it granted runs until here. */
  passUntil?: string;
  invoiceNumber: string;
  status: OrderStatus;
  provider: "dummy" | "razorpay";
  providerPaymentId: string;
  amount: number;
  listPrice: number;
  currency: string;
  gst: GstBreakdown;
  createdAt?: string;
  paidAt?: string;
  buyer: { name: string; email: string; phone: string };
  course: { title: string; slug: string };
  seller: { companyName: string; gstin: string; address: string; email: string; phone: string };
  emailSentAt?: string;
  emailError: string;
  /** What a resend would actually go out with. */
  courseDelivery: { driveLink: string; hasPassword: boolean };
}

export const adminApi = {
  stats: (token: string) =>
    api<{ stats: AdminStats }>("/admin/stats", { token }).then((r) => r.stats),
  courses: (token: string) =>
    api<{ courses: AdminCourse[] }>("/admin/courses", { token }).then((r) => r.courses),
  /** The billing/audit screen. `status`/`q` narrow it; omit for everything. */
  orders: (token: string, params?: { status?: OrderStatus; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs}` : "";
    return api<{ orders: AdminOrder[] }>(`/admin/orders${suffix}`, { token }).then((r) => r.orders);
  },
  order: (token: string, id: string) =>
    api<{ order: AdminOrderDetail }>(`/admin/orders/${id}`, { token }).then((r) => r.order),
  resendOrderEmail: (token: string, id: string) =>
    api<{ ok: boolean }>(`/admin/orders/${id}/resend-email`, { method: "POST", token }),
  createCourse: (token: string, data: CourseInput) =>
    api<{ course: AdminCourse }>("/courses", { method: "POST", token, body: data }).then(
      (r) => r.course,
    ),
  updateCourse: (token: string, id: string, data: Partial<CourseInput>) =>
    api<{ course: AdminCourse }>(`/courses/${id}`, { method: "PATCH", token, body: data }).then(
      (r) => r.course,
    ),
  /** Includes unpublished drafts, unlike the public content fetchers. */
  testimonials: (token: string) =>
    api<{ testimonials: Testimonial[] }>("/admin/content/testimonials", { token }).then(
      (r) => r.testimonials,
    ),
  posts: (token: string) =>
    api<{ posts: Post[] }>("/admin/content/posts", { token }).then((r) => r.posts),
  deleteCourse: (token: string, id: string) =>
    api<{ ok: boolean }>(`/courses/${id}`, { method: "DELETE", token }),
  updateBilling: (token: string, data: BillingInfo) =>
    api<{ billing: BillingInfo }>("/admin/content/billing", { method: "PUT", token, body: data }).then(
      (r) => r.billing,
    ),
  aiSettings: (token: string) =>
    api<{ settings: AiAdminSettings }>("/admin/ai/settings", { token }).then((r) => r.settings),
  aiMembers: (token: string, params?: { q?: string; status?: string }) => {
    const search = new URLSearchParams();
    if (params?.q) search.set("q", params.q);
    if (params?.status) search.set("status", params.status);
    const qs = search.size ? `?${search}` : "";
    return api<{ summary: AiAdminSummary; members: AiMember[] }>(`/admin/ai/members${qs}`, { token });
  },
  aiOverview: (token: string) =>
    api<{ overview: AiOverview }>("/admin/ai/overview", { token }).then((r) => r.overview),
  updateSiteSettings: (token: string, data: SiteSettings) =>
    api<{ site: SiteSettings }>("/admin/content/site", { method: "PUT", token, body: data }).then((r) => r.site),
  customers: (token: string, params?: { q?: string }) => {
    const qs = params?.q ? `?q=${encodeURIComponent(params.q)}` : "";
    return api<{ customers: AdminCustomer[] }>(`/admin/customers${qs}`, { token }).then((r) => r.customers);
  },
  customer: (token: string, email: string) =>
    api<{ customer: AdminCustomerDetail }>(`/admin/customers/${encodeURIComponent(email)}`, { token }).then(
      (r) => r.customer,
    ),
  liveSessions: (token: string) =>
    api<{ sessions: LiveSession[] }>("/admin/live-sessions", { token }).then((r) => r.sessions),
  createLiveSession: (token: string, data: LiveSessionInput) =>
    api<{ session: LiveSession }>("/admin/live-sessions", { method: "POST", token, body: data }).then(
      (r) => r.session,
    ),
};

/** Fields the admin course form edits. */
export interface CourseInput {
  title: string;
  slug: string;
  shortDescription: string;
  description: string;
  thumbnail: string;
  heroImage: string;
  price: number;
  /** `null` clears an existing sale. */
  discountPrice: number | null;
  level: "Beginner" | "Intermediate" | "Advanced";
  duration: string;
  category: string;
  featured: boolean;
  published: boolean;
  badge?: string;
  curriculum?: CurriculumModule[];
  whatYouWillLearn: string[];
  includedItems: string[];
  requirements?: string[];
  faqs: { question: string; answer: string }[];
  /** Where the recordings live — one Drive link/password per course, emailed to a buyer once paid. */
  driveLink: string;
  drivePassword: string;
}

/* ---------------------------------------------------------- site content -- */

export interface Testimonial {
  id: string;
  name: string;
  quote: string;
  story: string;
  avatar: string;
  rating: number;
  course: string;
  location: string;
  featured: boolean;
  published: boolean;
  order: number;
}

export interface Post {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  body: string;
  cover: string;
  category: string;
  author: string;
  publishedAt: string;
  readingMinutes: number;
  featured: boolean;
  published: boolean;
}

export type ChefStatIcon = "experience" | "recipes" | "students" | "passion";
export type ChefSocialIcon = "instagram" | "youtube" | "pinterest";

export interface Chef {
  id: string;
  name: string;
  title: string;
  tagline: string;
  bio: string;
  longBio: string[];
  avatar: string;
  portrait: string;
  specialities: string[];
  stats: { value: string; label: string; icon: ChefStatIcon }[];
  socials: { label: string; href: string; icon: ChefSocialIcon }[];
}

export async function fetchTestimonials(): Promise<Testimonial[]> {
  const { testimonials } = await api<{ testimonials: Testimonial[] }>("/content/testimonials", {
    revalidate: 300,
    tags: [CACHE_TAGS.testimonials],
  });
  return testimonials;
}

export async function fetchFeaturedTestimonials(): Promise<Testimonial[]> {
  const { testimonials } = await api<{ testimonials: Testimonial[] }>(
    "/content/testimonials?featured=true",
    { revalidate: 300, tags: [CACHE_TAGS.testimonials] },
  );
  return testimonials;
}

export async function fetchTestimonialsForCourse(courseTitle: string): Promise<Testimonial[]> {
  const all = await fetchTestimonials();
  return all.filter((t) => t.course === courseTitle);
}

export async function fetchPosts(): Promise<Post[]> {
  const { posts } = await api<{ posts: Post[] }>("/content/posts", {
    revalidate: 300,
    tags: [CACHE_TAGS.posts],
  });
  return posts;
}

export async function fetchPost(slug: string): Promise<Post | null> {
  try {
    const { post } = await api<{ post: Post }>(`/content/posts/${slug}`, {
      revalidate: 300,
      tags: [CACHE_TAGS.posts],
    });
    return post;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function fetchChef(): Promise<Chef> {
  const { chef } = await api<{ chef: Chef }>("/content/chef", {
    revalidate: 300,
    tags: [CACHE_TAGS.chef],
  });
  return chef;
}

/** The seller's own details, for the invoice and (lightly) the footer. Not secret. */
export interface BillingInfo {
  companyName: string;
  gstin: string;
  address: string;
  email: string;
  phone: string;
  gstRate: number;
}

export async function fetchBilling(): Promise<BillingInfo> {
  const { billing } = await api<{ billing: BillingInfo }>("/content/billing", {
    revalidate: 300,
    tags: [CACHE_TAGS.billing],
  });
  return billing;
}

/** Site-wide switches. Churro AI's own settings live in Admin → Churro AI. */
export interface SiteSettings {
  maintenanceEnabled: boolean;
  maintenanceMessage: string;
  /** No new course purchases; course pages show salesPausedMessage instead of "Enroll Now". */
  salesPaused: boolean;
  salesPausedMessage: string;
}

export const SALES_PAUSED_DEFAULT_MESSAGE =
  "Enrolments are paused right now. Please contact us or try again later.";

export async function fetchSiteSettings(): Promise<SiteSettings> {
  const { site } = await api<{ site: Partial<SiteSettings> }>("/content/site", {
    revalidate: 300,
    tags: [CACHE_TAGS.site],
  });
  // Fill every field: a response cached before a field existed (or an older backend) must not leave one undefined.
  return {
    maintenanceEnabled: site.maintenanceEnabled ?? false,
    maintenanceMessage: site.maintenanceMessage ?? "",
    salesPaused: site.salesPaused ?? false,
    salesPausedMessage: site.salesPausedMessage ?? "",
  };
}

export function formatPostDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/* ---------------------------------------------------------- live sessions -- */

/** A live-class announcement, broadcast by email to every paid student when created. */
export interface LiveSession {
  id: string;
  title: string;
  description: string;
  link: string;
  scheduledAt: string;
  sentAt?: string;
  recipientCount: number;
  failedCount: number;
  createdAt?: string;
}

export interface LiveSessionInput {
  title: string;
  description: string;
  link: string;
  /** ISO datetime string. */
  scheduledAt: string;
}

/* ---------------------------------------------------------------- checkout -- */

/**
 * A checkout order, seen by the guest who created it — there's no account,
 * so the order id itself is what lets the browser come back to this one
 * order for its status or its invoice.
 */
export interface CheckoutOrder {
  id: string;
  status: OrderStatus;
  provider: "dummy" | "razorpay";
  testMode: boolean;
  amount: number;
  listPrice: number;
  discount: number;
  currency: string;
  expiresAt?: string;
  paidAt?: string;
  invoiceNumber: string;
  gst: GstBreakdown;
  /** Razorpay's own order id — needed to open its checkout widget. Empty in test mode. */
  providerOrderId: string;
  /** Razorpay's publishable key_id — safe client-side. Empty in test mode. */
  razorpayKeyId: string;
  course: {
    id: string;
    slug: string;
    title: string;
    thumbnail: string;
    level: string;
    duration: string;
    lessons: number;
    includedItems: string[];
  };
  buyer: { name: string; email: string; phone: string };
  seller: BillingInfo;
}

export async function fetchOrder(id: string): Promise<CheckoutOrder | null> {
  try {
    const { order } = await api<{ order: CheckoutOrder }>(`/orders/${id}`);
    return order;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
