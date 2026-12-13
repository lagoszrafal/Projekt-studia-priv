export const PASSWORD_SET = new Set<string>();

export async function loadPasswordSetFromAsset(): Promise<boolean> {
  const parsed: unknown = require("@/../assets/wordlist_merged_en_pl.json");
  if (!Array.isArray(parsed)) {
    throw new Error("Błąd listy haseł.");
  }

  const passwords = parsed.filter((item): item is string => typeof item === "string");
  if (passwords.length === 0) {
    throw new Error("Lista haseł jest pusta lub ma nieprawidłowy format.");
  }

  PASSWORD_SET.clear();
  for (const password of passwords) {
    PASSWORD_SET.add(password);
  }

  return true;
}

export function inPasswordList(
  password: string
): boolean {
  if (!password) return false;
  return PASSWORD_SET.has(password.toLowerCase());
}