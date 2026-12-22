import { describe, expect, it } from 'vitest';
import { buildRoute, parseRoute, shareUrl } from './routes.js';

describe('tautan langsung', () => {
  it('membaca proyek & tab', () => {
    expect(parseRoute('#/proyek/proj_1/rab')).toEqual({ projectId: 'proj_1', tab: 'boq', valid: true });
    expect(parseRoute('#/proyek/proj%20x/kurva-s/')).toEqual({ projectId: 'proj x', tab: 'schedule', valid: true });
    expect(parseRoute('#/proyek/proj_1')).toEqual({ projectId: 'proj_1', tab: null, valid: true });
    expect(parseRoute('#/proyek/proj_1/tidak-ada')).toEqual({ projectId: 'proj_1', tab: null, valid: true });
    expect(parseRoute('#/library')).toEqual({ projectId: null, tab: 'library', valid: true });
    expect(parseRoute('#/schedule')).toEqual({ projectId: null, tab: 'schedule', valid: true });
    expect(parseRoute('')).toEqual({ projectId: null, tab: null, valid: false });
    expect(parseRoute('#/apa')).toEqual({ projectId: null, tab: null, valid: false });
    expect(parseRoute('#/proyek/%E0%A4%A')).toEqual({ projectId: null, tab: null, valid: false });
  });

  it('membangun hash & tautan bagikan', () => {
    expect(buildRoute({ projectId: 'proj_1', tab: 'procurement' })).toBe('#/proyek/proj_1/pengadaan');
    expect(buildRoute({ projectId: 'a/b', tab: 'boq' })).toBe('#/proyek/a%2Fb/rab');
    expect(buildRoute({ tab: 'library' })).toBe('#/library');
    expect(buildRoute({})).toBe('#/');
    expect(parseRoute(buildRoute({ projectId: 'a/b', tab: 'reports' }))).toEqual({ projectId: 'a/b', tab: 'reports', valid: true });
    expect(shareUrl({ origin: 'https://x.app', pathname: '/' }, { projectId: 'p', tab: 'boq' })).toBe('https://x.app/#/proyek/p/rab');
  });
});

import { BASE_TITLE, pageTitle } from './routes.js';
describe('judul halaman', () => {
  it('nama proyek & bagian', () => {
    expect(pageTitle('Rumah A', 'schedule')).toBe('Rumah A · Kurva S — SR Studio');
    expect(pageTitle('', 'library')).toBe('Library — SR Studio');
    expect(pageTitle('', 'dashboard')).toBe(BASE_TITLE);
  });
});
