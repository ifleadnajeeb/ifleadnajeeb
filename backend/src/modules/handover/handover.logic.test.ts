import { describe, it, expect } from 'vitest';
import { canTransfer, transferProblem, startOfToday } from './handover.logic.js';

describe('who can hand over work', () => {
  it('Admin can move anyone; GM only the people GM manages; others nobody', () => {
    expect(canTransfer('ADMIN', 'BDM')).toBe(true);
    expect(canTransfer('BDM', 'BDE')).toBe(true);
    expect(canTransfer('BDM', 'CEO')).toBe(false);
    expect(canTransfer('BDM', 'ADMIN')).toBe(false);
    expect(canTransfer('SALES_HEAD', 'BDE')).toBe(false);
    expect(canTransfer('BDE', 'BDE')).toBe(false);
  });
});

describe('transfer checks', () => {
  const ok = { fromUserId: 'a', toUserId: 'b', fromActive: false, toActive: true, toExists: true, sameOrg: true };
  it('allows moving work away from an employee who already left', () => {
    expect(transferProblem(ok)).toBe(null);
  });
  it('rejects the same person, an inactive receiver or another company', () => {
    expect(transferProblem({ ...ok, toUserId: 'a' })).toMatch(/different/);
    expect(transferProblem({ ...ok, toActive: false })).toMatch(/active/);
    expect(transferProblem({ ...ok, sameOrg: false })).toMatch(/replacement/);
  });
});

describe('dates', () => {
  it('keeps today in "upcoming"', () => {
    const d = startOfToday(new Date('2026-12-29T15:30:00'));
    expect(d.getHours()).toBe(0);
    expect(d.getDate()).toBe(29);
  });
});
