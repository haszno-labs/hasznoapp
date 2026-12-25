// Runs in a thread of its own (readFile() in phone-file.ts): one file in, its words or null out. The thread ends with it.
import { parentPort, workerData } from 'node:worker_threads'
import { textOfFile, type FileKind } from './phone-file'

const { kind, bytes } = workerData as { kind: FileKind; bytes: Uint8Array }
parentPort!.postMessage(textOfFile(kind, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)))
