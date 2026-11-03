/**
 * The password floor for owner credentials this project creates.
 *
 * It lives apart from the CLI so that the deployment wizard, which generates the
 * Secret from the same password, applies the identical rule instead of keeping
 * its own copy. A second copy is how the two drift, and the drift would be
 * silent: the wizard would generate a credential for a password the CLI had
 * already refused.
 *
 * This policy is load-bearing rather than decorative. The platform caps PBKDF2
 * at 100,000 iterations, well under OWASP's 600,000 for PBKDF2-HMAC-SHA-256, so
 * the cost of one offline guess is fixed below the recommendation and no plan
 * raises it — see the constant block in `functions/_lib/password.ts`. Entropy is
 * the remaining lever that moves an offline attack by orders of magnitude rather
 * than by a factor of two, which is why the floor is a passphrase-sized 20.
 *
 * Deliberately NOT applied at login. A credential created before this rule must
 * still be able to sign in; raising a floor at the door locks the owner out
 * instead of protecting anything.
 */

/** Passphrase-sized: four random words clear it, a single word does not. */
export const MIN_PASSWORD_LENGTH = 20;

/**
 * A 20-character password drawn from fewer than this many distinct characters is
 * long without being unpredictable — `abcabcabcabcabcabcab` is 20 characters
 * carrying almost no entropy.
 */
export const MIN_DISTINCT_CHARACTERS = 10;

/** Deliberately tiny: a floor that stops the obvious, not a strength meter. */
const COMMON_SUBSTRINGS = ['password', 'passphrase', 'qwerty', 'letmein', 'iloveyou', '123456', '111111', 'admin'];

const MAX_PASSWORD_LENGTH = 1024;

/**
 * One sentence naming every floor, so help text and rejection text cannot drift
 * apart. Written once here because the CLI prints it in both places, and two
 * copies of a requirement is exactly how one of them ends up stale.
 */
export const PASSWORD_REQUIREMENT_SUMMARY = `至少 ${MIN_PASSWORD_LENGTH} 个字符、至少 ${MIN_DISTINCT_CHARACTERS} 种不同字符、不含常见弱口令片段`;

/**
 * Every reason this password is unacceptable, in a fixed order.
 *
 * Reporting only the first violation makes the owner fix one problem per run:
 * length clears, then distinct-character count, then a weak substring, each
 * costing a full round trip through the CLI to discover the next rule. This
 * project refuses passwords by policy rather than by accident, so the owner
 * deserves the whole list and the numbers behind it — `至少 20 个字符` is not
 * actionable on its own when the input was 16 and the real problem is also the
 * distinct-character count.
 *
 * The order is the order the checks below run in, which is also what
 * `describePasswordProblem` still returns as its single first answer.
 */
export function describePasswordProblems(password: string): string[] {
  const problems: string[] = [];

  if (password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`当前 ${password.length} 个字符，至少需要 ${MIN_PASSWORD_LENGTH} 个（还差 ${MIN_PASSWORD_LENGTH - password.length} 个）。迭代数受平台上限约束，离线爆破的抵抗主要来自长度与随机性，建议用 4 个以上随机词组成的短语。`);
  }
  if (password.length > MAX_PASSWORD_LENGTH) problems.push(`当前 ${password.length} 个字符，最多 ${MAX_PASSWORD_LENGTH} 个。`);

  // Length alone is not entropy: a long password can still be a short pattern
  // repeated, which is the first thing an offline attack tries.
  const distinct = new Set(password).size;
  if (distinct < MIN_DISTINCT_CHARACTERS) {
    problems.push(`当前只用到 ${distinct} 种不同字符，至少需要 ${MIN_DISTINCT_CHARACTERS} 种——单个单词或重复词组即使够长也通不过。`);
  }
  if (/(.{1,4})\1{3,}/.test(password)) problems.push('包含连续重复的片段，例如 abcabcabcabc。');

  const lowered = password.toLowerCase();
  for (const common of COMMON_SUBSTRINGS) {
    if (lowered.includes(common)) { problems.push(`包含常见弱口令片段「${common}」。`); break; }
  }

  return problems;
}

/** Why this password is unacceptable, or null if it clears the floor. */
export function describePasswordProblem(password: string): string | null {
  return describePasswordProblems(password)[0] ?? null;
}
