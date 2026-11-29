import type { NewLoginEntry, VaultService } from '../VaultService';
import { importPasswordList } from '../PasswordListImportService';
import type { VaultEntry } from '@/types/VaultEntry';

function createVault(initialEntries: VaultEntry[] = []) {
  const entries = [...initialEntries];
  const create = jest.fn(async (input: NewLoginEntry) => {
    const entry: VaultEntry = {
      ...input,
      id: `entry-${entries.length + 1}`,
      type: 'login',
      createdAt: input.createdAt ?? 1,
      updatedAt: 1,
    };
    entries.push(entry);
    return entry;
  });
  const vault = {
    getAll: jest.fn(async () => [...entries]),
    create,
  } as unknown as Pick<VaultService, 'getAll' | 'create'>;
  return { entries, vault, create };
}

const existingEntry: VaultEntry = {
  id: 'existing',
  type: 'login',
  name: 'Email',
  username: 'alice',
  password: 'old-password',
  favorite: true,
  url: 'https://example.com',
  notes: 'Work account',
  createdAt: 1,
  updatedAt: 1,
};

describe('importPasswordList', () => {
  it('skips identical entries but adds same-name entries with different fields', async () => {
    const { entries, vault, create } = createVault([existingEntry]);

    const result = await importPasswordList(JSON.stringify([
      {
        name: 'Email',
        username: 'alice',
        password: 'old-password',
        url: 'https://example.com',
        notes: 'Work account',
        createdAt: '1970-01-01T00:00:00.001Z',
        favorite: true,
      },
      {
        name: 'Email',
        username: 'alice',
        password: 'new-password',
        url: 'https://example.com',
        notes: 'Work account',
      },
      {
        name: 'Email',
        username: 'alice',
        password: 'old-password',
        url: 'https://other.example.com',
        notes: 'Work account',
      },
      {
        name: 'Email',
        username: 'alice',
        password: 'old-password',
        url: 'https://example.com',
        notes: 'Personal account',
      },
    ]), vault);

    expect(result).toEqual({ imported: 3, skipped: 1 });
    expect(create).toHaveBeenCalledTimes(3);
    expect(entries).toHaveLength(4);
    expect(entries[1]).toMatchObject({
      name: 'Email',
      username: 'alice',
      password: 'new-password',
      favorite: false,
    });
  });

  it('does not add duplicate entries that repeat within the imported file', async () => {
    const { entries, vault } = createVault();
    const duplicate = { name: 'Email', username: 'alice', password: 'secret' };

    const result = await importPasswordList(JSON.stringify([duplicate, duplicate]), vault);

    expect(result).toEqual({ imported: 1, skipped: 1 });
    expect(entries).toHaveLength(1);
  });

  it('preserves the imported creation date and favorite status', async () => {
    const { entries, vault } = createVault();

    await importPasswordList(JSON.stringify([{
      name: 'Email',
      username: 'alice',
      password: 'secret',
      createdAt: '2024-01-02T03:04:05.006Z',
      favorite: true,
    }]), vault);

    expect(entries[0]).toMatchObject({
      createdAt: new Date('2024-01-02T03:04:05.006Z').getTime(),
      favorite: true,
    });
  });

  it('treats a different creation date or favorite status as a distinct entry', async () => {
    const { entries, vault } = createVault([existingEntry]);

    const result = await importPasswordList(JSON.stringify([
      {
        name: 'Email',
        username: 'alice',
        password: 'old-password',
        url: 'https://example.com',
        notes: 'Work account',
        createdAt: '1970-01-01T00:00:00.002Z',
        favorite: true,
      },
      {
        name: 'Email',
        username: 'alice',
        password: 'old-password',
        url: 'https://example.com',
        notes: 'Work account',
        createdAt: '1970-01-01T00:00:00.001Z',
        favorite: false,
      },
    ]), vault);

    expect(result).toEqual({ imported: 2, skipped: 0 });
    expect(entries.slice(1).map(({ createdAt, favorite }) => ({ createdAt, favorite }))).toEqual([
      { createdAt: 2, favorite: true },
      { createdAt: 1, favorite: false },
    ]);
  });

  it('validates the entire file before adding any entries', async () => {
    const { entries, vault } = createVault();

    await expect(importPasswordList(JSON.stringify([
      { name: 'Valid', username: 'alice', password: 'secret' },
      { name: 'Invalid', username: 'alice', password: 42 },
    ]), vault)).rejects.toThrow('Wpis 2 w pliku JSON ma nieprawidłowy format.');

    expect(entries).toHaveLength(0);
  });
});
