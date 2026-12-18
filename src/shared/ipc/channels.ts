export const IPC_CHANNELS = {
  SYSTEM_GET_STATUS: 'system:get-status',
  PROJECTS_LIST: 'projects:list',
  PROJECTS_REGISTER: 'projects:register',
  PROJECTS_PICK_DIRECTORY: 'projects:pick-directory',
  SESSIONS_LIST: 'sessions:list',
  EVENTS_QUERY: 'events:query',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
