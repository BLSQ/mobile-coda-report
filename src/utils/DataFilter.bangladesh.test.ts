import {
    defaulterCases,
    entitiesWithVisits,
    categoryWithData,
    agregatedBeneficiaryFolloWup,
} from './DataFilter';
import { eRegister } from './DataByCategory';
import { reportConfig } from '../config/reportConfig';
import bangladesh from '../config/country/bangladesh';

// The BSFP and NSEP eRegister are Bangladesh's only.
jest.mock('../config/country', () => ({
    ...jest.requireActual('../config/country'),
    countryConfig: jest.requireActual('../config/country/bangladesh').default,
}));

const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString();
};

const visit = (formFormId: string, createdOn: number, values: any) => ({
    formFormId,
    createdAt: day(createdOn),
    values: { visit_date: day(createdOn), ...values },
});

const reportKeys = (entityType: string, program: string) =>
    reportConfig
        .find(option => option.key === entityType)
        ?.programs?.find(option => option.key === program)
        ?.reportOptions?.map(option => option.key);

describe('Bangladesh eRegister', () => {
    it('is offered for BSFP and NSEP', () => {
        expect(reportKeys('Child Under 5', 'BSFP')).toContain('BSFP_eRegister');
        expect(reportKeys('Child Under 5', 'NSEP')).toContain('NSEP_eRegister');
        expect(reportKeys('PBWG', 'BSFP')).toContain('PBWG_BSFP_eRegister');
    });
});

describe('defaulterCases for BSFP and NSEP', () => {
    // The BSFP/NSEP visit form both records the visit and books the next one.
    const bsfpVisit = (formFormId: string, createdOn: number, inDays: number) =>
        visit(formFormId, createdOn, {
            _programme: formFormId.startsWith('nsep') ? 'NSEP' : 'BSFP',
            next_visit_date__date__: day(createdOn + inDays),
        });

    const counterFor = (program: string, visits: Array<any>) =>
        defaulterCases(
            [{ id: 'child', visits }],
            new Date(day(-30)),
            new Date(day(1)),
            program,
        )[0]?.counter ?? 0;

    it('counts the missed visit booked on the BSFP visit form', () => {
        expect(
            counterFor('BSFP', [bsfpVisit('bsfp_child_visit', -10, 7)]),
        ).toBe(1);
    });

    it('does not count a visit the child came to', () => {
        expect(
            counterFor('NSEP', [
                bsfpVisit('nsep_child_visit', -14, 7),
                bsfpVisit('nsep_child_followup_visit', -7, 30),
            ]),
        ).toBe(0);
    });

    it('reads the date changed on the visit before the planned one', () => {
        expect(
            counterFor('BSFP', [
                visit('bsfp_pbwg_visit', -10, {
                    next_visit_date__date__: day(-3),
                    new_next_visit_date__date__: day(5),
                }),
            ]),
        ).toBe(0);
    });
});

describe('BSFP PBWG eRegister admission type', () => {
    // A pregnant woman admitted on bsfp_pbwg_visit, then followed up: her
    // registration carries no admission type.
    const woman = {
        id: 'woman',
        profile: {
            createdAt: day(-60),
            values: { physiology_status: 'pregnant', program: 'BSFP' },
        },
        visits: [
            visit('bsfp_pbwg_visit', -60, {
                _programme: 'BSFP',
                admission_type: 'new_case',
            }),
            visit('bsfp_pbwg_followup_visit', -5, { _programme: 'BSFP' }),
        ],
    };

    it('is read off the admission visit before the period', () => {
        const [beneficiary] = eRegister(
            [woman],
            'BSFP',
            new Date(day(-10)),
            new Date(day(1)),
            'BSFP',
        );
        expect(beneficiary.admissionType).toBe('new_case');
    });

    it('is read off the latest admission visit when one is in the period', () => {
        const readmitted = {
            ...woman,
            visits: [
                visit('bsfp_pbwg_visit', -60, {
                    _programme: 'BSFP',
                    admission_type: 'new_case',
                }),
                visit('bsfp_pbwg_visit', -20, {
                    _programme: 'BSFP',
                    admission_type: 'returned_defaulter',
                }),
                visit('bsfp_pbwg_visit', -8, {
                    _programme: 'BSFP',
                    admission_type: 'transfer_from_other_bsfp',
                }),
                visit('bsfp_pbwg_followup_visit', -5, { _programme: 'BSFP' }),
            ],
        };
        const [beneficiary] = eRegister(
            [readmitted],
            'BSFP',
            new Date(day(-30)),
            new Date(day(1)),
            'BSFP',
        );
        expect(beneficiary.admissionType).toBe('transfer_from_other_bsfp');
    });

    it('provides the admission visit and its weight, before the period', () => {
        const [beneficiary] = eRegister(
            [
                {
                    ...woman,
                    visits: [
                        visit('bsfp_pbwg_visit', -60, {
                            _programme: 'BSFP',
                            admission_type: 'new_case',
                            weight_kgs: 50,
                        }),
                        visit('bsfp_pbwg_followup_visit', -5, {
                            _programme: 'BSFP',
                            weight_kgs: 52,
                        }),
                    ],
                },
            ],
            'BSFP',
            new Date(day(-10)),
            new Date(day(1)),
            'BSFP',
        );
        expect(beneficiary.admissionVisit?.formFormId).toBe('bsfp_pbwg_visit');
        expect(beneficiary.weight).toBe(50);
    });

    it('reads the criteria baked into the admission type of a child', () => {
        const [child] = eRegister(
            [
                {
                    id: 'child',
                    entityTypeName: 'Child Under 5',
                    profile: { createdAt: day(-60), values: {} },
                    visits: [
                        visit('Anthropometric visit child_U6', -60, {
                            program: 'TSFP',
                            admission_type: 'new_case_MUAC',
                        }),
                        visit('child_antropometric_followUp_tsfp_2', -5, {
                            program: 'TSFP',
                        }),
                    ],
                },
            ],
            'TSFP',
            new Date(day(-10)),
            new Date(day(1)),
            'Child Under 5',
        );
        expect(child.admissionType).toBe('new_case_MUAC');
        expect(child.admissionChoice).toBe('muac');
    });

    it('ignores an admission visit after the period', () => {
        const [beneficiary] = eRegister(
            [
                {
                    ...woman,
                    visits: [
                        ...woman.visits,
                        visit('bsfp_pbwg_visit', -2, {
                            _programme: 'BSFP',
                            admission_type: 'transfer_from_other_bsfp',
                        }),
                    ],
                },
            ],
            'BSFP',
            new Date(day(-10)),
            new Date(day(-4)),
            'BSFP',
        );
        expect(beneficiary.admissionType).toBe('new_case');
    });
});

// Like entity 3539 (QA Bangladesh): a TSFP child admitted on her
// registration and measured on the anthropometric visit; the follow ups copy
// the admission type and criteria, with the weight measured on them.
describe('Child TSFP eRegister admission outside the period', () => {
    const tsfp = { program: 'TSFP', _programme: 'TSFP' };
    const admitted = {
        admission_type: 'new_case_WHZ',
        admission_choice: 'whz',
    };
    const child = (registration: any) => ({
        id: 'child',
        entityTypeName: 'Child Under 5',
        profile: { createdAt: day(-60), values: registration },
        visits: [
            visit('wfp_coda_child_registration', -60, {
                ...registration,
                previous_weight_kgs__decimal__: '',
            }),
            visit('Anthropometric visit child_U6', -60, {
                ...tsfp,
                admission_type: 'new_case_WHZ',
                admission_criteria_yellow: 'whz',
                weight_kgs: '13.0',
                _whz_score: '13',
            }),
            visit('child_antropometric_followUp_tsfp_2', -30, {
                ...tsfp,
                ...admitted,
                weight_kgs: '14.0',
                previous_weight_kgs__decimal__: '13.0',
                _whz_score: '15',
            }),
            visit('child_antropometric_followUp_tsfp_2', -5, {
                ...tsfp,
                ...admitted,
                weight_kgs: '15.0',
                previous_weight_kgs__decimal__: '14.0',
                _whz_score: '17',
            }),
        ],
    });
    const registerOf = (entity: any, program = 'TSFP') =>
        eRegister(
            [entity],
            program,
            new Date(day(-10)),
            new Date(day(1)),
            'Child Under 5',
        )[0];

    it('shows the admission, not the copy of the follow up', () => {
        expect(
            registerOf(child({ program: 'TSFP', ...admitted })),
        ).toMatchObject({
            admissionType: 'new_case_WHZ',
            admissionChoice: 'whz',
            weight: '13.0',
            whzScore: '13',
        });
    });

    it('reads the readmission of a follow up', () => {
        const readmitted = child({ program: 'TSFP', ...admitted });
        readmitted.visits[3].values = {
            ...readmitted.visits[3].values,
            admission_type: 'relapse',
            admission_choice: 'muac',
        };
        expect(registerOf(readmitted)).toMatchObject({
            admissionType: 'relapse',
            admissionChoice: 'muac',
            weight: '14.0',
        });
    });

    it("does not read another program's registration", () => {
        const nsepVisit = visit('nsep_child_followup_visit', -5, {
            _programme: 'NSEP',
        });
        const registeredInTsfp = child({ program: 'TSFP', ...admitted });
        expect(
            registerOf({ ...registeredInTsfp, visits: [nsepVisit] }, 'NSEP'),
        ).toMatchObject({
            admissionType: undefined,
            admissionChoice: undefined,
        });
    });
});

// Like entity 5702 (QA Bangladesh): a TSFP child seen on 5 Sep, planned back
// on 19 Sep (then 3 Oct), who never came back.
describe('TSFP child still absent after the missed visit', () => {
    const at = (formFormId: string, date: string, values: any = {}) => ({
        formFormId,
        createdAt: `${date}T16:00:00.000Z`,
        values: { program: 'TSFP', ...values },
    });
    const child: any = {
        id: 'child',
        entityTypeName: 'Child Under 5',
        profile: { createdAt: '2026-07-25T15:00:00.000Z', values: {} },
        visits: [
            at('Anthropometric visit child_U6', '2026-07-25', {
                _visit_date: '2026-07-25T00:00:00.000+02:00',
                admission_type: 'new_case_WHZ',
            }),
            at('child_assistance_admission_2_u6', '2026-07-25', {
                new_next_visit__date__: '2026-08-08T00:00:00.000+02:00',
                number_of_days__int__: '14',
            }),
            ...['2026-08-08', '2026-08-22', '2026-09-05'].flatMap(
                (date, index, dates) => [
                    at('child_antropometric_followUp_tsfp_2', date, {
                        visit_date: date,
                    }),
                    at('child_assistance_follow_up_2', date, {
                        new_next_visit__date__: `${
                            dates[index + 1] ?? '2026-09-19'
                        }T00:00:00.000+02:00`,
                        number_of_days__int__: '14',
                    }),
                ],
            ),
        ],
    };
    const exitOf = (start: string, end: string) => {
        const startDate = new Date(`${start}T00:00:00`);
        const endDate = new Date(`${end}T23:59:59`);
        const [register] = eRegister(
            entitiesWithVisits([child], startDate, endDate),
            'TSFP',
            startDate,
            endDate,
            'Child Under 5',
        );
        return register?.exit_type
            ? `${register.exit_type} ${register.exitDate.slice(0, 10)}`
            : '';
    };

    it.each([
        ['on the day of the missed visit', '2026-09-19', '2026-09-19'],
        ['the day after it', '2026-09-20', '2026-09-20'],
        ['until the day before the visit after it', '2026-10-02', '2026-10-02'],
        [
            'over a period ending before the visit after it',
            '2026-09-25',
            '2026-10-01',
        ],
    ])('is absent %s', (_, start, end) => {
        expect(exitOf(start, end)).toBe('absentees 2026-09-19');
    });

    it('defaults on the day of the visit after it', () => {
        expect(exitOf('2026-10-03', '2026-10-03')).toBe(
            'defaulters 2026-10-03',
        );
    });

    it('is not counted once defaulted in an earlier period', () => {
        expect(exitOf('2026-10-10', '2026-10-10')).toBe('');
    });

    it('is not absent before the missed visit', () => {
        expect(exitOf('2026-09-18', '2026-09-18')).toBe('');
    });
});

// Like entity 6425 (QA Bangladesh): a pregnant woman admitted on 18 Nov,
// planned back on 2 Dec. The eRegister of 1-4 Dec reads her admission off
// the admission visit, though it was before the period.
describe('eRegister admission before the period', () => {
    const at = (formFormId: string, date: string, values: any = {}) => ({
        formFormId,
        createdAt: `${date}T20:30:00.000Z`,
        values,
    });
    const woman: any = {
        id: 'woman',
        entityTypeName: 'PBWG',
        profile: at('wfp_coda_pbwg_registration', '2026-11-18', {
            program: 'TSFP',
            physiology_status: 'pregnant',
            next_visit__date__: '2026-12-02',
        }),
        visits: [
            at('wfp_coda_pbwg_anthropometric', '2026-11-18', {
                programme: 'TSFP',
                visit_date: '2026-11-18T00:00:00.000+01:00',
                mother_muac: '19.5',
                weight_kgs: '55.0',
                admission_type: 'new_case',
                admission_criteria: 'muac',
            }),
            at('wfp_coda_pbwg_assistance', '2026-11-18', {
                program: 'TSFP',
                new_next_visit__date__: '2026-12-02T00:00:00.000+01:00',
            }),
        ],
    };

    it('reads the admission type, criteria and weight', () => {
        const startDate = new Date('2026-12-01T00:00:00');
        const endDate = new Date('2026-12-04T00:00:00');
        const [register]: any = eRegister(
            entitiesWithVisits([woman], startDate, endDate),
            'TSFP',
            startDate,
            endDate,
            'PBWG',
        );
        expect(register).toMatchObject({
            admissionType: 'new_case',
            admissionChoice: 'muac',
            weight: '55.0',
        });
    });
});

// Like entity 3642 (QA Bangladesh): a TSFP child meeting the discharge
// criteria on 22 Sep goes on in BSFP. The assistance of that day still plans
// a TSFP visit on 6 Oct.
describe('Child cured in TSFP', () => {
    const at = (formFormId: string, date: string, values: any = {}) => ({
        formFormId,
        createdAt: `${date}T06:00:00.000Z`,
        values: { visit_date: date, ...values },
    });
    const child: any = {
        id: 'child',
        entityTypeName: 'Child Under 5',
        profile: {
            createdAt: '2026-09-08T06:00:00.000Z',
            values: { gender: 'M', age_months: 14 },
        },
        visits: [
            at('Anthropometric visit child_U6', '2026-09-08', {
                program: 'TSFP',
                admission_type: 'new_case_MUAC',
            }),
            at('child_assistance_admission_2_u6', '2026-09-08', {
                program: 'TSFP',
                new_next_visit__date__: '2026-09-22',
                number_of_days__int__: 14,
            }),
            at('child_antropometric_followUp_tsfp_2', '2026-09-22', {
                program: 'TSFP',
                _programme: 'BSFP',
                discharge_program: 'TSFP',
                discharge_note__int__: 1,
            }),
            at('child_assistance_follow_up_2', '2026-09-22', {
                program: 'TSFP',
                new_next_visit__date__: '2026-10-06',
                number_of_days__int__: 14,
            }),
        ],
    };
    const total = (row: any): number =>
        Object.entries(row ?? {})
            .filter(([key]) => !['key', 'label'].includes(key))
            .flatMap(([, value]) => [value].flat(2))
            .reduce((sum: number, value: any) => sum + (+value || 0), 0);
    const reports = (program: string, start: string, end: string) => {
        const startDate = new Date(`${start}T00:00:00`);
        const endDate = new Date(`${end}T00:00:00`);
        const entities = entitiesWithVisits([child], startDate, endDate);
        const [register]: any = eRegister(
            entities,
            program,
            startDate,
            endDate,
            'Child Under 5',
        );
        return {
            cured: total(
                categoryWithData(
                    entities,
                    program,
                    'Discharges',
                    startDate,
                    endDate,
                    'Child Under 5',
                ).find((row: any) => row.key === 'cured'),
            ),
            eRegister: register?.exit_type
                ? `${register.exit_type} ${register.exitDate}`
                : '',
            followUp: agregatedBeneficiaryFolloWup(
                program,
                entities,
                startDate,
                endDate,
                'Child Under 5',
            ).map((row: any) => row.status),
        };
    };

    it('is cured in TSFP on the day of the discharge', () => {
        expect(reports('TSFP', '2026-09-01', '2026-09-30')).toEqual({
            cured: 1,
            eRegister: 'cured 2026-09-22',
            followUp: [],
        });
    });

    it('is not cured in BSFP, the programme she goes on in', () => {
        expect(reports('BSFP', '2026-09-01', '2026-09-30')).toMatchObject({
            cured: 0,
            eRegister: '',
        });
    });

    it('is neither cured again nor a defaulter in TSFP the month after', () => {
        expect(reports('TSFP', '2026-10-01', '2026-10-31')).toEqual({
            cured: 0,
            eRegister: '',
            followUp: [],
        });
    });
});

// Modelled on QA entity 6797: the child TSFP follow-up (82) gives the exit
// reason in `reasons_not_continuing`, not `reason_not_continue`.
describe('Child dismissed due to cheating in TSFP', () => {
    const at = (formFormId: string, date: string, values: any = {}) => ({
        formFormId,
        createdAt: `${date}T06:00:00.000Z`,
        values: { visit_date: date, ...values },
    });
    const child: any = {
        id: 'child',
        entityTypeName: 'Child Under 5',
        profile: {
            createdAt: '2026-11-21T06:00:00.000Z',
            values: { gender: 'M', age_months: 14 },
        },
        visits: [
            at('Anthropometric visit child_U6', '2026-11-21', {
                program: 'TSFP',
                admission_type: 'new_case_MUAC',
            }),
            at('child_assistance_admission_2_u6', '2026-11-21', {
                program: 'TSFP',
                new_next_visit__date__: '2026-12-05',
                number_of_days__int__: 14,
            }),
            at('child_antropometric_followUp_tsfp_2', '2026-12-07', {
                program: 'TSFP',
                _programme: 'NONE',
                _new_is_exiting: '1',
                reasons_not_continuing: 'dismissedduetocheating',
            }),
        ],
    };
    const reports = (start: string, end: string) => {
        const startDate = new Date(`${start}T00:00:00`);
        const endDate = new Date(`${end}T00:00:00`);
        const entities = entitiesWithVisits([child], startDate, endDate);
        const [register]: any = eRegister(
            entities,
            'TSFP',
            startDate,
            endDate,
            'Child Under 5',
        );
        const [, dismissed]: any = categoryWithData(
            entities,
            'TSFP',
            'Other Exits',
            startDate,
            endDate,
            'Child Under 5',
        );
        return {
            dismissed: Object.entries(dismissed ?? {})
                .filter(([key]) => !['key', 'label'].includes(key))
                .flatMap(([, value]) => [value].flat(2))
                .reduce((sum: number, value: any) => sum + (+value || 0), 0),
            eRegister: register?.exit_type
                ? `${register.exit_type} ${register.exitDate}`
                : '',
        };
    };

    it.each([
        ['2026-12-07', '2026-12-07'],
        ['2026-12-01', '2026-12-08'],
    ])('is dismissed due to cheating from %s to %s', (start, end) => {
        expect(reports(start, end)).toEqual({
            dismissed: 1,
            eRegister: 'dismissalduetocheating 2026-12-07',
        });
    });
});

describe('BSFP PBWG discharges', () => {
    // A breastfeeding woman whose child is no longer alive at her follow up
    // (form 105): she leaves without being asked why.
    const woman: any = {
        id: 'woman',
        entityTypeName: 'PBWG',
        profile: {
            createdAt: day(-30),
            values: { physiology_status: 'breastfeeding', age__int__: 25 },
        },
        visits: [
            visit('bsfp_pbwg_visit', -30, {
                _programme: 'BSFP',
                admission_type: 'new_case',
                status_of_woman: 'breastfeeding',
            }),
            visit('bsfp_pbwg_followup_visit', -5, {
                _programme: 'NONE',
                status_of_woman: 'breastfeeding',
                child_alive: '0',
                _new_pbwg_status: 'exited_child_death',
            }),
        ],
    };

    it('counts her in the child death row, not in other', () => {
        const startDate = new Date(day(-10));
        const endDate = new Date(day(1));
        const rows = Object.fromEntries(
            categoryWithData(
                entitiesWithVisits([woman], startDate, endDate),
                'BSFP',
                'Discharges',
                startDate,
                endDate,
                'PBWG',
                bangladesh.bsfpPbwgAdmissionTypesByCategory,
            ).map((row: any) => [row.key, row.over19]),
        );
        expect(Object.keys(rows)).toEqual([
            'cured',
            'transferred_out',
            'dismissed_due_to_cheating',
            'voluntary',
            'other',
            'exited_child_death',
        ]);
        expect(rows.exited_child_death).toEqual([0, 1]);
        expect(rows.other).toEqual([0, 0]);
    });
});
