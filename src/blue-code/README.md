# BLUE Code

`blue` is the terminal interface to BLUE. It talks to the Haszno desktop app
over a Unix domain socket. The app supplies the conversation and agent list.
The terminal reads local project files and interacts with tmux panels directly.

A `blue` paranccsal a terminálból is beszélhetsz a BLUE-val, megnézheted
a változásokat, és követheted az ügynökeid munkáját. A program Unix socketen
keresztül kapcsolódik a Haszno alkalmazáshoz.

## Development

Use Node.js 22 or newer and Git. From this directory run

```sh
npm install
npm run typecheck
npm run build
npm test
```

The standalone entry point is `dist/main.js`. Tests use temporary projects
and do not need a running Haszno app. The launcher, socket and tmux integration tests
live in hasznoapp.

## Integration

[hasznoapp](https://github.com/haszno-labs/hasznoapp) pins this repository
as a Git submodule at `src/blue-code`. Its build compiles the sources into
`dist/blue-code` alongside the app. No separate install is needed there.

Keep changes to `shared/protocol.ts` readable by older apps. Preserve existing
fields and meanings, make new fields optional and handle their absence.
