import { config } from 'dotenv'

// same files next loads, so scripts see what the app sees
config({ path: ['.env.local', '.env'], quiet: true })
