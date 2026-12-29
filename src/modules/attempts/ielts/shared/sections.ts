import { BadRequestException } from '../../../../common/exceptions/http.exception';
import type { FullTestGraph } from '../../../tests/tests.query';
import type { AttemptWithDetails } from './attempt.types';

/** The sections a start request asks for; the whole test when it names none. */
export function resolveSelectedSections(
  test: FullTestGraph,
  opts?: {
    sectionId?: string | null;
    partIndex?: number;
    selectedParts?: number[];
  },
) {
  const allSections = test.sections;
  if (allSections.length === 0) {
    throw new BadRequestException('This test has no sections configured');
  }

  if (opts?.sectionId) {
    const idx = allSections.findIndex((s) => s.id === opts.sectionId);
    if (idx === -1) {
      throw new BadRequestException(`Section "${opts.sectionId}" does not belong to this test`);
    }
    return {
      sectionId: allSections[idx]!.id,
      selectedParts: [idx],
      activeSections: [allSections[idx]!],
      isFullAttempt: allSections.length === 1,
    };
  }

  if (opts?.partIndex !== undefined) {
    const target = allSections[opts.partIndex];
    if (!target) {
      throw new BadRequestException(`Invalid partIndex ${opts.partIndex}`);
    }
    return {
      sectionId: allSections.length > 1 ? target.id : null,
      selectedParts: [opts.partIndex],
      activeSections: [target],
      isFullAttempt: allSections.length === 1,
    };
  }

  if (opts?.selectedParts && opts.selectedParts.length > 0) {
    const uniqueParts = Array.from(new Set(opts.selectedParts)).sort((a, b) => a - b);
    const activeSections = uniqueParts.map((idx) => {
      const sec = allSections[idx];
      if (!sec) {
        throw new BadRequestException(`Invalid part index ${idx} in selectedParts`);
      }
      return sec;
    });
    const isFullAttempt = activeSections.length === allSections.length;
    return {
      sectionId: !isFullAttempt && activeSections.length === 1 ? activeSections[0]!.id : null,
      selectedParts: uniqueParts,
      activeSections,
      isFullAttempt,
    };
  }

  return {
    sectionId: null,
    selectedParts: allSections.map((_, i) => i),
    activeSections: allSections,
    isFullAttempt: true,
  };
}

/** Indexes of the sections an attempt covers, also for rows saved before `selectedParts`. */
export function selectedPartsOf(attempt: AttemptWithDetails): number[] {
  if (attempt.selectedParts.length > 0) return attempt.selectedParts;
  if (attempt.sectionId) return [Math.max(0, attempt.test.sections.findIndex((s) => s.id === attempt.sectionId))];
  return attempt.test.sections.map((_, i) => i);
}
