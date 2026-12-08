// make start reads what ngrok did from this run's own log. The two logs in fixtures/ are what ngrok really printed: one that opened
// the tunnel, and one that failed because another ngrok already held the same address (ERR_NGROK_334), while port 4040 still
// answered with the first one's address. Names and paths in them were replaced.
import { spawnSync } from 'child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, test } from 'vitest';

const source = readFileSync(join(__dirname, '..', 'start-with-tunnel.sh'), 'utf-8');
const fn = source.slice(source.indexOf('ngrok_state() {'), source.indexOf('step_tunnel() {'));
const fixture = (name: string) => join(__dirname, 'fixtures', name);

function state(log: string): string {
  const run = spawnSync('bash', ['-c', `${fn}\nngrok_state "$1"`, 'bash', log], { encoding: 'utf-8', env: { PATH: '/usr/bin:/bin' } });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}
function stateOfText(text: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'ngrok-')), 'ngrok.log');
  writeFileSync(file, text);
  return state(file);
}

describe('what make start learns from the ngrok log', () => {
  test('takes the address of the tunnel this run opened', () => {
    expect(state(fixture('ngrok-started.txt'))).toBe('url:https://example-name.ngrok-free.dev');
  });

  test('says busy when another ngrok already holds the address, and never hands out an address', () => {
    expect(state(fixture('ngrok-already-online.txt'))).toBe('busy');
  });

  test('the one session limit is busy too, not "sign in", although ngrok words it as authentication failed', () => {
    const log = 'lvl=eror msg="failed to auth" err="authentication failed: Your account is limited to 1 simultaneous ngrok agent sessions.\\r\\n\\r\\nERR_NGROK_108"';
    expect(stateOfText(log)).toBe('busy');
  });

  test('a missing token is auth', () => {
    expect(stateOfText('lvl=eror msg="failed to auth" err="authentication failed: Usage of ngrok requires a verified account and authtoken.\\r\\n\\r\\nERR_NGROK_4018"')).toBe('auth');
  });

  test('says nothing while ngrok is still starting, and for a log that is not there', () => {
    expect(stateOfText('lvl=info msg="starting web service" obj=web addr=127.0.0.1:4040')).toBe('');
    expect(state(join(tmpdir(), 'no-such-ngrok.log'))).toBe('');
  });
});
