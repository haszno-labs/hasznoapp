// Stands for node:child_process inside the library: it starts no program. An answer it cannot get counts as unknown there.
export const spawnSync = () => ({ status: null, stdout: '', stderr: '', error: new Error('The command check starts no program.') })
