import { inPasswordList, loadPasswordSetFromAsset, PASSWORD_SET } from '../PasswordList';

describe('PasswordList', () => {
  it('loads the bundled JSON list before password checks use it', async () => {
    await expect(loadPasswordSetFromAsset()).resolves.toBe(true);

    expect(PASSWORD_SET.size).toBeGreaterThan(0);
    expect(inPasswordList('!QAZ1QAZ')).toBe(true);
  });
});
