import { sumByAge, sumByAgeOnField, groupBy, getBeneficiaryAge } from './Array';
import {
    visitsDataByValuesList,
    visitsDataByStatus,
    visitsDataCured,
    visitsDataByExitReason,
    visitsDataNotContinuing,
    exitReasonOf,
    isChildDeathExit,
    isChecked,
    stepsLinkedToProgram,
    isStepLinkedToProgram,
    dayInPeriod,
} from './Filter';
import {
    filterDataOnProgram,
    followUpData,
    visitsLinkedToForms,
    defaulterCases,
    visitDayOf,
    visitsDoneInPeriod,
    anthropometricForms,
    ABSENT,
    DEFAULTER,
    isReferredToSc,
    isTransferredToTsfp,
    isTransferredToOtp,
    hasFailedToGainWeight,
    assistanceGiven,
} from './DataFilter';
import { suppliesGiven, suppliesByVisit } from './Ration';
import { keyBy } from 'lodash';
import {
    timeStampToDate,
    timeStampToDateString,
    removeTime,
} from './DateFormatter';
import { countryConfig, MedicalRow, MedicalSection } from '../config/country';
import {
    admissionTypeOf,
    admissionCriteriaOf,
} from '../config/country/admission';

const pbwgMedicalStatusByCategory: any = {
    Malaria: ['positive', 'negative'],
    HIV: ['positive', 'negative', 'exposed', 'unknown'],
    Fever: ['yes', 'no'],
    'Breastfeeding problems': ['yes', 'no'],
    'Referred for treatment': ['yes', 'no'],
};
// The fields a visit records a woman's physiology status in, as a status
// (e.g. physiological_status on the PBWG anthropometric follow up) or as
// whether she is pregnant. The follow up's is_pregnant is a copy of her
// profile's, so its are_you_pregnant comes first.
const PHYSIOLOGY_FIELDS = [
    'physiological_status',
    'status_of_woman',
    'are_you_pregnant',
    '_new_is_pregnant',
    'pregnant',
    'is_pregnant',
];
const PHYSIOLOGY_BY_ANSWER: Record<string, string> = {
    pregnant: 'pregnant',
    breastfeeding: 'breastfeeding',
    yes: 'pregnant',
    no: 'breastfeeding',
};

// The physiology status the latest of `visits` recording one gives, with that
// visit.
const latestPhysiologyOf = (visits: Array<any>) => {
    for (const visit of [...visits].reverse()) {
        const status = PHYSIOLOGY_FIELDS.map(
            field => PHYSIOLOGY_BY_ANSWER[visit.values?.[field]],
        ).find(Boolean);
        if (status) {
            return { status, visit };
        }
    }
    return undefined;
};

// A woman's physiology status (pregnant or breastfeeding) is the one her
// latest visit records: of the period, or by its end when given (a woman
// listed for a visit planned in the period may have none in it). Else her
// profile's, which isn't enough: the app doesn't refresh the copy the
// report reads when a visit changes it, and a woman giving birth would be
// counted as breastfeeding back to her admission.
// The visit on which she leaves because her child is no longer alive says
// she isn't pregnant any more, though she may never have breastfed: she keeps
// the status she had before it. Pregnant when her pregnancy ended with a
// child not alive, breastfeeding when her child died after it was born.
const physiologyStatusOf = (
    entity: any,
    endDate?: Date,
): string | undefined => {
    const visits = endDate
        ? (entity.allVisits ?? entity.visits ?? []).filter((visit: any) =>
              dayInPeriod(new Date(0), endDate)(visitDayOf(visit)),
          )
        : [...(entity.visits ?? [])];
    const last = visits[visits.length - 1];
    if (last && isChildDeathExit(last.values)) {
        // Her visits before it, also those before the period.
        const before = latestPhysiologyOf(
            (entity.allVisits ?? entity.visits ?? []).filter(
                (visit: any) =>
                    new Date(visit.createdAt) < new Date(last.createdAt) &&
                    !isChildDeathExit(visit.values),
            ),
        );
        if (before) {
            return before.status;
        }
    }
    const latest = latestPhysiologyOf(visits);
    return latest?.status ?? entity.profile?.values?.physiology_status;
};

// By default a woman's physiology status is physiologyStatusOf and her age
// the one of her profile; a report can read them elsewhere (e.g. IYCF,
// from the form).
const admissionPBWGByStatus = (
    entities: Array<any>,
    status: string,
    key: string,
    physiologyOf: (entity: any) => string | undefined = physiologyStatusOf,
    ageOf: (entity: any) => number | undefined = getBeneficiaryAge,
) => {
    let pregnant = entities?.filter(
        (entity: any) => physiologyOf(entity) === 'pregnant',
    );
    let lactating = entities?.filter(
        (entity: any) => physiologyOf(entity) === 'breastfeeding',
    );

    const count = (group: Array<any>, ageCheck: (age: number) => boolean) =>
        ['Total Follow up', 'Follow Ups'].includes(status)
            ? sumByAgeOnField(group, ageCheck, 'visitsNumber', ageOf)
            : sumByAge(group, ageCheck, ageOf);

    const byPhysiology = (ageCheck: (age: number) => boolean) => [
        count(pregnant, ageCheck),
        count(lactating, ageCheck),
    ];
    return {
        key: key !== 'undefined' ? key : '',
        status: status,
        under19: byPhysiology(age => age <= 19),
        over19: byPhysiology(age => age > 19),
    };
};

// Whether the program's Child Under 5 tables have a 0-5 months column.
const hasUnder6Column = (program?: string) =>
    program != null && (countryConfig.under6Column?.(program) ?? false);

const admissionByStatus = (
    entityType: string,
    entities: Array<any>,
    status: string,
    key: string,
    program?: string,
) => {
    if (entityType === 'Child Under 5') {
        return admissionChildUnder5ByStatus(
            entities,
            status,
            key,
            hasUnder6Column(program),
        );
    } else {
        if (entityType === 'PBWG') {
            return admissionPBWGByStatus(entities, status, key);
        }
    }
};

const admissionChildUnder5ByStatus = (
    entities: Array<any>,
    status: string,
    key: string,
    withUnder6: boolean = false,
) => {
    let boys = entities?.filter((entity: any) =>
        ['Male', 'M'].includes(
            entity.profile?.values?.gender ?? entity.profile?.values?._gender,
        ),
    );

    let girls = entities?.filter((entity: any) =>
        ['Female', 'F'].includes(
            entity.profile?.values?.gender ?? entity.profile?.values?._gender,
        ),
    );

    // Follow ups count visits, every other status counts children.
    const count = (group: Array<any>, ageCheck: (age: number) => boolean) =>
        ['Total Follow up', 'Follow Ups'].includes(status)
            ? sumByAgeOnField(group, ageCheck, 'visitsNumber')
            : sumByAge(group, ageCheck);
    const byGender = (ageCheck: (age: number) => boolean) => [
        count(boys, ageCheck),
        count(girls, ageCheck),
    ];

    return {
        key: key !== 'undefined' ? key : '',
        status: status,
        ...(withUnder6 && { under6: byGender(age => age < 6) }),
        between6And23: byGender(
            withUnder6 ? age => age >= 6 && age <= 23 : age => age <= 23,
        ),
        between24And59: byGender(age => age > 23),
    };
};

const sumDataWithCommonKeys = (
    rows: any[],
    mainStatus: string,
    reportCategory: string,
) => {
    let data = rows.filter(row => row !== undefined);

    if (reportCategory && reportCategory === 'PBWG') {
        let under19 = [0, 0];
        let over19 = [0, 0];
        data.forEach((row: any) => {
            under19 = [
                under19[0] + row['under19'][0],
                under19[1] + row['under19'][1],
            ];
            over19 = [
                over19[0] + row['over19'][0],
                over19[1] + row['over19'][1],
            ];
        });
        return {
            key: '',
            status: mainStatus,
            under19: under19,
            over19: over19,
        };
    } else {
        const sumOf = (field: string) =>
            data.reduce(
                ([boys, girls], row: any) => [
                    boys + (row[field]?.[0] ?? 0),
                    girls + (row[field]?.[1] ?? 0),
                ],
                [0, 0],
            );
        return {
            key: '',
            status: mainStatus,
            ...(data.some(row => row.under6) && { under6: sumOf('under6') }),
            between6And23: sumOf('between6And23'),
            between24And59: sumOf('between24And59'),
        };
    }
};

const pbwgMedicalDataReport = (
    entities: Array<any>,
    program: string,
    startDate: Date,
    endDate: Date,
) => {
    let initialData = filterDataOnProgram(
        entities,
        program,
        startDate,
        endDate,
    );
    let rows = followUpData(initialData, program, 'medicals', 'PBWG');
    let malariaStatus = visitsDataByValuesList(rows, 'malaria_result', [
        'positive',
        'negative',
    ]);
    let groupMalariaDataByMedicalTypes = groupBy(
        malariaStatus.flat(),
        (visit: any) => visit?.value,
    );

    let hivStatus = visitsDataByValuesList(rows, 'hiv_status', [
        'positive',
        'negative',
        'exposed',
        'unknown',
    ]);

    let groupHIVDataByMedicalTypes = groupBy(
        hivStatus.flat(),
        (visit: any) => visit?.value,
    );

    let fever = visitsDataByValuesList(rows, 'fever', ['yes', 'no']);
    let groupFeverDataByMedicalTypes = groupBy(
        fever.flat(),
        (visit: any) => visit?.value,
    );

    let breastfeedingProblems = visitsDataByValuesList(
        rows,
        'breastfeeding_problems',
        ['yes', 'no'],
    );
    let groupbreastfeedingProblems = groupBy(
        breastfeedingProblems.flat(),
        (visit: any) => visit?.value,
    );
    let breastfeedingTreatment = visitsDataByValuesList(
        rows,
        'breastfeeding_treatment',
        ['yes', 'no'],
    );
    let groupBreastFeedingTreatment = groupBy(
        breastfeedingTreatment.flat(),
        (visit: any) => visit?.value,
    );

    return {
        Malaria: groupMalariaDataByMedicalTypes,
        HIV: groupHIVDataByMedicalTypes,
        Fever: groupFeverDataByMedicalTypes,
        'Breastfeeding problems': groupbreastfeedingProblems,
        'Referred for treatment': groupBreastFeedingTreatment,
    };
};

// The entities with the visits matching a medical row, dropping the ones
// with none.
const entitiesMatching = (entities: Array<any>, row: MedicalRow) =>
    entities
        .map(entity => {
            const age = getBeneficiaryAge(entity);
            const visits = entity.visits.filter((visit: any) =>
                row.match(visit?.values, age),
            );
            return { ...entity, visits, visitsNumber: visits.length };
        })
        .filter(entity => entity.visitsNumber > 0);

// A row with splitBy becomes one row per text typed in that field, sorted;
// visits with no text stay under the row's own label.
const splitByText = (row: MedicalRow, entities: Array<any>) => {
    const splitBy = row.splitBy;
    if (!splitBy) {
        return [{ label: row.label, entities }];
    }
    const byText: Record<string, Array<any>> = {};
    entities.forEach(entity => {
        const visitsByText = groupBy(
            entity.visits,
            (visit: any) => visit?.values?.[splitBy]?.trim() || row.label,
        );
        Object.entries(visitsByText).forEach(([text, visits]) => {
            (byText[text] ||= []).push({
                ...entity,
                visits,
                visitsNumber: visits.length,
            });
        });
    });
    const texts = Object.keys(byText).sort();
    return texts.length > 0
        ? texts.map(text => ({ label: text, entities: byText[text] }))
        : [{ label: row.label, entities: [] }];
};

// Splits the beneficiaries of a report row into its columns, e.g.
// admissionChildUnder5ByStatus (age and gender) or admissionPBWGByStatus
// (age and physiology status).
type RowCounter = (entities: Array<any>, status: string, label: string) => any;

const childUnder5Counter =
    (withUnder6: boolean): RowCounter =>
    (entities, status, label) =>
        admissionChildUnder5ByStatus(entities, status, label, withUnder6);

// The tables of a sectioned report (medical, IYCF): each row counts the
// beneficiaries with a visit matching it. In a "Follow Ups" section, the
// matching visits are counted instead.
const sectionsReport = (
    entities: Array<any>,
    sections: MedicalSection[],
    countRow: RowCounter,
) =>
    sections.map(section => ({
        category: section.title,
        rows: section.rows
            .flatMap(row => splitByText(row, entitiesMatching(entities, row)))
            .map(({ label, entities }) => ({
                ...countRow(entities, section.title, label),
                label,
            })),
    }));

const childrenUnder5MedicalReport = (
    entities: Array<any>,
    program: string,
    startDate: Date,
    endDate: Date,
) => {
    let initialData = filterDataOnProgram(
        entities,
        program,
        startDate,
        endDate,
    );
    let rows = followUpData(initialData, program, 'medicals', 'Child Under 5');
    return sectionsReport(
        rows,
        countryConfig.childUnder5MedicalSections,
        childUnder5Counter(hasUnder6Column(program)),
    );
};

const medicalReports = (
    entities: Array<any>,
    program: string,
    startDate: Date,
    endDate: Date,
    reportCategory: string,
) => {
    if (reportCategory !== 'PBWG') {
        return childrenUnder5MedicalReport(
            entities,
            program,
            startDate,
            endDate,
        );
    }
    let rows: any = pbwgMedicalDataReport(
        entities,
        program,
        startDate,
        endDate,
    );
    return Object.keys(pbwgMedicalStatusByCategory).map((category: string) => ({
        category: category,
        rows: pbwgMedicalStatusByCategory[category].map((subCategory: string) =>
            admissionPBWGByStatus(
                rows[category] && rows[category][subCategory],
                category,
                subCategory,
            ),
        ),
    }));
};

// The beneficiary's admission visit to the program, wherever it is from the
// period: the latest one up to the end of the period, so a readmission in
// the period wins over the first admission and a period with only
// follow-ups still gets it (e.g. BSFP PBWG, whose registration has no
// admission type); else the first one after the period. The follow-up forms
// copy the admission type (e.g. Bangladesh's Child TSFP follow up): only a
// visit changing it readmits, the copies would give the follow-up's weight.
// `programVisits`: all the beneficiary's visits linked to the program.
const admissionVisitOf = (programVisits: Array<any>, endDate: Date) => {
    const endPeriod = timeStampToDate(endDate.toISOString());
    const admissions = programVisits
        .filter((visit: any) => admissionTypeOf(visit?.values))
        .filter(
            (visit: any, index: number, visits: any[]) =>
                index === 0 ||
                admissionTypeOf(visit.values) !==
                    admissionTypeOf(visits[index - 1].values),
        );
    const untilEnd = admissions.filter(
        (visit: any) => timeStampToDate(visit?.createdAt) <= endPeriod,
    );
    return untilEnd[untilEnd.length - 1] ?? admissions[0];
};

// The visit measuring the beneficiary at the admission: the registration or
// assistance forms admitting it don't, its first anthropometric visit from
// the admission day on does.
const admissionMeasureOf = (programVisits: Array<any>, admissionVisit: any) =>
    admissionVisit &&
    (programVisits.find(
        (visit: any) =>
            anthropometricForms().includes(visit.formFormId) &&
            timeStampToDate(visit.createdAt) >=
                timeStampToDate(admissionVisit.createdAt),
    ) ??
        admissionVisit);

// The criteria of the admission, as the main report reads it: some forms
// bake it into the admission type (e.g. Bangladesh's new_case_MUAC).
const admissionCriteriaOfVisit = (
    visit: any,
    beneficiaryType: string,
    program: string,
) =>
    (visit &&
        countryConfig.matchAdmissionType(
            visit.values,
            admissionTypeOf(visit.values),
            beneficiaryType,
            program,
        )?.criteria) ||
    admissionCriteriaOf(visit?.values);

// MUAC measured on a visit: the child's, or the woman's on the PBWG
// admission (mother_muac) and follow-up (mothers_muac) forms.
const muacOf = (visit: any) =>
    visit?.values?.muac ??
    visit?.values?.mothers_muac ??
    visit?.values?.mother_muac;

const eRegister = (
    entities: Array<any>,
    program: string,
    startDate: Date,
    endDate: Date,
    entityType: string,
) => {
    let initialData = filterDataOnProgram(
        entities,
        program,
        startDate,
        endDate,
    );
    let defaulters = followUpData(entities, program, 'defaulters', entityType);

    const missedVisits = keyBy(
        defaulterCases(defaulters, startDate, endDate, program),
        'id',
    );
    const missedVisitOf = (id: string, counter: number) =>
        missedVisits[id]?.counter === counter ? missedVisits[id] : undefined;
    const deaths = visitsDataByExitReason(entities, 'death');
    const notContinuing = visitsDataNotContinuing(entities);
    const nonRespondents = visitsDataByStatus(
        entities,
        'non_respondent__int__',
        1,
    );
    // Cured on a visit done in the period (not one only planning a visit in
    // it), exited on its day.
    const visits = visitsDoneInPeriod(initialData, startDate, endDate);
    const cured = visitsDataCured(visits, program).map(entity => ({
        ...entity,
        exitDate: visitDayOf(entity.visits[0]),
    }));

    // The assistance visits of the period, as counted in the main report's
    // Ration table.
    const assistancesById = keyBy(
        assistanceGiven(
            entities,
            program,
            startDate,
            endDate,
            'rationGiven',
            entityType,
        ),
        'id',
    );

    let beneficiaries = initialData.map(entity => {
        let discharges: any = {
            cured: cured.find(
                (current_entity: any) => current_entity.id === entity.id,
            ),
            non_respondent: nonRespondents.find(
                (current_entity: any) => current_entity.id === entity.id,
            ),
            defaulters: missedVisitOf(entity.id, DEFAULTER),
            absentees: missedVisitOf(entity.id, ABSENT),
            death: deaths.find(
                (current_entity: any) => current_entity.id === entity.id,
            ),
        };
        // TSFP and OTP transfer to each other: the transfer visit is the exit.
        const transferVisit = (key: string) => {
            const visit = (entity?.visits ?? []).find((visit: any) =>
                isChecked(visit?.values?.[`_${key}`]),
            );
            return (
                visit && {
                    exitDate: visit?.values?._visit_date ?? visit?.createdAt,
                    exitWeight:
                        visit?.values?.weight_kgs ??
                        visit?.values?.previous_weight_kgs__decimal__,
                }
            );
        };
        if (program?.includes('TSFP')) {
            discharges.transfer_to_otp = transferVisit('transfer_to_otp');
        }
        if (program?.includes('OTP')) {
            discharges.transfer_to_tsfp = transferVisit('transfer_to_tsfp');
        }
        // Not continuing in the program (e.g. transferred out, other): the
        // reason of the last such visit is the exit.
        const leaving = notContinuing.find(
            (current_entity: any) => current_entity.id === entity.id,
        );
        const leavingVisit = leaving?.visits[leaving.visits.length - 1];
        const notContinuingReason = exitReasonOf(leavingVisit?.values);
        if (notContinuingReason) {
            discharges[notContinuingReason] = {
                exitDate:
                    leavingVisit?.values?._visit_date ??
                    leavingVisit?.values?.visit_date ??
                    leavingVisit?.createdAt,
            };
        }
        const exitType = discharges.death
            ? 'death'
            : discharges.cured
            ? 'cured'
            : discharges.transfer_to_otp
            ? 'transfer_to_otp'
            : discharges.transfer_to_tsfp
            ? 'transfer_to_tsfp'
            : notContinuingReason
            ? notContinuingReason
            : discharges.non_respondent
            ? 'non_respondent'
            : discharges.defaulters
            ? 'defaulters'
            : discharges.absentees
            ? 'absentees'
            : '';
        // Read before `visits` is narrowed to the anthropometric forms below:
        // the SC referral is confirmed on the medical form.
        const referralToSc = isReferredToSc(entity);
        const transferToOtp = isTransferredToOtp(entity, program);
        const transferToTsfp = isTransferredToTsfp(entity, program);
        const failureToGainWeight = hasFailedToGainWeight(entity);
        // Every visit, not only the period's: the admission is usually
        // before the period.
        const programVisits = stepsLinkedToProgram(
            entity.allVisits ?? [],
            program,
        );
        const admissionVisit = admissionVisitOf(programVisits, endDate);
        // The admission columns are read off the admission visit, else off
        // the registration when it is the program's: the visits of the
        // period have no admission type when the admission visit has none.
        const admission =
            admissionVisit ??
            (isStepLinkedToProgram(entity?.profile, program)
                ? entity.profile
                : undefined);
        const visits = visitsLinkedToForms(
            startDate,
            endDate,
            entity?.visits,
            anthropometricForms(),
            program,
        );
        // Without an admission visit, the first visit of the period.
        const admissionMeasure =
            admissionMeasureOf(programVisits, admissionVisit) ?? visits[0];
        const assistanceVisits = assistancesById[entity.id]?.visits ?? [];
        const visitSupplies = suppliesByVisit(visits, assistanceVisits);
        const exit = discharges[exitType];
        let exitDate = '';
        if (exit) {
            exitDate = timeStampToDateString(
                exit.exitDate ||
                    exit.createdAt ||
                    visits[visits.length - 1]?.values?._visit_date ||
                    visits[visits.length - 1]?.values?.visit_date,
            );
        }

        let lengthOfStay = 0;

        if (exitDate) {
            const duration =
                removeTime(new Date(exitDate)).getTime() -
                removeTime(entity?.profile?.createdAt).getTime();
            lengthOfStay = Math.round(duration / (1000 * 3600 * 24));
        }
        const { path_address, current_ou_name, org_unit_name, facility_name } =
            entity?.profile?.values ?? {};
        return {
            ...entity,
            firstName: entity?.profile?.values?.first_name,
            lastName: entity?.profile?.values?.last_name,
            middleName: entity?.profile?.values?.middle_name,
            gender: entity?.profile?.values?._gender,
            age: getBeneficiaryAge(entity),
            admission_date: timeStampToDateString(
                entity?.profile?.values?.registration_date,
            ),
            birth_date: timeStampToDateString(
                entity?.profile?.values?.actual_birthday__date__,
            ),
            address:
                path_address ??
                current_ou_name ??
                org_unit_name ??
                facility_name ??
                entity?.profile?.orgUnitName,
            visits: visits.map((visit: any, index: number) => ({
                ...visit,
                supplies: visitSupplies[index],
            })),
            // The admission columns are read off the admission visit, even
            // outside the period, then off the first visit of the period.
            admissionVisit: admissionVisit,
            weight:
                admissionMeasure?.values?.previous_weight_kgs__decimal__ ||
                admissionMeasure?.values?.weight_kgs,
            muac: muacOf(visits[0]),
            whzScore: admissionMeasure?.values?._whz_score,
            admissionType: admissionTypeOf(admission?.values),
            admissionChoice: admissionCriteriaOfVisit(
                admission,
                entity?.entityTypeName,
                program,
            ),
            visit_number: visits.length,
            oedemaStatus:
                visits[0]?.values?.oedema_severity === '1'
                    ? '+'
                    : visits[0]?.values?.oedema_severity === '2'
                    ? '++'
                    : visits[0]?.values?.oedema_severity === '3'
                    ? '+++'
                    : '',
            referralToSc: referralToSc,
            transferToOtp: transferToOtp,
            transferToTsfp: transferToTsfp,
            failureToGainWeight: failureToGainWeight,
            exit_type: exitType,
            exit: exit,
            // The exits that don't give a weight (cured, death...) leave
            // with the one measured on the last visit.
            exitWeight:
                exit?.exitWeight ??
                (exitType !== ''
                    ? visits[visits.length - 1]?.values?.weight_kgs ??
                      visits[visits.length - 1]?.values
                          ?.previous_weight_kgs__decimal__
                    : undefined),
            exitDate: exitDate,
            lengthOfStay: lengthOfStay,
            supplies: suppliesGiven(assistanceVisits),
            exitMuac:
                exitType !== '' &&
                (muacOf(visits[visits.length - 1]) ??
                    visits[visits.length - 1]?.values?.previous_muac ??
                    visits[visits.length - 1]?.values
                        ?.previous_oedema_status__int__),
        };
    });
    return beneficiaries;
};

export {
    muacOf,
    admissionChildUnder5ByStatus,
    admissionPBWGByStatus,
    admissionByStatus,
    physiologyStatusOf,
    sumDataWithCommonKeys,
    childrenUnder5MedicalReport,
    sectionsReport,
    childUnder5Counter,
    pbwgMedicalDataReport,
    pbwgMedicalStatusByCategory,
    medicalReports,
    eRegister,
};
