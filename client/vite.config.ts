import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const DETAILS = ['VITE_LEGAL_NAME', 'VITE_LEGAL_ADDRESS', 'VITE_CONTACT_EMAIL', 'VITE_LEGAL_COUNTRY']

/** Says which details the terms, privacy and refund pages are still missing. */
const checkDetails: Plugin = {
  name: 'check-details',
  apply: 'build',
  configResolved({ mode, envDir, logger }) {
    const env = loadEnv(mode, envDir || process.cwd())
    const missing = DETAILS.filter((name) => !env[name]?.trim())

    if (missing.length) logger.warn(`The terms, privacy and refund pages are missing ${missing.join(', ')}.`)
  },
}

export default defineConfig({ plugins: [react(), checkDetails], server: { port: 5173 } })
