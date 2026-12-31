import type { AiConfigRepo } from "./ai-config";
import type { AiCredentialRepo } from "./ai-credentials";
import type { AiProviderStateRepo } from "./ai-provider-state";
import type { AiActivityRepo } from "./ai-activity";
import type { AiIncidentRepo } from "./ai-incidents";
import type { HealthStateRepo } from "./health-state";
import type { AiStrictRepo } from "./ai-strict";
import type { ApiClientRepo } from "./api-clients";
import type { AuditRepo } from "./audit";
import type { AuthTokenRepo } from "./auth-tokens";
import type { BlogTopicRepo } from "./blog-topics";
import type { ChatRepo, ChatTrainingRepo } from "./chat";
import type { ChatTestQuestionRepo } from "./chat-test-questions";
import type { ChatDailyRepo } from "./chat-daily";
import type { ExperienceRepo, ProjectRepo, ServiceGroupRepo, ServiceRepo, SkillGroupRepo, SkillRepo } from "./collections";
import type { ContentBlockRepo } from "./content";
import type { DraftAnswerRepo } from "./draft-answers";
import type { EmailDeliveryRepo } from "./email-deliveries";
import type { FeedbackRepo } from "./feedback";
import type { FeedbackInviteRepo } from "./feedback-invites";
import type { InquiryRepo } from "./inquiries";
import type { KnowledgeRepo } from "./knowledge";
import type { DashboardRepo, MaintenanceRepo } from "./maintenance";
import type { MonitorRepo } from "./monitoring";
import type { MediaRepo } from "./media";
import type { MediaAccountRepo } from "./media-accounts";
import type { MediaMoveRepo } from "./media-moves";
import type { MediaStatsRepo } from "./media-stats";
import type { MediaUploadChainRepo } from "./media-upload-chains";
import type { PostRepo, PostRevisionRepo } from "./posts";
import type { RolePermissionRepo } from "./role-permissions";
import type { RoleRepo } from "./roles";
import type { SettingRepo } from "./settings";
import type { TrashRepo } from "./trash";
import type { WebhookRepo } from "./webhooks";
import type { WritingRepo } from "./writing";
import type { UserSessionRepo } from "./user-sessions";
import type { UserRepo } from "./users";

/**
 * Every repository, bound to one database client. `repos` (lib/data) uses the
 * shared client; `withTx` hands a set bound to one transaction, so a mutation
 * and its audit row commit or roll back together.
 */
export interface Repos {
  aiConfig: AiConfigRepo;
  aiCredentials: AiCredentialRepo;
  aiProviderState: AiProviderStateRepo;
  aiActivity: AiActivityRepo;
  aiIncidents: AiIncidentRepo;
  healthState: HealthStateRepo;
  aiStrict: AiStrictRepo;
  apiClients: ApiClientRepo;
  audit: AuditRepo;
  authTokens: AuthTokenRepo;
  blogTopics: BlogTopicRepo;
  chat: ChatRepo;
  chatTestQuestions: ChatTestQuestionRepo;
  chatDaily: ChatDailyRepo;
  chatTraining: ChatTrainingRepo;
  contentBlocks: ContentBlockRepo;
  dashboard: DashboardRepo;
  draftAnswers: DraftAnswerRepo;
  emailDeliveries: EmailDeliveryRepo;
  experiences: ExperienceRepo;
  inquiries: InquiryRepo;
  feedback: FeedbackRepo;
  feedbackInvites: FeedbackInviteRepo;
  knowledge: KnowledgeRepo;
  maintenance: MaintenanceRepo;
  monitors: MonitorRepo;
  media: MediaRepo;
  mediaAccounts: MediaAccountRepo;
  mediaMoves: MediaMoveRepo;
  mediaStats: MediaStatsRepo;
  mediaUploadChains: MediaUploadChainRepo;
  postRevisions: PostRevisionRepo;
  posts: PostRepo;
  projects: ProjectRepo;
  rolePermissions: RolePermissionRepo;
  roles: RoleRepo;
  serviceGroups: ServiceGroupRepo;
  services: ServiceRepo;
  sessions: UserSessionRepo;
  settings: SettingRepo;
  skillGroups: SkillGroupRepo;
  skills: SkillRepo;
  trash: TrashRepo;
  users: UserRepo;
  webhooks: WebhookRepo;
  writing: WritingRepo;
}

export interface TxOptions {
  /** Longest the transaction may run, in ms. */
  timeout?: number;
  /** Longest to wait for a connection, in ms. */
  maxWait?: number;
  /** Serializable for a check-then-write (a count cap): a concurrent writer fails instead of slipping past. */
  isolationLevel?: "Serializable";
}
