import type { NewLoginEntry, VaultService } from './VaultService';

type PasswordListEntry = Pick<NewLoginEntry, 'name' | 'username' | 'password'> &
  Partial<Pick<NewLoginEntry, 'url' | 'notes' | 'createdAt' | 'favorite'>>;

type PasswordListImportResult = {
  imported: number;
  skipped: number;
};

export async function importPasswordList(
  json: string,
  vault: Pick<VaultService, 'getAll' | 'create'>,
): Promise<PasswordListImportResult> {
  const entries = parsePasswordList(json);
  const existingEntries = await vault.getAll();
  let imported = 0;
  let skipped = 0;

  for (const entry of entries) {
    if (existingEntries.some((existing) => haveSamePasswordData(existing, entry))) {
      skipped += 1;
      continue;
    }

    try {
      const created = await vault.create({ ...entry, favorite: entry.favorite ?? false });
      existingEntries.push(created);
      imported += 1;
    } catch (reason) {
      const detail = reason instanceof Error ? ` ${reason.message}` : '';
      throw new Error(`Import przerwany po dodaniu ${imported} wpisów.${detail}`);
    }
  }

  return { imported, skipped };
}

function parsePasswordList(json: string): PasswordListEntry[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new Error('Plik nie zawiera poprawnego JSON-a.');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('Plik JSON musi zawierać listę wpisów.');
  }

  return parsed.map((value, index) => {
    if (!isRecord(value) ||
      typeof value.name !== 'string' ||
      typeof value.username !== 'string' ||
      typeof value.password !== 'string' ||
      (value.url !== undefined && typeof value.url !== 'string') ||
      (value.notes !== undefined && typeof value.notes !== 'string') ||
      (value.favorite !== undefined && typeof value.favorite !== 'boolean')) {
      throw new Error(`Wpis ${index + 1} w pliku JSON ma nieprawidłowy format.`);
    }

    const createdAt = parseCreatedAt(value.createdAt);
    if (createdAt === null) {
      throw new Error(`Wpis ${index + 1} w pliku JSON ma nieprawidłowy format.`);
    }

    return {
      name: value.name,
      username: value.username,
      password: value.password,
      ...(value.url === undefined ? {} : { url: value.url }),
      ...(value.notes === undefined ? {} : { notes: value.notes }),
      ...(createdAt === undefined ? {} : { createdAt }),
      ...(value.favorite === undefined ? {} : { favorite: value.favorite }),
    };
  });
}

function parseCreatedAt(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;

  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value) return null;
  return timestamp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function haveSamePasswordData(
  existing: PasswordListEntry,
  incoming: PasswordListEntry,
): boolean {
  return existing.name === incoming.name &&
    existing.username === incoming.username &&
    existing.password === incoming.password &&
    existing.url === incoming.url &&
    existing.notes === incoming.notes &&
    (incoming.createdAt === undefined || existing.createdAt === incoming.createdAt) &&
    (incoming.favorite === undefined || existing.favorite === incoming.favorite);
}
