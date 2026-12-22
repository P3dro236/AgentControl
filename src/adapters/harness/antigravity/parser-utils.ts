import type { DetailProfile } from '../../../core/domain/integration';
import { shapeToolArgs as shapeArgs } from '../transcript/shaping';

export {
  DETAILED_MAX_CHARS,
  DIAGNOSTIC_MAX_CHARS,
  isPlainObject,
  parseOptionalIso,
  shapeMessageData,
  shapeToolOutput,
  trimNonEmpty,
  truncateText,
} from '../transcript/shaping';

export const ADAPTER_VERSION = '0.2.0';

const DETAILED_ARG_KEYS = [
  'CommandLine',
  'Path',
  'Role',
  'TypeName',
  'Recipient',
] as const;

export function shapeToolArgs(args: unknown, profile: DetailProfile): unknown {
  return shapeArgs(args, profile, DETAILED_ARG_KEYS);
}
