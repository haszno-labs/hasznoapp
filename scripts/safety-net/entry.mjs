// What the app gets of cc-safety-net: one function. See scripts/build-safety-net.mjs for what the library cannot reach.
import { checkCommand } from 'cc-safety-net/api'
import { set } from './settings.mjs'

/** The id of the rule the command breaks, or null. Throws when the library does. */
export function rule(command, cwd, settings) {
  set(settings)
  const found = checkCommand({ command, cwd })
  return found.kind === 'deny' ? found.ruleId : null
}
