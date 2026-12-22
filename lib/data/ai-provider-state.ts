// The last live model list of each provider (ai_provider_state.models, #138): ids and
// labels only, never a credential or a response body.
export interface AiProviderModelsRow {
  models: Array<{ id: string; label: string }> | null;
  modelsAt: Date | null;
}

export interface AiProviderStateRepo {
  models(providerId: string): Promise<AiProviderModelsRow | null>;
  saveModels(providerId: string, models: Array<{ id: string; label: string }>, at: Date): Promise<void>;
}
