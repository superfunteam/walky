import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeFromInput, inviteUrl } from '../lib/walky/invite';
const code = 'AAAAAAAAAAAAAAAAAAAAAA.BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
void test('invite links round-trip and junk is ignored', () => {
  assert.equal(inviteUrl('https://walky.wims.vc', code), `https://walky.wims.vc/join#${code}`);
  assert.equal(codeFromInput(code), code);
  assert.equal(codeFromInput(`  ${code}\n`), code);
  assert.equal(codeFromInput(inviteUrl('https://walky.wims.vc', code)), code);
  assert.equal(codeFromInput(` ${inviteUrl('http://localhost:3000', code)} `), code);
  assert.equal(codeFromInput('a'.repeat(64)), 'a'.repeat(64));
  for (const junk of ['', 'hello', 'https://walky.wims.vc/join', 'https://walky.wims.vc/join#', `javascript:alert(1)#${code}`, 'not a url#' + code, 'https://walky.wims.vc/join#<script>'])
    assert.equal(codeFromInput(junk), '', junk);
});
