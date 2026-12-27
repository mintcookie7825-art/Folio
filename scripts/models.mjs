import { ensureModels } from '../desktop/models.mjs'
await ensureModels(process.argv[2] || 'models/e5', { progress: console.log })
