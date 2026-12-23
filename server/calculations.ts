import crypto from 'crypto';
import type {
  GradeRule,
  InstitutionSettings,
  MarkRecord,
  Subject,
} from '../src/types/campus.ts';

export function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export interface EvaluatedMark {
  total: number;
  maxTotal: number;
  percentage: number;
  grade: string;
  gradeLabel: string;
  gradePoints: number;
  passed: boolean;
  failReason: string | null;
}

export function evaluateSubjectMark(
  subject: Subject,
  internal: number,
  external: number,
  grades: GradeRule[],
  settings: InstitutionSettings
): EvaluatedMark {
  const total = roundTo(internal + external, 2);
  const maxTotal = subject.internal_max + subject.external_max;
  const percentage = maxTotal > 0 ? roundTo((total / maxTotal) * 100, 2) : 0;

  let componentPass = true;
  let failReason: string | null = null;

  if (settings.pass_percentage_formula === 'total_and_component_min') {
    if (internal < subject.pass_internal_min) {
      componentPass = false;
      failReason = `Internal below minimum (${internal}/${subject.pass_internal_min})`;
    } else if (external < subject.pass_external_min) {
      componentPass = false;
      failReason = `External below minimum (${external}/${subject.pass_external_min})`;
    } else if (total < subject.pass_total_min) {
      componentPass = false;
      failReason = `Total below minimum (${total}/${subject.pass_total_min})`;
    }
  } else if (total < subject.pass_total_min) {
    componentPass = false;
    failReason = `Total below minimum (${total}/${subject.pass_total_min})`;
  }

  const sortedGrades = [...grades].sort((a, b) => b.min_percentage - a.min_percentage);
  const failRule =
    sortedGrades.find((g) => !g.is_pass) ||
    ({ code: 'F', label: 'Fail', grade_points: 0, is_pass: false } as GradeRule);

  if (!componentPass) {
    return {
      total,
      maxTotal,
      percentage,
      grade: failRule.code,
      gradeLabel: failRule.label,
      gradePoints: failRule.grade_points,
      passed: false,
      failReason,
    };
  }

  const matched =
    sortedGrades.find((g) => percentage >= g.min_percentage && percentage <= g.max_percentage) ||
    sortedGrades.find((g) => percentage >= g.min_percentage) ||
    failRule;

  return {
    total,
    maxTotal,
    percentage,
    grade: matched.code,
    gradeLabel: matched.label,
    gradePoints: matched.grade_points,
    passed: matched.is_pass,
    failReason: matched.is_pass ? null : 'Below passing grade threshold',
  };
}

export function calculateSemesterSgpa(
  items: Array<{ subject: Subject; mark: MarkRecord }>,
  grades: GradeRule[],
  settings: InstitutionSettings
): {
  totalCredits: number;
  earnedCredits: number;
  sgpa: number;
  backlogCount: number;
  passStatus: 'PASS' | 'FAIL';
  percentage: number;
} {
  let totalCredits = 0;
  let earnedCredits = 0;
  let weightedPoints = 0;
  let backlogCount = 0;
  let sumMarks = 0;
  let sumMax = 0;

  for (const { subject, mark } of items) {
    const internal = mark.internal_marks ?? 0;
    const external = mark.external_marks ?? 0;
    const evalResult = evaluateSubjectMark(subject, internal, external, grades, settings);
    totalCredits += subject.credits;
    weightedPoints += subject.credits * evalResult.gradePoints;
    sumMarks += evalResult.total;
    sumMax += evalResult.maxTotal;
    if (evalResult.passed) {
      earnedCredits += subject.credits;
    } else {
      backlogCount += 1;
    }
  }

  const sgpa = totalCredits > 0 ? roundTo(weightedPoints / totalCredits, settings.sgpa_rounding_decimals) : 0;
  const percentage = sumMax > 0 ? roundTo((sumMarks / sumMax) * 100, 2) : 0;

  return {
    totalCredits,
    earnedCredits,
    sgpa,
    backlogCount,
    passStatus: backlogCount === 0 && items.length > 0 ? 'PASS' : 'FAIL',
    percentage,
  };
}

export function calculateCumulativeCgpa(
  semesters: Array<{ totalCredits: number; sgpa: number }>,
  decimals: number
): number {
  let totalCredits = 0;
  let weightedSgpa = 0;
  for (const sem of semesters) {
    if (sem.totalCredits > 0) {
      totalCredits += sem.totalCredits;
      weightedSgpa += sem.totalCredits * sem.sgpa;
    }
  }
  return totalCredits > 0 ? roundTo(weightedSgpa / totalCredits, decimals) : 0;
}

export function generateVerificationCode(
  prefix: string,
  semesterNumber: number,
  rollNumber: string,
  seedString: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${prefix}:${semesterNumber}:${rollNumber}:${seedString}`)
    .digest('hex')
    .slice(0, 6)
    .toUpperCase();
  return `${prefix}-S${semesterNumber}-${rollNumber}-${hash}`;
}
