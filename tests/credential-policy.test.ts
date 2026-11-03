import { describe, expect, it } from 'vitest';
import { describePasswordProblem, describePasswordProblems, MIN_DISTINCT_CHARACTERS, MIN_PASSWORD_LENGTH, PASSWORD_REQUIREMENT_SUMMARY } from '../server/credential-policy';

describe('本人凭据的密码门槛', () => {
  it('接受 4 个词左右的随机短语', () => {
    // The shape this policy aims at. If a real passphrase were rejected, the floor
    // would push the owner toward something shorter and worse, which is the
    // opposite of what it is for.
    expect(describePasswordProblem('correct horse battery staple')).toBeNull();
    expect(describePasswordProblem('Tr0ub4dor&3-Correct-Battery')).toBeNull();
  });

  it('门槛是 20 个字符', () => {
    // 12 was the old floor. It is raised because the platform caps PBKDF2 below
    // OWASP's recommendation, leaving entropy as the lever that still moves an
    // offline attack by orders of magnitude.
    expect(MIN_PASSWORD_LENGTH).toBe(20);
    expect(describePasswordProblem('a'.repeat(MIN_PASSWORD_LENGTH - 1))).toContain(`至少需要 ${MIN_PASSWORD_LENGTH} 个`);
    expect(describePasswordProblem('a'.repeat(MIN_PASSWORD_LENGTH))).toContain('不同字符');
  });

  it('长但低熵的密码被拒绝：长度不等于熵', () => {
    // 20 characters carrying almost no entropy, which is the first thing an
    // offline attack tries and the reason a length-only floor is not enough.
    expect(describePasswordProblem('abcabcabcabcabcabcab')).toContain('不同字符');
    expect(describePasswordProblem('a'.repeat(32))).toContain('不同字符');
    // Enough distinct characters to clear that rule, but still a pattern repeated
    // until it reached the length floor.
    expect(describePasswordProblem('abcdefghijzzzzzzzzzz')).toContain('重复');
  });

  it('常见弱口令片段被拒绝，按子串而不是全等', () => {
    // A long password built around a common word is the realistic failure, and it
    // is exactly what a dictionary attack tries first.
    expect(describePasswordProblem('thisisapasswordthatislong')).toContain('常见弱口令');
    expect(describePasswordProblem('Qwerty-with-extra-bits')).toContain('常见弱口令');
  });

  it('超长输入被拒绝，不让 KDF 承担无界输入', () => {
    expect(describePasswordProblems('x'.repeat(1025))).toContainEqual(expect.stringContaining(`最多 1024 个`));
  });

  it('空密码得到长度理由，而不是被判为可用', () => {
    // The login route's own floor is only there to keep implausible input out of
    // the KDF; this one is the policy, and it must never wave an empty password
    // through to a credential that cannot be protected by anything.
    expect(describePasswordProblem('')).toContain(`至少需要 ${MIN_PASSWORD_LENGTH} 个`);
  });

  it('一次报告全部问题，而不是每跑一次只暴露一条规则', () => {
    // Reporting one violation at a time costs the owner a full round trip per
    // rule, on the one command that has to work. Both defects are visible here
    // only because the short password also trips the weak-substring rule.
    const problems = describePasswordProblems('mypassword12');
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('当前 12 个字符');
    expect(problems[0]).toContain(`还差 ${MIN_PASSWORD_LENGTH - 12} 个`);
    expect(problems[1]).toContain('password');
    // The singular accessor is the first of these, not a different opinion.
    expect(describePasswordProblem('mypassword12')).toBe(problems[0]);
  });

  it('合规密码没有任何问题可报', () => {
    expect(describePasswordProblems('correct horse battery staple')).toEqual([]);
  });

  it('门槛常量与文案一致，不靠手写数字', () => {
    // The messages name both floors, so a raised floor that the prose does not
    // follow would quietly tell the owner their already-long password is short.
    // Checked across the whole list: each floor is reported by a different item.
    const problems = describePasswordProblems('');
    expect(problems[0]).toContain(String(MIN_PASSWORD_LENGTH));
    expect(problems[1]).toContain(String(MIN_DISTINCT_CHARACTERS));
    // The usage/help line and the rejection line are the same sentence, so a
    // floor raised in one place cannot leave the other telling a stale story.
    expect(PASSWORD_REQUIREMENT_SUMMARY).toContain(String(MIN_PASSWORD_LENGTH));
    expect(PASSWORD_REQUIREMENT_SUMMARY).toContain(String(MIN_DISTINCT_CHARACTERS));
  });
});
