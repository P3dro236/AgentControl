export {
  type FetchLike,
  HttpAiGateway,
  HttpAiGatewayError,
  type HttpAiGatewayOptions,
  redactSecret,
} from './http-ai-gateway';

export interface AiGatewayDescriptor {
  readonly status: 'available';
  readonly phase: 6;
  readonly reason: string;
}

export const aiGatewayDescriptor: AiGatewayDescriptor = {
  status: 'available',
  phase: 6,
  reason:
    'Gateway HTTPS opcional no processo principal (Google Gemini, OpenAI e Anthropic) com transparência de escopo.',
};
