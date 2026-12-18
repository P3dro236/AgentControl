export const IPC_CHANNELS = {
  SYSTEM_GET_STATUS: 'system:get-status',
  PROJECTS_LIST: 'projects:list',
  PROJECTS_REGISTER: 'projects:register',
  PROJECTS_PICK_DIRECTORY: 'projects:pick-directory',
  SESSIONS_LIST: 'sessions:list',
  EVENTS_QUERY: 'events:query',
  INTEGRATIONS_ANTIGRAVITY_STATUS: 'integrations:antigravity:status',
  INTEGRATIONS_ANTIGRAVITY_PREVIEW: 'integrations:antigravity:preview',
  INTEGRATIONS_ANTIGRAVITY_CONFIGURE: 'integrations:antigravity:configure',
  INTEGRATIONS_ANTIGRAVITY_SYNC: 'integrations:antigravity:sync',
  INTEGRATIONS_ANTIGRAVITY_UNINSTALL: 'integrations:antigravity:uninstall',
  SESSIONS_GET_GRAPH: 'sessions:get-graph',
  PREFERENCES_GET_GRAPH_LAYOUT: 'preferences:get-graph-layout',
  PREFERENCES_SET_GRAPH_LAYOUT: 'preferences:set-graph-layout',
  FILES_LIST_TREE: 'files:list-tree',
  FILES_GET_DIFF: 'files:get-diff',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
