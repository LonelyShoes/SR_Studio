import { describe, expect, it } from 'vitest';
import { canEditRole, defaultDisplayName, effectiveProjectRole, getCachedMembership, normalizeRole, setCachedMembership } from './identity.js';
import { createMemoryStorage } from './outbox.js';
import { createLocalStore } from '../storage/localStore.js';

describe('peran workspace & per proyek', () => {
  it('menormalkan peran; "client" (versi 4.0) menjadi Peninjau', () => {
    expect(normalizeRole('master')).toBe('master');
    expect(normalizeRole('editor')).toBe('editor');
    expect(normalizeRole('viewer')).toBe('viewer');
    expect(normalizeRole('client')).toBe('viewer');
    expect(normalizeRole('root')).toBeNull();
    expect(normalizeRole(undefined)).toBeNull();
  });

  it('peran efektif: Master selalu Master; pengecualian proyek menimpa default', () => {
    expect(effectiveProjectRole('master', 'viewer')).toBe('master');
    expect(effectiveProjectRole('viewer', 'editor')).toBe('editor');
    expect(effectiveProjectRole('editor', 'viewer')).toBe('viewer');
    expect(effectiveProjectRole('editor', undefined)).toBe('editor');
    expect(effectiveProjectRole('client', undefined)).toBe('viewer');
    expect(effectiveProjectRole('viewer', 'master')).toBe('viewer'); // pengecualian hanya editor/viewer
    expect(effectiveProjectRole(null, 'editor')).toBeNull(); // bukan anggota
  });

  it('hanya Master & Editor yang boleh menyunting', () => {
    expect(['master', 'editor', 'viewer', null].map(canEditRole)).toEqual([true, true, false, false]);
  });

  it('nama tampilan bawaan & cache peran memakai peran yang dinormalkan', () => {
    expect(defaultDisplayName('editor', 'abcd1234')).toBe('Editor 1234');
    expect(defaultDisplayName('client', 'abcd1234')).toBe('Peninjau 1234');
    const store = createLocalStore(createMemoryStorage());
    setCachedMembership({ uid: 'u1', role: 'client' }, store);
    expect(getCachedMembership('u1', store)).toMatchObject({ role: 'viewer' });
    expect(getCachedMembership('u2', store)).toBeNull();
  });
});
