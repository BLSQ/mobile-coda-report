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

// The BSFP visit confirming a referral sets `_programme` to NONE (the
// beneficiary leaves BSFP), so it is only linked to BSFP through its form.
const isBsfpReferralStep = (step: any) =>
    BSFP_REFERRAL_FORMS.includes(step?.formFormId) &&
    (isChecked(step?.values?.confirm_tsfp_referral) ||
        isChecked(step?.values?.confirm_otp_referral));

const isStepLinkedToProgram = (step: any, program: string) =>
    PROGRAM_FIELDS.some(field => step?.values?.[field]?.includes(program)) ||
    (program === 'BSFP' && isBsfpReferralStep(step));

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

// Visits on which the beneficiary is cured/recovered: cured__bool__ set to
// true, or _cured set to "1" by the forms recording it that way.
const isCuredVisit = (visit: any) =>
    visit?.values?.cured__bool__ === true || `${visit?.values?._cured}` === '1';

const visitsDataCured = (entities: Array<Entity>) =>
    visitsDataMatching(entities, isCuredVisit, 'cured__bool__', true);

// The same reason is written in several ways by the forms (e.g.
// 'transferred_out', 'transferredout' or 'Transferred out'): they are compared
// lowercase, letters only, and the other names of a reason are aliases.
const EXIT_REASON_ALIASES: Record<string, string> = {
    dismissedduetocheating: 'dismissalduetocheating',
    dismissal: 'dismissalduetocheating',
    voluntary: 'voluntarywithdrawal',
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

// Why the beneficiary doesn't continue in the program at a visit (e.g.
// 'death', 'transferredout', 'other'), '' when she/he continues.
// `reason_not_continue` gives it, or `_cal_reasons_for_not_continuing` on the
// PBWG forms: the label of `reason_for_not_continuing`, which is 'Other' even
// when the woman continues, so only read on a visit she leaves the program.
const exitReasonOf = (values: any): string => {
    if (values?.reason_not_continue) {
        return normalizedExitReason(values.reason_not_continue);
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
    exitReasonOf,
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
