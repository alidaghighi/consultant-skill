import { spawn } from 'node:child_process';

// Runs a command to completion. Never rejects: failures are in the result.
export function runProcess(command, args, { input = '', timeout, ...options }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, ...options });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeout);
    child.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    child.stdin.on('error', () => {}); // An early exit is reported by 'close'.
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ stdout, stderr: error.message, timedOut });
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve({ stdout, stderr, timedOut });
    });
    child.stdin.end(input);
  });
}
