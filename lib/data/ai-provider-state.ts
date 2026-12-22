// The last live model list of each provider (ai_provider_state.models, #138). Only the
// list and when it was read: never a credential.
export interface AiProviderModelsRow {
  models: string[] | null;
  modelsAt: Date | null;
}

export interface AiProviderStateRepo {
  models(providerId: string): Promise<AiProviderModelsRow | null>;
  saveModels(providerId: string, models: string[], at: Date): Promise<void>;
}
