import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

export const digest = data => createHash('sha256').update(data).digest('hex');
let unavailable = false;

// Private, per-user cache. A project can never supply the executable.
export function vision(mode, image) {
  if (process.platform !== 'darwin' || unavailable) return null;
  try {
    const source = fileURLToPath(new URL('main.m', import.meta.url));
    const key = digest([os.release(), os.arch(), fs.readFileSync(source, 'utf8')].join(':'));
    const dir = path.join(os.homedir(), 'Library/Caches/MotionCool/vision', key);
    fs.mkdirSync(dir, {recursive: true, mode: 0o700});
    const binary = path.join(dir, 'detect');
    const target = path.join(dir, digest(fs.readFileSync(image)) + (mode === 'faces' ? '.json' : '.png'));
    const build = (file, make) => {
      if (fs.existsSync(file)) return;
      const tmp = file + '.' + process.pid + '.tmp';
      try {
        make(tmp);
        fs.renameSync(tmp, file);
      } finally {
        fs.rmSync(tmp, {force: true});
      }
    };
    const run = (cmd, args, timeout) => execFileSync(cmd, args, {timeout, stdio: ['ignore', 'pipe', 'pipe']});
    try {
      build(binary, tmp => run('clang', ['-fobjc-arc', source, '-o', tmp,
        ...['Foundation', 'Vision', 'CoreImage', 'CoreGraphics', 'CoreVideo'].flatMap(f => ['-framework', f])], 90000));
    } catch {
      unavailable = true;
      return null;
    }
    build(target, tmp => {
      const data = run(binary, [mode, image, tmp], 20000);
      if (mode === 'faces') fs.writeFileSync(tmp, data);
    });
    return mode === 'faces' ? JSON.parse(fs.readFileSync(target)) : target;
  } catch {
    return null;
  }
}
