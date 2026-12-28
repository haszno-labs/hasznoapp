// The library's settings come from here alone: not from a file, and not from the environment the app was started with.
import { env } from 'node:process'

/** Stands for process.env inside the library. */
export const environment = {}
/** Stands for the policy that is built into it. */
export const policy = {}

export function set({ level, secrets, allDeletes }) {
  for (const name of Object.keys(environment)) delete environment[name]
  for (const [name, value] of Object.entries(env)) if (!name.includes('SAFETY_NET')) environment[name] = value
  Object.assign(policy, { version: 1, safety: { level, overrides: { paranoid_rm: allDeletes } }, secret_protection: { enabled: secrets } })
}
