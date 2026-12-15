/**
 * @deprecated Import OpenAiCompatibleProvider from
 * `openAiCompatibleProvider.js` instead. This compatibility export keeps
 * existing local integrations working while the public adapter is
 * provider-neutral.
 */
export {
  OpenAiCompatibleProvider as FreeLlmApiProvider,
} from './openAiCompatibleProvider.js';
export type {
  OpenAiCompatibleProviderConfig as FreeLlmApiConfig,
} from './openAiCompatibleProvider.js';
