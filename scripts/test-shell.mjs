// The tests need a POSIX shell. On Windows the `bash` on PATH is often WSL's,
// which cannot see the Windows temp directory the fixtures use, so the tests
// fail on paths they just created. Prefer Git for Windows' bash when it is
// installed; `BASH` overrides the search.
import { existsSync } from 'node:fs';
import path from 'node:path';

const candidates =
  process.platform === 'win32'
    ? [
        process.env.BASH,
        process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe'),
        process.env['ProgramFiles(x86)'] &&
          path.join(process.env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe'),
        process.env.LOCALAPPDATA &&
          path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe'),
      ]
    : [process.env.BASH];

export const bash = candidates.filter(Boolean).find(existsSync) ?? 'bash';
