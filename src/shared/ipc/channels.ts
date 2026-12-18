export const IPC_CHANNELS = {
  SYSTEM_GET_STATUS: 'system:get-status',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
