import { db } from "@/lib/db/prisma";

import type { Repos, TxOptions } from "../repos";
import { aiConfigRepo } from "./ai-config";
import { aiProviderStateRepo } from "./ai-provider-state";
import { aiCredentialRepo } from "./ai-credentials";
import { aiActivityRepo } from "./ai-activity";
import { aiIncidentRepo } from "./ai-incidents";
import { healthStateRepo } from "./health-state";
import { aiStrictRepo } from "./ai-strict";
import { apiClientRepo } from "./api-clients";
import { auditRepo } from "./audit";
import { authTokenRepo } from "./auth-tokens";
import { blogTopicRepo } from "./blog-topics";
import { chatRepo, chatTrainingRepo } from "./chat";
import { chatTestQuestionRepo } from "./chat-test-questions";
import { chatDailyRepo } from "./chat-daily";
import type { DbClient } from "./client";
import { experienceRepo, projectRepo, serviceGroupRepo, serviceRepo, skillGroupRepo, skillRepo } from "./collections";
import { contentBlockRepo } from "./content";
import { draftAnswerRepo } from "./draft-answers";
import { emailDeliveryRepo } from "./email-deliveries";
import { feedbackRepo } from "./feedback";
import { feedbackInviteRepo } from "./feedback-invites";
import { inquiryRepo } from "./inquiries";
import { knowledgeRepo } from "./knowledge";
import { dashboardRepo, maintenanceRepo } from "./maintenance";
import { monitorRepo } from "./monitoring";
import { mediaRepo } from "./media";
import { mediaAccountRepo } from "./media-accounts";
import { mediaMoveRepo } from "./media-moves";
import { mediaStatsRepo } from "./media-stats";
import { mediaUploadChainRepo } from "./media-upload-chains";
import { postRepo, postRevisionRepo } from "./posts";
import { rolePermissionRepo } from "./role-permissions";
import { roleRepo } from "./roles";
import { settingRepo } from "./settings";
import { trashRepo } from "./trash";
import { userSessionRepo } from "./user-sessions";
import { userRepo } from "./users";
import { webhookRepo } from "./webhooks";
import { writingRepo } from "./writing";

export { authAdapter } from "./auth-adapter";
export { isDbUnavailable } from "./errors";

export function createRepos(client: DbClient): Repos {
  return {
    aiConfig: aiConfigRepo(client),
    aiCredentials: aiCredentialRepo(client),
    aiProviderState: aiProviderStateRepo(client),
    aiActivity: aiActivityRepo(client),
    aiIncidents: aiIncidentRepo(client),
    healthState: healthStateRepo(client),
    aiStrict: aiStrictRepo(client),
    audit: auditRepo(client),
    apiClients: apiClientRepo(client),
    authTokens: authTokenRepo(client),
    blogTopics: blogTopicRepo(client),
    chat: chatRepo(client),
    chatTestQuestions: chatTestQuestionRepo(client),
    chatDaily: chatDailyRepo(client),
    chatTraining: chatTrainingRepo(client),
    contentBlocks: contentBlockRepo(client),
    dashboard: dashboardRepo(client),
    draftAnswers: draftAnswerRepo(client),
    emailDeliveries: emailDeliveryRepo(client),
    experiences: experienceRepo(client),
    inquiries: inquiryRepo(client),
    feedback: feedbackRepo(client),
    feedbackInvites: feedbackInviteRepo(client),
    knowledge: knowledgeRepo(client),
    maintenance: maintenanceRepo(client),
    monitors: monitorRepo(client),
    media: mediaRepo(client),
    mediaAccounts: mediaAccountRepo(client),
    mediaMoves: mediaMoveRepo(client),
    mediaStats: mediaStatsRepo(client),
    mediaUploadChains: mediaUploadChainRepo(client),
    postRevisions: postRevisionRepo(client),
    posts: postRepo(client),
    projects: projectRepo(client),
    rolePermissions: rolePermissionRepo(client),
    roles: roleRepo(client),
    serviceGroups: serviceGroupRepo(client),
    services: serviceRepo(client),
    sessions: userSessionRepo(client),
    settings: settingRepo(client),
    skillGroups: skillGroupRepo(client),
    skills: skillRepo(client),
    trash: trashRepo(client),
    users: userRepo(client),
    webhooks: webhookRepo(client),
    writing: writingRepo(client),
  };
}

/** Repositories on the shared client. `db` is a lazy proxy, so this does not connect. */
export const repos: Repos = createRepos(db);

/** Repositories on a transaction client that auth-kit's adapter handed over. */
export const reposFor = (tx: unknown): Repos => createRepos(tx as DbClient);

/** Runs `fn` in one transaction; every repository it receives writes inside it. */
export function withTx<T>(fn: (tx: Repos) => Promise<T>, options?: TxOptions): Promise<T> {
  return db.$transaction((tx) => fn(createRepos(tx)), options);
}
