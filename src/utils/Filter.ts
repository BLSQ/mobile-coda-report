import Entity from '../entity/Entity';
import Form from '../entity/Form';
import { timeStampToDate, toDays } from './DateFormatter';
import { orderBy } from 'lodash';

const PROGRAM_FIELDS = [
    '_programme',
    'programme',
    '_program',
    'program',
    '_display_programme',
    'new_programme',
];

// BSFP confirms its transfers to TSFP and OTP with `confirm_tsfp_referral`
// and `confirm_otp_referral` on its admission and followup forms (Child
// Under 5 and PBWG).
const BSFP_REFERRAL_FORMS = [
    'bsfp_child_visit',
    'bsfp_child_followup_visit',
    'bsfp_pbwg_visit',
    'bsfp_pbwg_followup_visit',
];

// The forms of the programs whose visit sets `_programme` to NONE when the
// beneficiary leaves the program (referral, cure, death...).
const LEAVING_FORMS_BY_PROGRAM: Record<string, string[]> = {
    BSFP: BSFP_REFERRAL_FORMS,
    NSEP: ['nsep_child_visit', 'nsep_child_followup_visit'],
};

// The programme a visit decides the beneficiary goes on with, '' when it
// doesn't decide it.
const nextProgramOf = (step: any): string =>
    step?.values?._programme || step?.values?.programme || '';

// The visit on which the beneficiary leaves BSFP or NSEP (e.g. confirming a
// referral, cured) only names the next programme (NONE), so it is only
// linked to its program through its form.
const isLeavingStepOf = (step: any, program: string) =>
    (LEAVING_FORMS_BY_PROGRAM[program] ?? []).includes(step?.formFormId) &&
    (nextProgramOf(step) === 'NONE' ||
        isChecked(step?.values?.confirm_tsfp_referral) ||
        isChecked(step?.values?.confirm_otp_referral));

const isStepLinkedToProgram = (step: any, program: string) =>
    PROGRAM_FIELDS.some(field => step?.values?.[field]?.includes(program)) ||
    isLeavingStepOf(step, program);

// Some forms (e.g. Bangladesh's BSFP-PBWG assistance forms) don't record
// which program they belong to at all — they can only be attributed to a
// program through their formFormId.
const isStepWithoutProgram = (step: any) =>
    PROGRAM_FIELDS.every(field => !step?.values?.[field]);

const stepsLinkedToProgram = (steps: Array<Form>, program: string) => {
    let orderedStepsByDate = orderBy(steps, ['createdAt'], ['asc']);
    return orderedStepsByDate.filter((step: any) =>
        isStepLinkedToProgram(step, program),
    );
};

// Next visit a visit planned. The date changed on the visit wins over the
// one planned before it; empty answers are skipped.
const NEXT_VISIT_DATE_FIELDS = [
    'new_next_visit__date__',
    'new_next_visit_date__date__',
    '_display_next_visit',
    'next_visit__date__',
    'next_visit_date__date__',
];

// Day (as timeStampToDate gives it) of the next visit, '' when none.
const nextVisitDateOf = (visit: any): string =>
    NEXT_VISIT_DATE_FIELDS.map(field =>
        timeStampToDate(visit?.values?.[field] || undefined),
    ).find(day => day !== '') ?? '';

// Days planned between two visits, 0 when the form doesn't give it.
const VISIT_INTERVAL_FIELDS = [
    'next_visit_days',
    'number_of_days__int__',
    'next_visit',
    'tsfp_next_visit',
    'TSFP_next_visit',
    'otp_next_visit',
    'OTP_next_visit',
];

const visitIntervalOf = (visit: any): number =>
    VISIT_INTERVAL_FIELDS.map(field => toDays(visit?.values?.[field])).find(
        days => days > 0,
    ) ?? 0;

// Days between two visits of a programme, for the forms that don't give
// them. Only TSFP and OTP plan visits at a set interval, so only their
// beneficiaries default; 0 for any other programme.
const programIntervalOf = (program: string | undefined): number =>
    program?.includes('OTP') ? 7 : program?.includes('TSFP') ? 14 : 0;

// The program a visit records, '' when none.
const programOf = (visit: any): string =>
    PROGRAM_FIELDS.map(field => visit?.values?.[field]).find(Boolean) ?? '';

// `days` after a day given by timeStampToDate (midnight UTC).
const addDays = (day: string, days: number) =>
    new Date(Date.parse(day) + days * 24 * 3600 * 1000).toISOString();

// The day of the visit due after the next one a visit planned (a
// beneficiary missing both defaults), '' when it planned none. Its interval
// is the one planned, or the programme's (by default the visit's own).
const secondVisitDateOf = (
    visit: any,
    program: string = programOf(visit),
): string => {
    const nextVisitDate = nextVisitDateOf(visit);
    return nextVisitDate === ''
        ? ''
        : addDays(
              nextVisitDate,
              visitIntervalOf(visit) || programIntervalOf(program),
          );
};

// Whether a day (as timeStampToDate gives it) is in the period.
const dayInPeriod = (startDate: Date, endDate: Date) => {
    const startPeriod = timeStampToDate(startDate?.toISOString());
    const endPeriod = timeStampToDate(endDate?.toISOString());
    return (day: string) => startPeriod <= day && day <= endPeriod;
};

// Keeps the visits of the period, and those planning the next visit or the
// one after it in the period (to find its absentees and defaulters). The
// visit planned last by the end of the period is kept too while the next
// visit it planned is due by then but not the one after it: the
// beneficiary may still be absent at the end of the period, even when the
// visit was missed in an earlier one.
const filterStepsInPeriod = (
    steps: Array<Form>,
    startDate: Date,
    endDate: Date,
) => {
    const inPeriod = dayInPeriod(startDate, endDate);
    const endPeriod = timeStampToDate(endDate?.toISOString());
    const ordered = orderBy(steps, ['createdAt'], ['asc']);
    const lastPlanned = ordered
        .filter(
            (step: any) =>
                timeStampToDate(step?.createdAt) <= endPeriod &&
                nextVisitDateOf(step) !== '',
        )
        .pop();
    const mayStillBeAbsent = (step: any) => {
        const secondVisitDate = secondVisitDateOf(step);
        return (
            step === lastPlanned &&
            nextVisitDateOf(step) <= endPeriod &&
            (secondVisitDate === '' || endPeriod < secondVisitDate)
        );
    };
    return ordered.filter(
        (step: any) =>
            [
                timeStampToDate(step?.createdAt),
                timeStampToDate(
                    step?.values?._visit_date || step?.values?.visit_date,
                ),
                nextVisitDateOf(step),
                secondVisitDateOf(step),
            ].some(inPeriod) || mayStillBeAbsent(step),
    );
};

const entitiesByStatus = (
    entities: Array<Entity>,
    fieldName: string,
    value: any,
) => {
    return entities.filter((entity: any) => entity[fieldName] === value);
};

// The entities with their visits matching `isMatching`, those without any left out.
const visitsDataMatching = (
    entities: Array<Entity>,
    isMatching: (visit: any) => boolean,
    criteria: string,
    value: any,
) => {
    return entities
        .map(row => {
            let visits = row.visits.filter(isMatching);
            return {
                ...row,
                visits: visits,
                criteria: criteria,
                value: value,
                visitsNumber: visits.length,
            };
        })
        .filter(row => row.visitsNumber > 0);
};

const visitsDataByStatus = (
    entities: Array<Entity>,
    fieldName: string,
    value: any,
) =>
    visitsDataMatching(
        entities,
        (visit: any) => visit?.values?.[fieldName] === value,
        fieldName,
        value,
    );

// The program a visit is filled in: `program` (or `discharge_program` on the
// visit leaving it), while `_programme`/`programme` give the next one.
const programLeftOf = (visit: any): string =>
    visit?.values?.program || visit?.values?.discharge_program || '';

// Whether the beneficiary leaves the program on a visit: it exits, or it
// moves to another programme or none. A visit not deciding the programme is
// taken at its word.
const leavesProgramOn = (visit: any) => {
    const next = nextProgramOf(visit);
    return (
        next === '' ||
        next === 'NONE' ||
        next !== (programLeftOf(visit) || next) ||
        isExitingVisit(visit?.values)
    );
};

// Visits on which the beneficiary is cured/recovered: flagged by
// cured__bool__, _cured or discharge_note__int__ (Child TSFP follow-up), and
// leaving the program on it. The forms compute _cured on visits she goes on
// with, and copy cured__bool__ onto the admission of a readmission.
const isCuredVisit = (visit: any) =>
    [
        visit?.values?.cured__bool__,
        visit?.values?._cured,
        visit?.values?.discharge_note__int__,
    ].some(isChecked) && leavesProgramOn(visit);

// Cured in `program` when given: on a visit of it, not of the one the
// beneficiary is cured into (e.g. a TSFP child moving to BSFP).
const isCuredIn = (visit: any, program?: string) =>
    isCuredVisit(visit) &&
    (!program ||
        (isStepLinkedToProgram(visit, program) &&
            [program, ''].includes(programLeftOf(visit))));

const visitsDataCured = (entities: Array<Entity>, program?: string) =>
    visitsDataMatching(
        entities,
        (visit: any) => isCuredIn(visit, program),
        'cured__bool__',
        true,
    );

// The exit of a PBWG woman whose child is no longer alive (see
// isChildDeathExit).
const CHILD_DEATH_EXIT = 'exited_child_death';

// The same reason is written in several ways by the forms (e.g.
// 'transferred_out', 'transferredout' or 'Transferred out'): they are compared
// lowercase, letters only, and the other names of a reason are aliases.
const EXIT_REASON_ALIASES: Record<string, string> = {
    dismissedduetocheating: 'dismissalduetocheating',
    dismissal: 'dismissalduetocheating',
    voluntary: 'voluntarywithdrawal',
    exitedchilddeath: CHILD_DEATH_EXIT,
};

const normalizedExitReason = (reason: any): string => {
    const key = String(reason ?? '')
        .toLowerCase()
        .replace(/[^a-z]/g, '');
    return EXIT_REASON_ALIASES[key] ?? key;
};

// A visit on which the beneficiary leaves the program (PBWG forms).
const isExitingVisit = (values: any) =>
    isChecked(values?._new_is_exiting) ||
    values?.continuing_at_facility === 'no';

// The fields giving why the beneficiary doesn't continue: most forms write
const EXIT_REASON_FIELDS = ['reason_not_continue', 'reasons_not_continuing'];

// The PBWG forms (admission 90, follow ups 84, 85 and 105) record the woman's
// status in `_new_pbwg_status`: 'pregnant', 'breastfeeding', 'exited_other',
// or 'exited_child_death' when her child is no longer alive. She then leaves
// the program without being asked why. Submissions made before the forms
// recorded it are read with the forms' own rule: `child_alive` is 'no' (or
// '0' on 105), a question they only ask a woman who isn't pregnant.
const isChildDeathExit = (values: any) =>
    values?._new_pbwg_status
        ? values._new_pbwg_status === CHILD_DEATH_EXIT
        : ['no', '0'].includes(values?.child_alive);

// Why the beneficiary doesn't continue in the program at a visit (e.g.
// 'death', 'transferredout', 'other', CHILD_DEATH_EXIT), '' when she/he
// continues.
// One of EXIT_REASON_FIELDS gives it, or `_cal_reasons_for_not_continuing` on
// the PBWG forms: the label of `reason_for_not_continuing`, which is 'Other'
// even when the woman continues, so only read on a visit she leaves the program.
const exitReasonOf = (values: any): string => {
    if (isChildDeathExit(values)) {
        return CHILD_DEATH_EXIT;
    }
    const reason = EXIT_REASON_FIELDS.map(field => values?.[field]).find(
        Boolean,
    );
    if (reason) {
        return normalizedExitReason(reason);
    }
    if (values?._cal_reasons_for_not_continuing && isExitingVisit(values)) {
        return normalizedExitReason(values._cal_reasons_for_not_continuing);
    }
    return '';
};

// The entities with their visits not continuing in the program for `reason`.
const visitsDataByExitReason = (entities: Array<Entity>, reason: string) =>
    visitsDataMatching(
        entities,
        (visit: any) =>
            exitReasonOf(visit?.values) === normalizedExitReason(reason),
        'reason_not_continue',
        reason,
    );

// The entities with their visits not continuing in the program for any
// reason but death (an exit of its own).
const visitsDataNotContinuing = (entities: Array<Entity>) =>
    visitsDataMatching(
        entities,
        (visit: any) => !['', 'death'].includes(exitReasonOf(visit?.values)),
        'reason_not_continue',
        'not_continuing',
    );

const visitsDataByValuesList = (
    entities: Array<any>,
    fieldName: any,
    fieldValues: Array<string>,
) => {
    return fieldValues.map(value => {
        const entitiesWithVisitByStatus = visitsDataByStatus(
            entities,
            fieldName,
            value,
        );
        return entitiesWithVisitByStatus;
    });
};
const isChecked = (value: any) =>
    value === '1' || value === 1 || value === true || value === 'true';

export {
    BSFP_REFERRAL_FORMS,
    stepsLinkedToProgram,
    isStepLinkedToProgram,
    isStepWithoutProgram,
    filterStepsInPeriod,
    dayInPeriod,
    visitsDataByStatus,
    visitsDataCured,
    isCuredVisit,
    exitReasonOf,
    isChildDeathExit,
    CHILD_DEATH_EXIT,
    visitsDataByExitReason,
    visitsDataNotContinuing,
    entitiesByStatus,
    visitsDataByValuesList,
    isChecked,
    toDays,
    nextVisitDateOf,
    visitIntervalOf,
    programIntervalOf,
    secondVisitDateOf,
    addDays,
};
