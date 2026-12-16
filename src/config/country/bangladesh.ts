import { CountryConfig, AdmissionTypeMatch, MedicalSection } from './types';
import {
    is,
    has,
    hasAnyExcept,
    isPoorRespiratoryRate,
    complicationRows,
    SOUTH_SUDAN_COMPLICATIONS,
} from './medical';
import { admissionTypeOf } from './admission';
import southSudan from './southSudan';
import { bsfpnsepAdmissionTypesByCategory } from './bsfpnsep';

const NSEP_BASE_TYPES = [
    ...bsfpnsepAdmissionTypesByCategory['New admissions'],
    ...bsfpnsepAdmissionTypesByCategory['Old cases'],
];
const NSEP_TYPE_CRITERIA: Record<string, string[]> = Object.fromEntries(
    NSEP_BASE_TYPES.map(baseType => [baseType, ['']]),
);

const BSFP_PBWG_BASE_TYPES = [
    'new_case',
    'returned_defaulter',
    'transfer_from_other_bsfp',
    'transfer_from_other_tsfp',
];
const BSFP_PBWG_TYPE_CRITERIA: Record<string, string[]> = Object.fromEntries(
    BSFP_PBWG_BASE_TYPES.map(baseType => [baseType, ['']]),
);

// Bangladesh keeps South Sudan's admission-type/criteria model as-is
// (entityTypeByProgram, the category tables, and the plain-admission_type
// + separate-admission_criteria-field matching) with one change, scoped to
// Child Under 5's "New admissions" only: instead of a single "new_case"
// admission type broken into muac/whz/oedema criteria via a separate
// admission_criteria field, Bangladesh's forms record 4 self-contained
// admission_type values that already bake the criteria in — new_case is
// replaced by these, not kept alongside them.
//
// Each of the 4 types is still broken down into the full criteria set
// (muac/whz/muac_whz/oedema) as its own report rows, same shape as South
// Sudan's new_case breakdown — a visit only ever lands in its own type's
// matching row (OWN_CRITERIA below), the other 3 rows for that type stay
// at zero, but the table keeps a uniform set of criteria rows per type.
const NEW_CASE_TYPE_CRITERIA: Record<string, string[]> = {
    new_case_MUAC: ['muac', 'whz', 'muac_whz', 'oedema'],
    new_case_WHZ: ['muac', 'whz', 'muac_whz', 'oedema'],
    new_case_MUAC_WHZ: ['muac', 'whz', 'muac_whz', 'oedema'],
    new_case_OEDEMA: ['muac', 'whz', 'muac_whz', 'oedema'],
};

const OWN_CRITERIA: Record<string, string> = {
    new_case_MUAC: 'muac',
    new_case_WHZ: 'whz',
    new_case_MUAC_WHZ: 'muac_whz',
    new_case_OEDEMA: 'oedema',
};

// Bangladesh's PBWG forms record the mother's MUAC as 'mother_muac',
// which the report counts under South Sudan's plain 'muac' criteria row.
const PBWG_CRITERIA_ALIASES: Record<string, string> = {
    mother_muac: 'muac',
};

const matchAdmissionType = (
    values: any,
    baseType: string,
    beneficiaryType?: string | null,
    program?: string,
): AdmissionTypeMatch | null => {
    const criteria = OWN_CRITERIA[baseType];
    if (criteria != null && beneficiaryType === 'Child Under 5') {
        return admissionTypeOf(values) === baseType
            ? { baseType, criteria }
            : null;
    }
    if (NSEP_BASE_TYPES.includes(baseType)) {
        // NSEP types carry no separate criteria field — '' here must match
        // the '' NSEP_TYPE_CRITERIA declares for the same baseType below,
        // since a report row only renders when the two agree.
        return admissionTypeOf(values) === baseType
            ? { baseType, criteria: '' }
            : null;
    }
    if (
        program === 'BSFP' &&
        beneficiaryType === 'PBWG' &&
        BSFP_PBWG_BASE_TYPES.includes(baseType)
    ) {
        // Checked only when program === 'BSFP': 'new_case' etc. mean
        // something different (and criteria-bearing) for TSFP-PBWG, which
        // must keep falling through to South Sudan's matcher below.
        return admissionTypeOf(values) === baseType
            ? { baseType, criteria: '' }
            : null;
    }
    const match = southSudan.matchAdmissionType(
        values,
        baseType,
        beneficiaryType,
    );
    if (match != null && beneficiaryType === 'PBWG') {
        return {
            ...match,
            criteria: PBWG_CRITERIA_ALIASES[match.criteria] ?? match.criteria,
        };
    }
    return match;
};

const admissionTypeWithCriteria = (
    program: string,
    beneficiaryType: string | null,
): Record<string, string[]> => {
    const { new_case, ...base } = southSudan.admissionTypeWithCriteria(
        program,
        beneficiaryType,
    );
    if (program === 'BSFP' && beneficiaryType === 'PBWG') {
        return { new_case, ...base, ...BSFP_PBWG_TYPE_CRITERIA };
    }
    if (beneficiaryType !== 'Child Under 5') {
        // new_case is only replaced for Child Under 5 — PBWG (and anything
        // else) keeps South Sudan's plain new_case untouched.
        return { new_case, ...base };
    }
    return { ...base, ...NEW_CASE_TYPE_CRITERIA, ...NSEP_TYPE_CRITERIA };
};

const entityTypeByProgram = (program: string, type: string): string => {
    if (type === 'Child Under 5' && program === 'NSEP') {
        return 'NSEP';
    }
    if (type === 'PBWG' && program === 'BSFP') {
        return 'BSFP';
    }
    return southSudan.entityTypeByProgram(program, type);
};

// TODO(bangladesh): replace with Bangladesh's real screening formFormIds.
const screeningForms: string[] = [
    'screening_tally',
    'Anthropometric visit child',
    'Anthropometric visit child_2',
    'Anthropometric visit child_U6',
    'Anthropometric_BSFP_child_2',
    'bsfp_child_visit',
    'bsfp_child_followup_visit',
    'nsep_child_visit',
    'nsep_child_followup_visit',
    'wfp_coda_pbwg_anthropometric',
    'bsfp_pbwg_visit',
];

const stockForms: string[] = ['nfi_stocks', 'food_item_stock'];
const assistanceFoodItemForms = [
    'child_assistance_admission_2_u6',
    'bsfp_child_followup_visit',
    'child_assistance_follow_up_2',
    'bsfp_pbwg_followup_visit',
    'wfp_coda_pbwg_assistance',
    'wfp_coda_pbwg_assistance_followup',
    'nsep_child_followup_visit',
    'nsep_child_visit',
    'wfp_coda_medical_visit_PBWG',
    'wfp_coda_pbwg_assistance',
    'Child Medical Admission_2_u6',
];

// Unlike South Sudan, Bangladesh doesn't use different formFormIds per
// program (TSFP/OTP) — the same forms are used for both, so each list below
// is duplicated under both program keys. "admission" and "oldCase" share
// the same forms too, matching South Sudan's own pattern: which one a visit
// belongs to is decided by its admission_type, not by which form was used.
const childUnder5AdmissionForms = [
    //'wfp_coda_pbwg_registration',
    'Anthropometric visit child_U6',
    //'Child Medical Admission_2_u6',
    'child_assistance_admission_2_u6',
];
const childUnder5FollowUpForms = [
    'child_antropometric_followUp_tsfp_2',
    // 'medical_follow_up_u6',
    'child_assistance_follow_up_2',
];
const childUnder5MedicalForms = [
    'Child Medical Admission_2_u6',
    'medical_follow_up_u6',
];
const childUnder5AssistanceForms = [
    'child_assistance_admission_2_u6',
    'child_assistance_follow_up_2',
];

// TODO(bangladesh): absentees/defaulters/medicals/rationGiven form lists
// aren't in yet — followUpData/assistanceGiven for those statuses will see
// an empty list (no matching visits) until they're filled in.

// BSFP now reports in the same shape as NSEP (see bsfpnsepAdmissionTypesByCategory
// below, which both share): bsfp_child_visit covers admission/oldCase (all 5
// admission types) plus defaulters/absentees detection, bsfp_child_followup_visit
// covers followUps, and ration given is read off both.
const bsfpAdmissionForms = ['bsfp_child_visit'];
const bsfpFollowupForms = ['bsfp_child_followup_visit'];
const bsfpAssistanceForms = [
    'bsfp_child_visit_assistance',
    'bsfp_child_followup_visit_assistance',
];

// NSEP's admission form records all 5 admission types (new admissions and
// old cases alike), same as BSFP's single admission form above — the
// separate followup form only covers follow-up visits and ration given.
const nsepAdmissionForms = ['nsep_child_visit'];
const nsepFollowupForms = ['nsep_child_followup_visit'];
// NSEP assistance could also come from BSFP forms when a beneficiary moved from NSEP to BSFP
const nsepAssistanceForms = [
    'nsep_child_visit_assistance',
    'nsep_child_followup_visit_assistance',
];

const formsByCategory: Record<string, Record<string, string[]>> = {
    admission: {
        TSFP: childUnder5AdmissionForms,
        OTP: childUnder5AdmissionForms,
        BSFP: bsfpAdmissionForms.concat(bsfpFollowupForms),
        NSEP: nsepAdmissionForms.concat(nsepFollowupForms),
    },
    oldCase: {
        TSFP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        OTP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        BSFP: bsfpAdmissionForms.concat(bsfpFollowupForms),
        NSEP: nsepAdmissionForms.concat(nsepFollowupForms),
    },
    followUps: {
        TSFP: childUnder5FollowUpForms,
        OTP: childUnder5FollowUpForms,
        BSFP: bsfpFollowupForms,
        NSEP: nsepFollowupForms,
    },
    defaulters: {
        TSFP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        OTP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        BSFP: bsfpAdmissionForms.concat(bsfpFollowupForms),
        NSEP: nsepAdmissionForms.concat(nsepFollowupForms),
    },
    absentees: {
        TSFP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        OTP: childUnder5AdmissionForms.concat(childUnder5FollowUpForms),
        BSFP: bsfpAdmissionForms.concat(bsfpFollowupForms),
        NSEP: nsepAdmissionForms.concat(nsepFollowupForms),
    },
    // The rations given are read off the assistance forms only: a medical
    // form only proposes one, which the assistance form confirms or changes.
    rationGiven: {
        TSFP: childUnder5AssistanceForms,
        OTP: childUnder5AssistanceForms,
        BSFP: bsfpAssistanceForms,
        NSEP: nsepAssistanceForms,
    },
    medicals: { TSFP: childUnder5MedicalForms, OTP: childUnder5MedicalForms },
};

// wfp_coda_pbwg_luctating_followup_anthro applies to breastfeeding
// entities and wfp_coda_pbwg_followup_anthro to pregnant ones;
// iycf_pregnant_women (admission side) is pregnant-only — noted here for
// context, but followUpData/assistanceGiven don't filter by
// physiology_status, so all of a category's forms are listed together and
// that filtering happens downstream (e.g. PBWGFollowUpCategories).
const pbwgAdmissionForms = [
    'wfp_coda_pbwg_anthropometric',
    'wfp_coda_medical_visit_PBWG',
    'iycf_pregnant_women', // pregnant only
    'wfp_coda_pbwg_assistance',
];
const pbwgFollowUpForms = [
    'wfp_coda_pbwg_luctating_followup_anthro', // breastfeeding
    'wfp_coda_pbwg_followup_anthro', // pregnant
    'wfp_coda_medical_follow_up_visit_PBWG',
    'wfp_coda_pbwg_assistance_followup',
    'bsfp_pbwg_followup_visit',
];
const pbwgMedicalForms = [
    'wfp_coda_medical_visit_PBWG',
    'wfp_coda_medical_follow_up_visit_PBWG',
];
const pbwgAssistanceForms = [
    'wfp_coda_pbwg_assistance',
    'wfp_coda_pbwg_assistance_followup',
];

// BSFP-PBWG reports in the same 2-form shape as BSFP/NSEP for Child Under
// 5: bsfp_pbwg_visit covers admission/oldCase (new_case plus the old-case
// types) plus defaulters/absentees detection, bsfp_pbwg_followup_visit
// covers followUps, and ration given is read off both.
const bsfpPbwgAdmissionForms = ['bsfp_pbwg_visit'];
const bsfpPbwgFollowupForms = ['bsfp_pbwg_followup_visit'];
const bsfpPbwgAssistanceForms = [
    'bsfp_pbwg_visit_assistance',
    'bsfp_pbwg_followup_visit_assistance',
];

// TODO(bangladesh): medicals form list isn't in yet for TSFP-PBWG, same as
// formsByCategory above. BSFP has no medical report.
const pbwgFormsByCategory: Record<string, Record<string, string[]>> = {
    admission: {
        TSFP: pbwgAdmissionForms,
        BSFP: bsfpPbwgAdmissionForms.concat(bsfpPbwgFollowupForms),
    },
    oldCase: {
        TSFP: pbwgAdmissionForms.concat(pbwgFollowUpForms),
        BSFP: bsfpPbwgAdmissionForms.concat(bsfpPbwgFollowupForms),
    },
    followUps: {
        TSFP: pbwgFollowUpForms,
        BSFP: bsfpPbwgFollowupForms,
    },
    defaulters: {
        TSFP: pbwgAdmissionForms.concat(pbwgFollowUpForms),
        BSFP: bsfpPbwgAdmissionForms.concat(bsfpPbwgFollowupForms),
    },
    absentees: {
        TSFP: pbwgAdmissionForms.concat(pbwgFollowUpForms),
        BSFP: bsfpPbwgAdmissionForms.concat(bsfpPbwgFollowupForms),
    },
    // The rations given are read off the assistance forms only (see
    // formsByCategory).
    rationGiven: {
        TSFP: pbwgAssistanceForms,
        BSFP: bsfpPbwgAdmissionForms.concat(
            bsfpPbwgFollowupForms.concat(bsfpPbwgAssistanceForms),
        ),
    },
    medicals: { TSFP: pbwgMedicalForms },
};

// "New admissions" swaps new_case for the 4 compound types (see
// matchAdmissionType/admissionTypeWithCriteria above); every other
// category, and PBWG entirely, is reused from South Sudan unchanged.
const admissionTypesByCategory: Record<string, string[]> = {
    ...southSudan.admissionTypesByCategory,
    'New admissions': [
        ...Object.keys(NEW_CASE_TYPE_CRITERIA),
        'readmission_as_non_respondent',
        'relapse',
    ],
};
// PBWG reuses South Sudan's, with the exit of a woman whose child is no
// longer alive, which only Bangladesh's PBWG forms record.
const pbwgAdmissionTypesByCategory: Record<string, string[]> = {
    ...southSudan.pbwgAdmissionTypesByCategory,
    'Other Exits': [
        ...southSudan.pbwgAdmissionTypesByCategory['Other Exits'],
        'exited_child_death',
    ],
};

// BSFP-PBWG's report shape, requested explicitly (unlike Child Under 5's
// BSFP, which reuses NSEP's vocabulary as-is): New admissions/Old cases
// keyed off admission_type (see BSFP_PBWG_BASE_TYPES above); Discharges
// keyed off reason_not_continue (cured off the forms' cure) instead, plus the
// exit of a woman whose child is no longer alive (DataFilter.ts's
// categoryWithData 'Discharges' case reads its rows from here); Follow
// Ups/Total reuse the generic form-count logic. Rendered the same way as
// every other section (ReportPBWGContent), not the cured/defaulter/
// absentees/non_respondent Summary() every other program's Discharges uses.
const bsfpPbwgAdmissionTypesByCategory: Record<string, string[]> = {
    'Follow Ups': ['Total Follow up'],
    'New admissions': ['new_case'],
    'Old cases': [
        'returned_defaulter',
        'transfer_from_other_bsfp',
        'transfer_from_other_tsfp',
    ],
    Discharges: [
        'cured',
        'transferred_out',
        'dismissed_due_to_cheating',
        'voluntary',
        'other',
        'exited_child_death',
    ],
    Total: ['Total Admissions', 'Follow Ups'],
};

// NSEP's and BSFP's ration types are recorded under ration_given or
// assistance_given instead of ration/ration_type/ration_type_tsfp —
// assistanceGiven (DataFilter.ts) only consults this once those 3 come
// back empty, so it doesn't affect any program that does use one of them.
const resolveRationType = (values: any): string | undefined =>
    values?.ration_given ??
    values?.assistance_other_specify ??
    values?.assistance_given;

const yes = (field: string) => is(field, '1');

const childUnder5MedicalSections: MedicalSection[] = [
    {
        title: '',
        rows: [
            { label: 'Diarrhoea', match: yes('have_diarrhoea__bool__') },
            {
                label: 'Problems urinating',
                match: is('passing_urine__bool__', '0'),
            },
            { label: 'Poor appetite', match: is('medical_appetite', 'poor') },
            {
                label: 'Failed appetite test',
                match: is('result_appetite_test', 'failed'),
            },
            { label: 'Vomit', match: yes('child_vomiting__bool__') },
            { label: 'Poor respiratory rate', match: isPoorRespiratoryRate },
            { label: 'Eyes Sunken', match: is('eyes', 'sunken') },
            {
                label: 'Disability present',
                match: yes('disability_status__bool__'),
            },
            { label: 'Ear Discharge', match: is('ears_status', 'discharge') },
            {
                label: 'Skin problems',
                match: hasAnyExcept('skin_infections', 'none'),
            },
            {
                label: 'Lymph Nodes',
                match: hasAnyExcept('lymph_nodes', 'none'),
            },
            {
                label: 'Measles vaccination Status',
                match: yes('measles_status'),
            },
            { label: 'Deworming', match: yes('deworming') },
        ],
    },
    {
        title: 'Immunization for Age',
        rows: [
            { label: 'None', match: is('immunization_status', 'none') },
            {
                label: 'Incomplete',
                match: is('immunization_status', 'incomplete'),
            },
            { label: 'Complete', match: is('immunization_status', 'complete') },
            {
                label: 'Mother does not recall',
                match: is('immunization_status', 'motherdoesnotrecall'),
            },
        ],
    },
    {
        title: 'Physical examination/Complications',
        rows: [
            ...complicationRows([
                ...SOUTH_SUDAN_COMPLICATIONS,
                'difficultydrinkingbreastfeeding',
                'hyperbilirubinaemiajaundice',
            ]),
            {
                label: 'Other',
                match: visit =>
                    has('medical_complications', 'other')(visit) ||
                    !!visit?.medical_complications_other?.trim(),
                splitBy: 'medical_complications_other',
            },
        ],
    },
    {
        title: 'Medication Given',
        rows: [{ label: 'Vitamin A', match: yes('vitamins_given') }],
    },
];

// The BSFP and NSEP visit forms book the next visit themselves, so the
// eRegister reads each as both the visit and its booking.
const eRegisterVisitForms = [
    ...bsfpAdmissionForms,
    ...bsfpFollowupForms,
    ...nsepAdmissionForms,
    ...nsepFollowupForms,
    ...bsfpPbwgAdmissionForms,
    ...bsfpPbwgFollowupForms,
];

const bangladesh: CountryConfig = {
    screeningForms,
    formsByCategory,
    pbwgFormsByCategory,
    admissionTypesByCategory,
    pbwgAdmissionTypesByCategory,
    bsfpnsepAdmissionTypesByCategory,
    bsfpPbwgAdmissionTypesByCategory,
    eRegisterVisitForms,
    entityTypeByProgram,
    admissionTypeWithCriteria,
    matchAdmissionType,
    childUnder5MedicalSections,
    stockForms,
    assistanceFoodItemForms,
    resolveRationType,
};

export default bangladesh;
