import Entity from '../entity/Entity';
import {
    BSFP_REFERRAL_FORMS,
    stepsLinkedToProgram,
    isStepLinkedToProgram,
    isStepWithoutProgram,
    filterStepsInPeriod,
    dayInPeriod,
    entitiesByStatus,
    visitsDataByStatus,
    isCuredVisit,
    visitsDataByExitReason,
    exitReasonOf,
    isChecked,
    nextVisitDateOf,
    programIntervalOf,
    secondVisitDateOf,
} from './Filter';
import { timeStampToDate } from './DateFormatter';
import { keyBy, orderBy, uniqBy } from 'lodash';
import {
    admissionChildUnder5ByStatus,
    sumDataWithCommonKeys,
    eRegister,
    admissionByStatus,
} from './DataByCategory';
import { groupBy } from './Array';
import { otherRationOf, givesRation, rationsOf } from './Ration';
import { countryConfig } from '../config/country';
import { admissionTypeOf } from '../config/country/admission';

const entitiesWithVisits = (
    entities: Array<Entity>,
    startDate: Date,
    endDate: Date,
) => {
    // Every visit is kept besides: a visit before the period can show a
    // beneficiary came back after a missed visit (see defaulterCases).
    return entities.map(entity => ({
        ...entity,
        visits: filterStepsInPeriod(entity.visits, startDate, endDate),
        allVisits: entity.allVisits ?? entity.visits,
    }));
};

const filterDataOnProgram = (
    entities: Array<Entity>,
    program: string,
    startDate: Date,
    endDate: Date,
) => {
    let rows = entities.map(entity => {
        let visits = orderBy(entity.visits, ['createdAt'], ['asc']);
        let visitsInPeriod = filterStepsInPeriod(visits, startDate, endDate);
        let visitsLinkedToProgram = stepsLinkedToProgram(
            visitsInPeriod,
            program,
        );

        return {
            ...entity,
            visits: visitsLinkedToProgram,
            allVisits: entity.allVisits ?? entity.visits,
            visitLinkedToProgram:
                visitsLinkedToProgram && visitsLinkedToProgram[0],
            program: program,
        };
    });
    let dataLinkedToProgram = rows.filter(
        row => row.visitLinkedToProgram !== undefined,
    );
    return dataLinkedToProgram;
};

const categoryWithData = (
    entities: Array<Entity>,
    program: string,
    category: string,
    startDate: Date,
    endDate: Date,
    entityType: string,
    admissionTypesByCategoryOverride?: Record<string, string[]>,
) => {
    let mainData: any = [];
    let admissionTypes = null;
    if (admissionTypesByCategoryOverride) {
        admissionTypes = admissionTypesByCategoryOverride[category];
    } else if (entityType === 'Child Under 5') {
        admissionTypes = countryConfig.admissionTypesByCategory[category];
    } else {
        if (entityType === 'PBWG')
            admissionTypes =
                countryConfig.pbwgAdmissionTypesByCategory[category];
    }
    switch (category) {
        case 'Follow Ups':
            // Counts the beneficiaries, not their visits.
            let followUps = admissionByStatus(
                entityType,
                followedUpBeneficiaries(
                    entities,
                    program,
                    entityType,
                    startDate,
                    endDate,
                ),
                'Followed up beneficiaries',
                'Total Follow up',
                program,
            );
            mainData[category] = [followUps];
            break;

        case 'New admissions':
            let newAdmissions = followUpData(
                visitsDoneInPeriod(entities, startDate, endDate),
                program,
                'admission',
                entityType,
            );
            mainData[category] = subMainCategoryData(
                program,
                category,
                newAdmissions,
                admissionTypes,
                entityType,
            );
            break;

        case 'Old cases':
            let oldCases = followUpData(
                visitsDoneInPeriod(entities, startDate, endDate),
                program,
                'oldCase',
                entityType,
            );
            mainData[category] = subMainCategoryData(
                program,
                category,
                oldCases,
                admissionTypes,
                entityType,
            );
            break;

        case 'Discharges':
            // Read off the E-Register exit so the main report counts the same
            // cured/absentees/defaulters as the E-Register and the Follow-up
            // report: only beneficiaries of this program in the period (TSFP
            // and OTP share the same forms), and only when no other exit
            // (death, transfer...) wins.
            const registers = eRegister(entities,program,startDate,endDate,entityType);
            const exitsOfType = (exitType: string) =>
                registers
                    .filter((entity: any) => entity?.exit_type === exitType)
                    .map((entity: any) => entity?.exit);
            const cured = exitsOfType('cured');
            if (entityType === 'PBWG' && program === 'BSFP') {
                // BSFP-PBWG's discharges use a dedicated field/vocabulary,
                // distinct from every other program's cured/death/
                // defaulter/non_respondent shape above — rendered via
                // BsfpPbwgDischargeSummary, not the generic Summary().
                const rowsByValue = (rows: Array<[string, string]>) =>
                    rows.map(([reason, label]) =>
                        admissionByStatus(
                            entityType,
                            visitsDataByExitReason(entities, reason),
                            category,
                            label,
                            program,
                        ),
                    );
                mainData[category] = [
                    admissionByStatus(
                        entityType,
                        cured,
                        category,
                        'cured',
                        program,
                    ),
                    ...rowsByValue(
                        [
                            'transferred_out',
                            'dismissed_due_to_cheating',
                            'voluntary',
                            'other',
                        ].map(reason => [reason, reason]),
                    ),
                ];
                break;
            }
            const allAbsentes = exitsOfType('absentees');
            const defaulted = exitsOfType('defaulters');
            const deathCases = visitsDataByExitReason(entities, 'death');
            const non_respondent = visitsDataByStatus(
                entities,
                'non_respondent__int__',
                1,
            );
            mainData[category] = [
                admissionByStatus(
                    entityType,
                    cured,
                    category,
                    'cured',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    allAbsentes,
                    category,
                    'absentees',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    defaulted,
                    category,
                    'defaulter',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    deathCases,
                    category,
                    'death',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    non_respondent,
                    category,
                    'non_respondent__int__',
                    program,
                ),
            ];
            break;

        case 'Other Exits':
            const withdrawal = visitsDataByExitReason(
                entities,
                'voluntarywithdrawal',
            );
            const dismissal = visitsDataByExitReason(
                entities,
                'dismissalduetocheating',
            );
            const transferredout = visitsDataByExitReason(
                entities,
                'transferredout',
            );
            const otherExits = visitsDataByExitReason(entities, 'other');

            mainData[category] = [
                admissionByStatus(
                    entityType,
                    withdrawal,
                    category,
                    'voluntarywithdrawal',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    dismissal,
                    category,
                    'dismissedduetocheating',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    transferredout,
                    category,
                    'transferredout',
                    program,
                ),
                admissionByStatus(
                    entityType,
                    otherExits,
                    category,
                    'other',
                    program,
                ),
            ];

            break;

        case 'Total':
            let allFolloWup = followedUpNotAdmitted(
                entities,
                program,
                entityType,
                startDate,
                endDate,
            );
            let allAdmissions = admittedBeneficiaries(
                entities,
                program,
                entityType,
                startDate,
                endDate,
            );

            let totalFolloWups = admissionByStatus(
                entityType,
                allFolloWup,
                category,
                'Follow Ups',
                program,
            );
            let totalAdmissions = admissionByStatus(
                entityType,
                allAdmissions,
                category,
                'Total Admissions',
                program,
            );
            mainData[category] = [totalFolloWups, totalAdmissions];

            break;

        default:
            break;
    }
    return mainData[category];
};

const subMainCategoryData = (
    program: string,
    category: string,
    caseTypes: any[],
    admissionTypes: string[] | null,
    entityType: string,
) => {
    let records = admissionTypes?.map((admissionTypeValue: string) => {
        let admissionByTypeAndCriteria = filterDataByAdmissionType(
            caseTypes,
            admissionTypeValue,
            entityType,
            program,
        ).filter(entity => entity?.visits.length > 0);
        let criterias = admissionTypeByCriteriaMapper(
            admissionTypeValue,
            program,
            entityType,
        );

        return criterias?.map((criteria: any) => {
            let filteredEntities = entitiesByStatus(
                admissionByTypeAndCriteria,
                'subCategory',
                criteria?.admissionTypeWithCriteria,
            );
            let admissionsByStatus = admissionByStatus(
                entityType,
                filteredEntities,
                category,
                criteria,
                program,
            );
            return {
                ...admissionsByStatus,
                admissionType: admissionTypeValue,
                admissionCriteria: criteria?.criteria,
                program: program,
            };
        });
    });
    let data = records?.flat();
    return data;
};

const admissionTypeByCriteriaMapper = (
    admissionType: string,
    program: string,
    entityType: string | null,
) => {
    let criterias = countryConfig.admissionTypeWithCriteria(
        program,
        entityType,
    )[admissionType];
    let admissionTypeByCriteria = criterias?.map((criteria: string) => {
        return {
            admissionTypeWithCriteria: `${admissionType} ${criteria}`,
            admissionType,
            criteria,
        };
    });
    return admissionTypeByCriteria;
};

const dataCategory = (
    entities: Array<Entity>,
    program: string,
    startDate: Date,
    endDate: Date,
    entityType: string,
    admissionTypesByCategoryOverride?: Record<string, string[]>,
) => {
    let initialData = filterDataOnProgram(
        entities,
        program,
        startDate,
        endDate,
    );
    let categories: any[] = admissionTypesByCategoryOverride
        ? Object.keys(admissionTypesByCategoryOverride)
        : Object.keys(countryConfig.admissionTypesByCategory);
    if (!admissionTypesByCategoryOverride && entityType === 'PBWG') {
        categories = Object.keys(countryConfig.pbwgAdmissionTypesByCategory);
    }
    let rows = categories.map((category: any) => {
        let data = categoryWithData(
            initialData,
            program,
            category,
            startDate,
            endDate,
            entityType,
            admissionTypesByCategoryOverride,
        );
        let total = null;
        if (data) {
            // The Total section adds up the follow ups and the admissions:
            // its sum is everyone in the program.
            total = sumDataWithCommonKeys(
                data,
                category === 'Total' ? 'Total in program' : 'Total',
                entityType,
            );
        }
        return {
            program: program,
            category: category,
            rows: data,
            total,
        };
    });
    return rows;
};

const hasBsfpReferral = (entity: any, field: string) =>
    (entity?.visits ?? []).some(
        (visit: any) =>
            BSFP_REFERRAL_FORMS.includes(visit?.formFormId) &&
            isChecked(visit?.values?.[field]),
    );

const hasVisitFlag = (entity: any, field: string) =>
    (entity?.visits ?? []).some((visit: any) =>
        isChecked(visit?.values?.[field]),
    );

// OTP flags its transfer to TSFP with `_transfer_to_tsfp`.
const isTransferredToTsfp = (entity: any, program: string) =>
    program === 'BSFP'
        ? hasBsfpReferral(entity, 'confirm_tsfp_referral')
        : hasVisitFlag(entity, '_transfer_to_tsfp');

// TSFP flags its transfer to OTP with `_transfer_to_otp`.
const isTransferredToOtp = (entity: any, program: string) =>
    program === 'BSFP'
        ? hasBsfpReferral(entity, 'confirm_otp_referral')
        : hasVisitFlag(entity, '_transfer_to_otp');

// TSFP and OTP transfer to each other, and BSFP transfers to both: a
// beneficiary transferred out of the program has exited it, so missed visits
// afterwards are not absences.
const isTransferredOut = (entity: any, program: string) => {
    if (program === 'BSFP') {
        return (
            isTransferredToTsfp(entity, program) ||
            isTransferredToOtp(entity, program)
        );
    }
    if (program?.includes('TSFP')) {
        return isTransferredToOtp(entity, program);
    }
    if (program?.includes('OTP')) {
        return isTransferredToTsfp(entity, program);
    }
    return false;
};

// TSFP and OTP refer to SC: a beneficiary referred to SC has left the
// program for inpatient care, so missed visits afterwards are not absences.
// The SC referral is confirmed on the medical form.
const FAILURE_TO_GAIN_WEIGHT =
    'weight_loss_2_visits_or_no_weight_gain_in_3_visits__int__';

// The followup forms flag a beneficiary losing weight over 2 visits or not
// gaining weight over 3 visits.
const hasFailedToGainWeight = (entity: any) =>
    hasVisitFlag(entity, FAILURE_TO_GAIN_WEIGHT);

const isReferredToSc = (entity: any) =>
    (entity?.visits ?? []).some((visit: any) =>
        isChecked(visit?.values?.confirm_referral_medical_first__bool__),
    );

// The forms of a category (e.g. 'admission', 'followUps') for a program.
const formsOf = (
    program: string,
    status: string,
    beneficiaryType: string,
): string[] => {
    const entityType = countryConfig.entityTypeByProgram(
        program,
        beneficiaryType,
    );
    if (beneficiaryType === 'Child Under 5') {
        return countryConfig.formsByCategory[status][entityType] ?? [];
    }
    if (beneficiaryType === 'PBWG') {
        return countryConfig.pbwgFormsByCategory[status][entityType] ?? [];
    }
    return [];
};

// Keeps the visits carried out in the period. The entities of a report
// also keep the visits whose next visit falls in the period (to find the
// absentees and defaulters), which were not made in it.
const visitsDoneInPeriod = (
    entities: Array<Entity>,
    startDate: Date,
    endDate: Date,
) => {
    const inPeriod = dayInPeriod(startDate, endDate);
    return entities.map(entity => ({
        ...entity,
        visits: entity.visits.filter(
            (visit: any) =>
                inPeriod(timeStampToDate(visit?.createdAt)) ||
                inPeriod(
                    timeStampToDate(
                        visit?.values?._visit_date || visit?.values?.visit_date,
                    ),
                ),
        ),
    }));
};

// The beneficiaries admitted in the period. The forms filled on the day
// of the admission (medical, IYCF, assistance...) are filled again at the
// follow-ups, and some programs (e.g. BSFP) list the follow-up forms among
// the admission forms: only a visit on an admission form, not a follow-up
// one, recording an admission type is an admission.
const admittedBeneficiaries = (
    allEntities: Array<Entity>,
    program: string,
    beneficiaryType: string,
    startDate: Date,
    endDate: Date,
) => {
    const followUpForms = formsOf(program, 'followUps', beneficiaryType);
    const isAdmission = (visit: any) =>
        !followUpForms.includes(visit?.formFormId) &&
        !!admissionTypeOf(visit?.values);
    return followUpData(
        visitsDoneInPeriod(allEntities, startDate, endDate),
        program,
        'admission',
        beneficiaryType,
    )
        .map(entity => ({
            ...entity,
            visits: entity.visits.filter(isAdmission),
        }))
        .filter(entity => entity.visits.length > 0);
};

// The beneficiaries with a follow-up visit in the period, each counted
// once. The admission visit is not a follow-up one, so it isn't counted.
const followedUpBeneficiaries = (
    allEntities: Array<Entity>,
    program: string,
    beneficiaryType: string,
    startDate: Date,
    endDate: Date,
) =>
    followUpData(
        visitsDoneInPeriod(allEntities, startDate, endDate),
        program,
        'followUps',
        beneficiaryType,
    );

// The beneficiaries followed up in the period, leaving out the ones also
// admitted in it: the admission is privileged, they are counted there.
const followedUpNotAdmitted = (
    allEntities: Array<Entity>,
    program: string,
    beneficiaryType: string,
    startDate: Date,
    endDate: Date,
) => {
    const admitted = new Set(
        admittedBeneficiaries(
            allEntities,
            program,
            beneficiaryType,
            startDate,
            endDate,
        ).map(entity => entity.id),
    );
    return followedUpBeneficiaries(
        allEntities,
        program,
        beneficiaryType,
        startDate,
        endDate,
    ).filter(entity => !admitted.has(entity.id));
};

const followUpData = (
    entities: Array<Entity>,
    program: string,
    status: string,
    beneficiaryType: string,
) => {
    const forms = formsOf(program, status, beneficiaryType);
    if (status === 'absentees' || status === 'defaulters') {
        entities = entities?.filter(
            entity =>
                !isTransferredOut(entity, program) &&
                !(
                    (program?.includes('TSFP') || program?.includes('OTP')) &&
                    isReferredToSc(entity)
                ),
        );
    }
    let beneficiariesAdmissions = entities
        ?.map(entity => {
            const ofForms = (visits: Array<any>) =>
                orderBy(visits, ['createdAt'], ['asc']).filter((visit: any) =>
                    forms.includes(visit?.formFormId),
                );
            const visits = ofForms(entity?.visits);
            return {
                ...entity,
                visits: visits,
                allVisits: entity?.allVisits && ofForms(entity.allVisits),
                visitsNumber: visits.length,
                status: status,
            };
        })
        .filter(entity => entity.visitsNumber > 0);
    return beneficiariesAdmissions;
};
const assistanceGiven = (
    entities: Array<Entity>,
    program: string,
    startDate: Date,
    endDate: Date,
    status: string,
    beneficiaryType: string,
) => {
    let initialData = filterDataOnProgram(
        entities,
        program,
        startDate,
        endDate,
    );
    const entityType = countryConfig.entityTypeByProgram(
        program,
        beneficiaryType,
    );
    let forms: any = [];

    if (beneficiaryType === 'Child Under 5') {
        forms = countryConfig.formsByCategory[status][entityType] ?? [];
    } else {
        if (beneficiaryType === 'PBWG') {
            forms = countryConfig.pbwgFormsByCategory[status][entityType] ?? [];
        }
    }

    let startPeriod = timeStampToDate(startDate.toISOString());
    let endPeriod = timeStampToDate(endDate.toISOString());
    const entitiesById = keyBy(entities, 'id');

    let assistanceData = initialData.map(entity => {
        // initialData only kept the visits tagged with this program, which
        // drops assistance forms that carry no program field at all — those
        // are taken back from the entity's full visit list, since `forms`
        // below already scopes them to this program.
        const candidateVisits = (entitiesById[entity.id]?.visits ?? []).filter(
            (visit: any) =>
                isStepLinkedToProgram(visit, program) ||
                isStepWithoutProgram(visit),
        );
        let visits = orderBy(candidateVisits, ['createdAt'], ['asc'])?.filter(
            (visit: any) => {
                let createdAt = timeStampToDate(visit?.createdAt);
                let visitDate = timeStampToDate(
                    visit?.values?._visit_date ?? visit?.values?.visit_date,
                );
                return (
                    forms.includes(visit?.formFormId) &&
                    (givesRation(visit) || !!otherRationOf(visit)) &&
                    ((startPeriod <= createdAt && endPeriod >= createdAt) ||
                        (startPeriod <= visitDate && endPeriod >= visitDate))
                );
            },
        );

        return {
            ...entity,
            ration: visits.flatMap(visit => rationsOf(visit))[0]?.type ?? '',
            visits: visits,
        };
    });
    return assistanceData;
};

const filterDataOnMedicalCriteria = (
    entities: Array<any>,
    medicalTypes: any,
    entityType: string,
) => {
    return Object.keys(medicalTypes).map(field => {
        const value = medicalTypes[field];
        const dataByCriteria = visitsDataByStatus(entities, field, value);
        return admissionByStatus(entityType, dataByCriteria, field, '');
    });
};

const assistanceDataByCategory = (entities: Array<any>, entityType: string) => {
    const soapYes = filterDataOnMedicalCriteria(
        entities,
        { soap_given: 'yes', soap_given__bool__: '1', soap: '1' },
        entityType,
    );
    const rowSoapYes = sumDataWithCommonKeys(soapYes, 'soap_given', entityType);

    const soapNo = filterDataOnMedicalCriteria(
        entities,
        { soap_given: 'no', soap_given__bool__: '0', soap: '0' },
        entityType,
    );
    const rowSoapNo = sumDataWithCommonKeys(soapNo, 'soap_given', entityType);

    const netYes = filterDataOnMedicalCriteria(
        entities,
        { net_given: 'yes', net_given__bool__: '1', net: '1' },
        entityType,
    );
    const rowNetYes = sumDataWithCommonKeys(netYes, 'net_given', entityType);

    const netNo = filterDataOnMedicalCriteria(
        entities,
        { net_given: 'no', net_given__bool__: '0', net: '0' },
        entityType,
    );
    const rowNetNo = sumDataWithCommonKeys(netNo, 'net_given', entityType);

    return [
        {
            category: 'Soap',
            rows: [
                { ...rowSoapYes, status: 'Yes' },
                { ...rowSoapNo, status: 'No' },
            ],
        },
        {
            category: 'Mosquito Net',
            rows: [
                { ...rowNetYes, status: 'Yes' },
                { ...rowNetNo, status: 'No' },
            ],
        },
    ];
};

const filterDataByAdmissionType = (
    entities: Array<Entity>,
    admissionTypeValue: string,
    beneficiaryType?: string | null,
    program?: string,
) => {
    let admissions = entities.map(entity => {
        let matchedVisits = entity.visits
            .map((visit: any) => ({
                visit,
                match: countryConfig.matchAdmissionType(
                    visit?.values,
                    admissionTypeValue,
                    beneficiaryType,
                    program,
                ),
            }))
            .filter(({ match }) => match !== null);
        let groupByAdmissionCriteria = groupBy(
            matchedVisits,
            ({ match }) => `${match!.baseType} ${match!.criteria}`,
        );

        let admissionByCriteria = Object.keys(groupByAdmissionCriteria);
        return {
            ...entity,
            subCategory:
                admissionByCriteria.length > 0 ? admissionByCriteria[0] : '',
            visits: matchedVisits.map(({ visit }) => visit),
        };
    });
    return admissions;
};

const filterDataOnAdmissionCriteria = (
    entities: Array<Entity>,
    status: string,
    key: string,
) => {
    return admissionChildUnder5ByStatus(entities, status, key);
};

const visitsLinkedToForms = (
    startDate: Date,
    endDate: Date,
    visits: Array<any>,
    formIds: any[],
    program: string,
) => {
    let startPeriod = timeStampToDate(startDate.toISOString());
    let endPeriod = timeStampToDate(endDate.toISOString());

    return visits.filter((visit: any) => {
        let createdAt = timeStampToDate(visit?.createdAt);
        return (
            (visit?.values?.program?.includes(program) ||
                visit?.values?._programme?.includes(program) ||
                visit?.values?.programme?.includes(program) ||
                visit?.values?.previous_discharge_program?.includes(program)) &&
            startPeriod <= createdAt &&
            endPeriod >= createdAt &&
            formIds.includes(visit?.formFormId)
        );
    });
};

// Day a visit was carried out.
const visitDayOf = (visit: any) =>
    timeStampToDate(
        visit?.values?.visit_date ??
            visit?.values?._visit_date ??
            visit?.createdAt,
    );

// The forms recording a beneficiary's visit (measured, then assisted).
const anthropometricForms = () => [
    'Anthropometric visit child',
    'anthropometric_admission',
    'anthropometric_admission_otp',
    'anthropometric_second_visit_tsfp',
    'anthropometric_second_visit_otp',
    'ng_pbwg_anthropometric',
    'wfp_coda_pbwg_followup_anthro',
    'wfp_coda_pbwg_luctating_followup_anthro',
    'wfp_coda_pbwg_anthropometric',
    'Anthropometric visit child_U6',
    'child_antropometric_followUp_tsfp_2',
    ...(countryConfig.eRegisterVisitForms ?? []),
];
const assistanceForms = () => [
    'child_assistance_admission',
    'assistance_admission_otp',
    'child_assistance_2nd_visit_tsfp',
    'assistance_admission_2nd_visit_otp',
    'ng_pbwg_assistance',
    'wfp_coda_pbwg_assistance_followup',
    'wfp_coda_pbwg_assistance',
    'child_assistance_admission_2_u6',
    'child_assistance_follow_up_2',
    ...(countryConfig.eRegisterVisitForms ?? []),
];

// A planned day is missed once it is over, or from 17:00 on that day.
const isMissed = (day: string) => {
    const today = timeStampToDate(new Date());
    return (
        day !== '' &&
        (today > day || (today === day && new Date().getHours() >= 17))
    );
};

const ABSENT = 1;
const DEFAULTER = 2;

// The visit a beneficiary missed that counts in the period, with its day:
// the one after the visit planned last too, missed in the period
// (defaulter, TSFP and OTP only), or else the one planned last, missed by
// the end of the period, even in an earlier one (absent: still absent at
// the end of the period, until the next visit is missed too). Any visit
// measured on or after the planned day, even late, is the beneficiary
// coming back.
const missedVisitOf = (
    lastPlanned: any,
    measured: Array<any>,
    program: string,
    inPeriod: (day: string) => boolean,
    endPeriod: string,
): { counter: number; day: string } | null => {
    const nextVisitDate = lastPlanned ? nextVisitDateOf(lastPlanned) : '';
    const cameBack = measured.some(
        (visit: any) => visitDayOf(visit) >= nextVisitDate,
    );
    if (cameBack || !isMissed(nextVisitDate)) {
        return null;
    }
    const secondVisitDate =
        programIntervalOf(program) > 0
            ? secondVisitDateOf(lastPlanned, program)
            : '';
    if (isMissed(secondVisitDate) && inPeriod(secondVisitDate)) {
        return { counter: DEFAULTER, day: secondVisitDate };
    }
    const defaultedBefore =
        isMissed(secondVisitDate) && secondVisitDate <= endPeriod;
    return nextVisitDate <= endPeriod && !defaultedBefore
        ? { counter: ABSENT, day: nextVisitDate }
        : null;
};

// The absentees (counter ABSENT) and defaulters (counter DEFAULTER) of a
// period.
const defaulterCases = (
    entities: Array<any>,
    startDate: Date,
    endDate: Date,
    program: string,
) => {
    const inPeriod = dayInPeriod(startDate, endDate);
    const endPeriod = timeStampToDate(endDate.toISOString());
    const ofForms = (visits: Array<any>, forms: Array<string>) =>
        visits.filter((visit: any) => forms.includes(visit?.formFormId));

    return entities.flatMap(entity => {
        // Every visit up to the end of the period, not only the period's: a
        // visit before it can show the beneficiary came back after the
        // first missed visit.
        const visits = orderBy(
            entity.allVisits ?? entity.visits,
            ['createdAt'],
            ['asc'],
        ).filter(
            (visit: any) => timeStampToDate(visit?.createdAt) <= endPeriod,
        );
        // Keep only 1 assistance by form and date.
        const assistances = uniqBy(
            ofForms(visits, assistanceForms()),
            (visit: any) => `${visit?.formFormId}|${visit?.createdAt}`,
        );
        const anthropometrics = ofForms(visits, anthropometricForms());
        // Only the latest visit planned counts: a later assistance visit
        // proves the beneficiary came to the ones planned before it.
        const lastPlanned = [...assistances]
            .reverse()
            .find((visit: any) => nextVisitDateOf(visit) !== '');
        // A beneficiary who left the program (e.g. death, transferred out,
        // cured) on or after the visit planned last misses no visit.
        const hasLeft = visits.some(
            (visit: any) =>
                (exitReasonOf(visit?.values) !== '' || isCuredVisit(visit)) &&
                (!lastPlanned || visitDayOf(visit) >= visitDayOf(lastPlanned)),
        );
        if (hasLeft) {
            return [];
        }

        const missed = missedVisitOf(
            lastPlanned,
            anthropometrics,
            program,
            inPeriod,
            endPeriod,
        );
        if (!missed) {
            return [];
        }
        return [
            {
                ...entity,
                assistances,
                anthropometrics,
                counter: missed.counter,
                dischargeDate: missed.day,
                exitDate: missed.day,
                // The weight the last assistance form carries over
                // (children), or the one last measured (the PBWG assistance
                // forms have none).
                exitWeight:
                    assistances[assistances.length - 1]?.values
                        ?.previous_weight_kgs__decimal__ ??
                    anthropometrics[anthropometrics.length - 1]?.values
                        ?.weight_kgs,
                status:
                    missed.counter === ABSENT ? 'absentees' : entity?.status,
            },
        ];
    });
};

const agregatedBeneficiaryFolloWup = (
    program: string,
    entities: Array<any>,
    startDate: Date,
    endDate: Date,
    entityType: string,
) => {
    let allCategories = [
        'absentees',
        'defaulters',
        'referral_to_sc_itp',
        'medical_investigation',
        'home_visits',
        'non_respondent',
    ];

    let allData: any[] = [];
    let registers = eRegister(
        entities,
        program,
        startDate,
        endDate,
        entityType,
    );

    registers
        .filter(
            (entity: any) =>
                !!entity?.admissionType || entity?.exit_type !== '',
        )
        .forEach((entity: any) => {
            let admissionType = entity?.admissionType ?? '';
            let status = entity?.exit_type ?? '';
            const {
                caretaker_name,
                caregiver_name,
                caretaker_Last_name,
                caregiver_Last_name,
                caregiver_phone_number,
                caretaker_phone_number,
                card_number,
                health_card,
                registration_number,
            } = entity?.profile?.values ?? {};
            let profile = {
                id: entity?.id,
                name: `${entity?.firstName ?? ''} ${entity?.middleName ?? ''} ${
                    entity?.lastName ?? ''
                }`,
                age: entity?.age,
                gender: entity?.gender,
                careGiver: `${caretaker_name ?? caregiver_name ?? ''} ${
                    caretaker_Last_name ?? caregiver_Last_name ?? ''
                }`,
                phoneNumber: caregiver_phone_number ?? caretaker_phone_number,
                address: entity?.address,
                registrationNumber:
                    health_card ?? card_number ?? registration_number,
            };

            if (allCategories?.includes(status)) {
                allData.push({
                    ...profile,
                    status: status,
                });
            }
            if (allCategories?.includes(admissionType)) {
                allData.push({
                    ...profile,
                    status: admissionType,
                });
            }
            if (entity?.failureToGainWeight) {
                allData.push({
                    ...profile,
                    status: FAILURE_TO_GAIN_WEIGHT,
                });
            }
            // TSFP and OTP refer to SC, and transfer to each other.
            if (program === 'TSFP' || program === 'OTP') {
                if (entity?.referralToSc && status !== 'referral_to_sc_itp') {
                    allData.push({
                        ...profile,
                        status: 'referral_to_sc_itp',
                    });
                }
                if (program === 'TSFP' && entity?.transferToOtp) {
                    allData.push({
                        ...profile,
                        status: 'transfer_to_otp',
                    });
                }
                if (program === 'OTP' && entity?.transferToTsfp) {
                    allData.push({
                        ...profile,
                        status: 'transfer_to_tsfp',
                    });
                }
            }
            // BSFP transfers to TSFP and OTP.
            if (program === 'BSFP') {
                if (entity?.transferToTsfp) {
                    allData.push({
                        ...profile,
                        status: 'transfer_to_tsfp',
                    });
                }
                if (entity?.transferToOtp) {
                    allData.push({
                        ...profile,
                        status: 'transfer_to_otp',
                    });
                }
            }
        });
    return allData;
};

export {
    entitiesWithVisits,
    filterDataOnProgram,
    followUpData,
    dataCategory,
    filterDataOnAdmissionCriteria,
    assistanceGiven,
    assistanceDataByCategory,
    visitsLinkedToForms,
    defaulterCases,
    visitDayOf,
    visitsDoneInPeriod,
    anthropometricForms,
    ABSENT,
    DEFAULTER,
    agregatedBeneficiaryFolloWup,
    categoryWithData,
    isReferredToSc,
    isTransferredToTsfp,
    isTransferredToOtp,
    hasFailedToGainWeight,
};
