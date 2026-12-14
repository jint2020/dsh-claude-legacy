import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { parseUpload } from './archive.js'
import { projectConversation, summarizeConversation } from './migration.js'
import { createImporter } from './host/core.js'
import { registerRoutes } from './host/routes.js'
import { sha } from './host/store.js'

// Stable plugin identity for existing profiles; the npm package id changed.
export const name = 'claude-history-import'
// sessionData creates sessions (DSH 0.3); sessionQuery re-reads a written log to prove it opens.
export const inject = ['connection', 'sessions', 'sessionData', 'sessionPersistence', 'sessionQuery', 'workspaceRegistry']
// No separate Node project or SDK dependency needed: these are the composed DSH services.
export function apply(ctx, config = {}) {
  const archiveRoot = config.archiveRoot ?? join(homedir(), '.local', 'share', 'dsh-claude-history-import',
    sha(process.env.DSH_PROFILE_DIR || process.env.DSH_HOME || 'default'))
  if (typeof archiveRoot !== 'string' || !isAbsolute(archiveRoot)) throw new Error('archiveRoot must be an absolute path')
  const api = createImporter({ctx, archiveRoot, parseUpload, projectConversation, summarizeConversation})
  registerRoutes(ctx,api)
}
