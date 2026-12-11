import { z } from "zod";

export const statuses = [
  "received",
  "interview",
  "next_step",
  "offer",
  "rejected",
  "review",
] as const;
export type Status = (typeof statuses)[number];
export const statusLabels: Record<Status, string> = {
  received: "Received",
  interview: "Interview",
  next_step: "Next step",
  offer: "Offer",
  rejected: "Rejected",
  review: "Needs review",
};

const assessmentStagePattern =
  /(?:initial\s+(?:assessment|evaluation|screening)|final\s+(?:assessment|evaluation|screening)|preliminary\s+(?:assessment|evaluation)|(?:invited|selected|shortlisted|moved)\s+(?:to|for|into)\s+(?:the\s+)?(?:next\s+)?(?:assessment|evaluation|screening|stage)|(?:in|on)\s+(?:the\s+)?(?:initial|final|preliminary)\s+(?:assessment|evaluation|screening)\s+(?:list|stage|pool)|ارزیابی\s+(?:اولیه|نهایی|تخصصی|فنی)|بررسی\s+(?:اولیه|نهایی)|در\s+لیست\s+ارزیابی|(?:به|برای)\s+مرحله\s+(?:ارزیابی|بررسی)|مرحله\s+(?:نهایی|ارزیابی)|erste\s+(?:bewertung|auswahl)|évaluation\s+(?:initiale|finale)|bewertung\s+(?:erste|zweite)\s+phase)/i;
const candidateActionPattern =
  /\b(?:complete|submit|finish|upload|fill(?:\s+out)?|réaliser|compléter|ausfüllen|einreichen|attach(?:ed)?|deadline)\b|تکمیل|ارسال|انجام\s+دهید|پر\s+کنید|مهلت/i;
const interviewSchedulingPattern =
  /\b(?:interview|schedule|calendar|availability|vorstellungsgespräch|entretien|entrevista)\b|مصاحبه|زمان(?:‌|\s)?بندی|تایید.{0,60}مصاحبه|دعوت.{0,40}مصاحبه/i;
const viewedReceiptPattern =
  /(?:(?:application|résumé|resume|cv|profile).{0,100}(?:viewed|seen|opened)|(?:viewed|seen|opened).{0,100}(?:application|résumé|resume|cv|profile)|رزومه.{0,120}(?:مشاهده|دیده)\s*(?:شد|شده|گردید|شده است)?|(?:مشاهده|دیده)\s*(?:شد|شده|گردید).{0,120}رزومه)/i;
const explicitRejectionPattern =
  /(?:\b(?:we|i|the team|our hiring team)\b.{0,180}\b(?:will not be moving forward|won't be moving forward|will not move forward|have decided not to move forward|decided not to move forward|are unable to move forward|cannot move forward|can't move forward|regret to inform|regret to let you know|not selected|not be progressing|will not proceed|declined your application)\b|\b(?:unfortunately|regretfully)\b.{0,180}\b(?:not moving forward|not selected|unable to proceed|will not proceed|declined)\b|\byour application\b.{0,100}\b(?:was rejected|has been rejected|was declined|has been declined)\b|\babsage\b|\b(?:leider|bedauern)\b.{0,160}\b(?:bewerbung|bewerbungsprozess)\b.{0,100}\b(?:nicht|keine)\b.{0,40}\b(?:weiter|berücksichtigen|fortfahren)\b)/i;
const explicitOutcomePattern =
  /\b(?:interview|offer|shortlisted|not selected|rejected|declined|assessment|test|next step|eignungstest|abgelehnt|angebot|vorstellungsgespräch|einladung|zusage|entrevista|entretien)\b|مصاحبه|دعوت|منتخب|انتخاب|پذیرش|قبول|رد|عدم انتخاب|ارزیابی|آزمون|مرحله|استخدام|پیشنهاد شغلی/i;

function passivePipelineUpdate(text: string): boolean {
  const normalized = text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/\s+/g, " ");
  if (!assessmentStagePattern.test(normalized)) return false;
  if (interviewSchedulingPattern.test(normalized)) return false;
  if (candidateActionPattern.test(normalized)) return false;
  return true;
}

export function assessmentStageStatus(text: string, status: Status, manualStatus = false): Status {
  if (manualStatus) return status;
  const normalized = text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک")
    .replace(/\s+/g, " ");
  if (explicitRejectionPattern.test(normalized)) return "rejected";
  if (passivePipelineUpdate(text) && status !== "interview" && status !== "offer") return "received";
  if (!["received", "review"].includes(status)) return status;
  if (
    status === "review" &&
    viewedReceiptPattern.test(normalized) &&
    !explicitOutcomePattern.test(normalized)
  )
    return "received";
  return status;
}

/** Whether a classified reply should trigger a Telegram alert. */
export function telegramNotifyable(status: Status, confidence: number): boolean {
  if (status === "interview" || status === "offer") return true;
  if (status === "review") return confidence >= 0.82;
  return false;
}
export function linkedInApplicationDetails(subject: string) {
  const match = subject.match(/^\s*(?:your\s+)?application\s+to\s+(.+?)\s+at\s+(.+?)\s*$/i);
  if (!match) return null;
  const role = match[1].replace(/\s+[\d.,]+\s*(?:€|eur|£|gbp|\$|usd)(?=\s|$)/gi, "").trim();
  const company = match[2].trim().replace(/[.!?]+$/, "");
  return role && company ? { role: role.slice(0, 200), company: company.slice(0, 160) } : null;
}

function normalizeEmployerText(text: string) {
  return text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[ي]/g, "ی")
    .replace(/[ك]/g, "ک");
}

/** Hiring company and role stated explicitly in Persian subjects or bodies (e.g. شرکت برگزیدگان). */
export function employerMentionFromMail(subject: string, text = ""): {
  company?: string;
  role?: string;
} {
  const source = `${subject}\n${text}`;
  const paired = source.match(/موقعیت\s+(.+?)\s+شرکت\s+([^\s\n،,.!?]{2,80})/);
  if (paired) {
    return {
      role: paired[1].trim().slice(0, 200),
      company: paired[2].trim().slice(0, 160),
    };
  }
  const company = source.match(/شرکت\s+([^\s\n،,.!?]{2,80})/)?.[1];
  return company ? { company: company.trim().slice(0, 160) } : {};
}

export function applyEmployerMentionOverrides(
  subject: string,
  text: string,
  fields: { company: string; role: string },
): { company: string; role: string } {
  const mention = employerMentionFromMail(subject, text);
  if (!mention.company) return fields;
  const blob = normalizeEmployerText(`${subject}\n${text}`);
  const current = fields.company.trim();
  if (
    current &&
    current.toLowerCase() !== "unknown company" &&
    blob.includes(normalizeEmployerText(current))
  ) {
    return fields;
  }
  return {
    company: mention.company,
    role:
      mention.role && fields.role.trim().toLowerCase() === "role not specified"
        ? mention.role
        : fields.role,
  };
}
export const reviewLane: { id: string; label: string; statuses: Status[]; caption: string } = {
  id: "review",
  label: "Needs review",
  statuses: ["review"],
  caption: "A little human judgment",
};
export const receivedLane: { id: string; label: string; statuses: Status[]; caption: string } = {
  id: "received",
  label: "Received",
  statuses: ["received"],
  caption: "Application confirmations and receipt updates",
};
export const lanes: { id: string; label: string; statuses: Status[]; caption: string }[] = [
  {
    id: "progress",
    label: "Moving forward",
    statuses: ["interview", "next_step"],
    caption: "Your next opportunity",
  },
  { id: "offer", label: "Offers", statuses: ["offer"], caption: "Something to celebrate" },
  {
    id: "rejected",
    label: "Rejected",
    statuses: ["rejected"],
    caption: "On to the right fit",
  },
];

export interface Application {
  id: string;
  company: string;
  role: string;
  sender: string;
  senderEmail: string;
  subject: string;
  summary: string;
  excerpt: string;
  status: Status;
  aiStatus: Status;
  confidence: number;
  language: string;
  receivedAt: string;
  isRead?: boolean;
  nextAction: string;
  deadline: string | null;
  starred: boolean;
  archived: boolean;
  trashed?: boolean;
  notes: string;
  manualStatus: boolean;
  connectionId: string;
  provider: string;
  messageUrl: string | null;
  color?: string;
}
export interface MailEvent {
  id: string;
  subject: string;
  summary: string;
  status: Status;
  receivedAt: string;
  excerpt: string;
}
export interface Connection {
  id: string;
  provider: string;
  email: string;
  status: "connected" | "paused" | "error";
  lastSyncAt: string | null;
  processed: number;
  importComplete: boolean;
  error: string | null;
  since?: string;
  createdAt?: string;
  importDays?: number;
  historyDaysCompleted?: number;
  importStartedAt?: string;
  importChecked?: number;
  importMatched?: number;
  syncing?: boolean;
  nextSyncAt?: number;
}
export const applicationPatchSchema = z
  .object({
    status: z.enum(statuses).optional(),
    starred: z.boolean().optional(),
    archived: z.boolean().optional(),
    trashed: z.boolean().optional(),
    isRead: z.boolean().optional(),
    notes: z.string().max(5000).optional(),
    deadline: z.union([z.iso.date(), z.null()]).optional(),
  })
  .strict();
export type ApplicationPatch = z.infer<typeof applicationPatchSchema>;

export const classificationSchema = z
  .object({
    relevant: z.boolean(),
    relevanceConfidence: z.number().min(0).max(1),
    status: z.enum(statuses),
    confidence: z.number().min(0).max(1),
    company: z.string().max(160),
    role: z.string().max(200),
    language: z.string().max(30),
    summary: z.string().max(700),
    nextAction: z.string().max(400),
    deadline: z.string().nullable(),
  })
  .strict();
export type Classification = z.infer<typeof classificationSchema>;
export interface MailInput {
  html?: string | null;
  id: string;
  threadId: string;
  subject: string;
  sender: string;
  senderEmail: string;
  receivedAt: string;
  text: string;
  messageUrl: string | null;
}

export function safeClassification(input: unknown): Classification {
  const result = classificationSchema.parse(input);
  if (result.confidence < 0.82 || result.relevanceConfidence < 0.85) result.status = "review";
  if (result.deadline && !z.iso.date().safeParse(result.deadline).success) result.deadline = null;
  // An uncertain relevance decision must remain visible for review.
  if (!result.relevant && result.relevanceConfidence < 0.85) result.relevant = true;
  return result;
}
export interface Filters {
  search: string;
  status: string;
  language: string;
  sort: string;
  tab: string;
  dateFrom: string;
  dateTo: string;
  connectionId?: string;
}
export function filterApplications(items: Application[], f: Filters) {
  const needle = f.search.trim().normalize("NFKC").toLocaleLowerCase();
  return items
    .filter((a) => {
      if (f.tab === "trash" ? !a.trashed : a.trashed) return false;
      if (f.tab === "archive" ? !a.archived : a.archived) return false;
      if (f.tab === "starred" && !a.starred) return false;
      if (f.tab === "review" && a.status !== "review") return false;
      if (f.tab === "received" && a.status !== "received") return false;
      if (!["all", "review", "trash"].includes(f.tab) && a.status === "review") return false;
      if (f.tab === "rejected" && a.status !== "rejected") return false;
      if (f.tab === "attention" && !["interview", "next_step", "offer"].includes(a.status))
        return false;
      if (f.status !== "all" && a.status !== f.status) return false;
      if (f.language !== "all" && a.language !== f.language) return false;
      if (f.connectionId && f.connectionId !== "all" && a.connectionId !== f.connectionId)
        return false;
      const received = new Date(a.receivedAt);
      const day = `${received.getFullYear()}-${String(received.getMonth() + 1).padStart(2, "0")}-${String(received.getDate()).padStart(2, "0")}`;
      if ((f.dateFrom && day < f.dateFrom) || (f.dateTo && day > f.dateTo)) return false;
      return (
        !needle ||
        [a.company, a.role, a.sender, a.senderEmail, a.subject, a.summary]
          .join(" ")
          .normalize("NFKC")
          .toLocaleLowerCase()
          .includes(needle)
      );
    })
    .sort((a, b) => {
      if (f.sort === "company") return a.company.localeCompare(b.company);
      if (f.sort === "confidence") return a.confidence - b.confidence;
      if (f.sort === "deadline") return (a.deadline || "9999").localeCompare(b.deadline || "9999");
      return f.sort === "oldest"
        ? a.receivedAt.localeCompare(b.receivedAt)
        : b.receivedAt.localeCompare(a.receivedAt);
    });
}
export function csvExport(items: Application[]) {
  const columns: (keyof Application)[] = [
    "company",
    "role",
    "status",
    "sender",
    "senderEmail",
    "receivedAt",
    "language",
    "summary",
    "nextAction",
    "deadline",
    "notes",
  ];
  const cell = (value: unknown) => {
    let s = String(value ?? "");
    // Spreadsheet formula injection protection includes leading whitespace/control characters.
    if (/^[\s\u0000-\u001f]*[=+@-]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return (
    "\uFEFF" +
    [columns, ...items.map((a) => columns.map((c) => a[c]))]
      .map((row) => row.map(cell).join(","))
      .join("\r\n")
  );
}
export function displayDate(date: string) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(
    new Date(date),
  );
}
