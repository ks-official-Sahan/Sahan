import { parseTrainingFilter, type TrainingFilter } from "@/lib/chatbot/knowledge/tags";
import { FEEDBACK_SORTS, type FeedbackSort, type FeedbackStatus } from "@/lib/data/feedback";

// Shared by the server page (parses the URL) and the client list (builds it).
export const FEEDBACK_PAGE_SIZE = 25;
export const FEEDBACK_TABS = ["PENDING", "APPROVED", "REJECTED", "all"] as const;
export type FeedbackTab = (typeof FEEDBACK_TABS)[number];
export const FEEDBACK_SORT_LABEL: Record<FeedbackSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  "rating-desc": "Highest rating",
  "rating-asc": "Lowest rating",
};
export const FEEDBACK_TAB_LABEL: Record<FeedbackTab, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected", all: "All" };

export interface FeedbackListParams {
  tab: FeedbackTab;
  q: string;
  sort: FeedbackSort;
  service: string;
  featured: boolean;
  training: TrainingFilter | undefined;
  page: number;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Whitelists every URL value so a crafted query never reaches the repo as anything else. */
export function parseFeedbackListParams(raw: Raw): FeedbackListParams {
  const tab = FEEDBACK_TABS.find((value) => value === one(raw.tab)) ?? "PENDING";
  const sort = FEEDBACK_SORTS.find((value) => value === one(raw.sort)) ?? "newest";
  const page = Math.max(1, Math.min(10_000, parseInt(one(raw.page) ?? "1", 10) || 1));
  return {
    tab,
    q: (one(raw.q) ?? "").trim().slice(0, 200),
    sort,
    service: (one(raw.service) ?? "").slice(0, 64),
    featured: one(raw.featured) === "1",
    training: parseTrainingFilter(one(raw.training)),
    page,
  };
}

/** The DB status filter for a tab; `all` means every status. */
export const statusForTab = (tab: FeedbackTab): FeedbackStatus | undefined => (tab === "all" ? undefined : tab);
