import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '@/theme/theme';
import { PASSWORD_SET, inPasswordList } from '@/security/PasswordList';

const LOWERCASE_POOL = 26; // a-z
const UPPERCASE_POOL = 26; // A-Z
const DIGITS_POOL = 10;    // 0-9
const SPECIAL_POOL = 26;   // typowe znaki specjalne ASCII

const ASCII_SPECIAL_CHARS = new Set(
  '!@#$%^&*()-_=+[]{};:,.<>/?'.split('')
);

export function calculatePasswordEntropy(password: string): {
  length: number;
  poolSize: number;
  entropyBits: number;
  score: number;
  message: string;
} {
  const length = password.length;
  let message = '';
  let score = 0;
  let entropyBits = 0;

  if (length === 0) {
    return { length: 0, poolSize: 0, entropyBits: 0, score: 0, message: '' };
  }

  if (inPasswordList(password)) {
    message = "Hasło jest na liście powszechnych haseł!";
    entropyBits = Math.log2(PASSWORD_SET.size);
    return { length, poolSize: 0, entropyBits, score, message };
  }

  let hasLower = false;
  let hasUpper = false;
  let hasDigit = false;
  let hasSpecial = false;

  for (const char of password) {
    if (char >= 'a' && char <= 'z') {
      hasLower = true;
    } else if (char >= 'A' && char <= 'Z') {
      hasUpper = true;
    } else if (char >= '0' && char <= '9') {
      hasDigit = true;
    } else if (ASCII_SPECIAL_CHARS.has(char)) {
      hasSpecial = true;
    }
  }

  let poolSize = 0;
  if (hasLower) poolSize += LOWERCASE_POOL;
  if (hasUpper) poolSize += UPPERCASE_POOL;
  if (hasDigit) poolSize += DIGITS_POOL;
  if (hasSpecial) poolSize += SPECIAL_POOL;

  if (poolSize === 0) {
    poolSize = LOWERCASE_POOL + UPPERCASE_POOL + DIGITS_POOL + SPECIAL_POOL;
  }

  entropyBits = length * Math.log2(poolSize);
  score = entropyToScore(entropyBits, length);
  message = "Siła hasła: " + scoreToStrengthLabel(score);

  return {
    length,
    poolSize,
    entropyBits,
    score,
    message
  };
}

export function entropyToScore(entropyBits: number, length: number): number {
  if (length === 0) return 0;
  if (entropyBits < 40) return 1;
  if (entropyBits < 60) return 2;
  if (entropyBits < 80) return 3;
  if (entropyBits < 120) return 4;
  return 5;
}

function scoreToStrengthLabel(score: number): string {
  if (score <= 0) return 'Brak hasła';
  if (score === 1) return 'Bardzo słabe';
  if (score === 2) return 'Słabe';
  if (score === 3) return 'Dobre';
  if (score === 4) return 'Silne';
  return 'Bardzo silne';
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const { colors, spacing, typography } = useTheme();
  const passwordScore = calculatePasswordEntropy(password);
  return <View style={{ gap: spacing.sm }}><View style={styles.row}>{[1, 2, 3, 4, 5].map((item) => <View key={item} style={[styles.bar, { backgroundColor: item <= passwordScore.score ? colors.accent : colors.border }]} />)}</View><Text style={[typography.caption, { color: colors.textSecondary }]}>{passwordScore.message}</Text><Text style={[typography.caption, { color: colors.textSecondary }]}>Entropia hasła: {passwordScore.entropyBits.toFixed(2)} bitów</Text></View>;
}
const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: 6 }, bar: { flex: 1, height: 4, borderRadius: 4 } });