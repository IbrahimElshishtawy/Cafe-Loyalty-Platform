import { VisitStatus } from '@prisma/client';
import { canTransitionVisitStatus } from './visits.service';

describe('canTransitionVisitStatus', () => {
  it('allows valid transitions from PENDING_CONFIRMATION', () => {
    expect(
      canTransitionVisitStatus(
        VisitStatus.PENDING_CONFIRMATION,
        VisitStatus.CONFIRMED,
      ),
    ).toBe(true);
    expect(
      canTransitionVisitStatus(
        VisitStatus.PENDING_CONFIRMATION,
        VisitStatus.EXPIRED,
      ),
    ).toBe(true);
    expect(
      canTransitionVisitStatus(
        VisitStatus.PENDING_CONFIRMATION,
        VisitStatus.CANCELLED,
      ),
    ).toBe(true);
  });

  it('rejects transitions out of terminal statuses (CONFIRMED, EXPIRED, CANCELLED)', () => {
    const terminalStatuses = [
      VisitStatus.CONFIRMED,
      VisitStatus.EXPIRED,
      VisitStatus.CANCELLED,
    ];
    const allStatuses = Object.values(VisitStatus);

    for (const from of terminalStatuses) {
      for (const to of allStatuses) {
        expect(canTransitionVisitStatus(from, to)).toBe(false);
      }
    }
  });
});
