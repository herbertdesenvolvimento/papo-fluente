// Ponto único de escolha do provedor. Para adicionar outro (ex.: uma API
// que não segue o formato da OpenAI), crie um arquivo nesta pasta que
// exporte um objeto com `complete({ system, messages }) => Promise<string>`
// e registre-o abaixo. A interface do app não precisa mudar.

import { createOpenAICompatibleProvider } from './openai-compatible.js';

const factories = {
  'openai-compatible': createOpenAICompatibleProvider,
};

export function getProvider(config) {
  const factory = factories[config.provider] || factories['openai-compatible'];
  return factory(config);
}

export { ProviderError } from './openai-compatible.js';
