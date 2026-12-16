import { physiologyStatusOf, eRegister } from './DataByCategory';
import { exitReasonOf } from './Filter';
import { entitiesWithVisits, dataCategory } from './DataFilter';

jest.mock('../config/country', () => ({
    ...jest.requireActual('../config/country'),
    countryConfig: jest.requireActual('../config/country/bangladesh').default,
}));

// Modelled on QA entity 6423: admitted pregnant, still pregnant at her
// first follow up, breastfeeding when she exits. The profile the app hands
// the report still says pregnant: it isn't refreshed when a visit changes it.
const at = (formFormId: string, date: string, values: any) => ({
    formFormId,
    createdAt: `${date}T06:00:00.000Z`,
    values: { visit_date: date, program: 'TSFP', ...values },
});
const woman: any = {
    id: 'woman',
    entityTypeName: 'PBWG',
    profile: {
        createdAt: '2026-11-18T06:00:00.000Z',
        values: { physiology_status: 'pregnant', age__int__: 25 },
    },
    visits: [
        at('wfp_coda_pbwg_anthropometric', '2026-11-18', {
            pregnant: 'yes',
            programme: 'TSFP',
            admission_type: 'new_case',
            admission_criteria: 'muac',
        }),
        at('wfp_coda_medical_visit_PBWG', '2026-11-18', { is_pregnant: 'yes' }),
        at('wfp_coda_pbwg_followup_anthro', '2026-12-03', {
            programme: 'TSFP',
            is_pregnant: 'yes',
            are_you_pregnant: 'yes',
            physiological_status: 'pregnant',
        }),
        at('wfp_coda_pbwg_followup_anthro', '2026-12-31', {
            programme: 'NONE',
            _new_is_exiting: '1',
            // A copy of her profile's, unlike are_you_pregnant.
            is_pregnant: 'yes',
            are_you_pregnant: 'no',
            physiological_status: 'breastfeeding',
            _cal_reasons_for_not_continuing: 'Other',
        }),
    ],
};

const inPeriod = (start: string, end: string) => {
    const startDate = new Date(`${start}T00:00:00`);
    const endDate = new Date(`${end}T00:00:00`);
    return {
        startDate,
        endDate,
        entities: entitiesWithVisits([woman], startDate, endDate),
    };
};

describe('physiologyStatusOf', () => {
    it.each([
        ['2026-11-01', '2026-11-30', 'pregnant'],
        ['2026-12-01', '2026-12-08', 'pregnant'],
        ['2026-12-01', '2026-12-31', 'breastfeeding'],
    ])('from %s to %s is %s', (start, end, status) => {
        const [entity] = inPeriod(start, end).entities;
        expect(physiologyStatusOf(entity)).toBe(status);
    });

    it('reads her visits up to the end of the period when given', () => {
        // Listed in January for a visit planned in it, after her exit.
        const { entities, endDate } = inPeriod('2027-01-01', '2027-01-31');
        expect(physiologyStatusOf(entities[0], endDate)).toBe('breastfeeding');
    });

    it('reads the yes/no questions when no status is named', () => {
        const visit = (values: any) => ({ visits: [{ values }] });
        expect(physiologyStatusOf(visit({ pregnant: 'no' }))).toBe(
            'breastfeeding',
        );
        expect(physiologyStatusOf(visit({ is_pregnant: 'yes' }))).toBe(
            'pregnant',
        );
        expect(
            physiologyStatusOf(visit({ status_of_woman: 'breastfeeding' })),
        ).toBe('breastfeeding');
    });

    it('is the profile one when no visit records it', () => {
        expect(
            physiologyStatusOf({
                profile: { values: { physiology_status: 'pregnant' } },
                visits: [{ values: {} }],
            }),
        ).toBe('pregnant');
    });
});

describe('the PBWG main report', () => {
    // [pregnant, breastfeeding] over 19 of each row with a count.
    const counts = (start: string, end: string) => {
        const { entities, startDate, endDate } = inPeriod(start, end);
        return Object.fromEntries(
            dataCategory(entities, 'TSFP', startDate, endDate, 'PBWG')
                .flatMap(({ category, rows }: any) =>
                    (rows ?? []).map((row: any) => [
                        `${category}/${row.status}`,
                        row.over19,
                    ]),
                )
                .filter(([, over19]: any) => over19.some(Boolean)),
        );
    };

    it('counts her admission as pregnant and her exit as breastfeeding', () => {
        expect(counts('2026-11-01', '2026-12-31')).toMatchObject({
            'New admissions/New admissions': [1, 0],
            'Follow Ups/Followed up beneficiaries': [0, 1],
            'Other Exits/Other Exits': [0, 1],
        });
    });

    it('counts her as pregnant before she gives birth', () => {
        expect(counts('2026-12-01', '2026-12-08')).toEqual({
            'Follow Ups/Followed up beneficiaries': [1, 0],
            'Total/Total': [1, 0],
        });
    });
});

// Modelled on QA entity 6423's real exit: the same woman, but her pregnancy
// ends with a child not alive. The form doesn't ask why she leaves, and
// records it as her status (_new_pbwg_status).
const childDied: any = {
    ...woman,
    id: 'child-died',
    visits: woman.visits.map((visit: any, index: number) =>
        index === woman.visits.length - 1
            ? {
                  ...visit,
                  values: {
                      ...visit.values,
                      child_alive: 'no',
                      _new_pbwg_status: 'exited_child_death',
                  },
              }
            : visit,
    ),
};
// Modelled on QA entity 7068: her child is born alive, she is followed up
// as breastfeeding, then her child dies.
const [, , , pregnantExit] = woman.visits;
const bornThenDied: any = {
    ...woman,
    id: 'born-then-died',
    visits: [
        ...woman.visits.slice(0, 3),
        at('wfp_coda_pbwg_followup_anthro', '2026-12-17', {
            ...pregnantExit.values,
            programme: 'TSFP',
            _new_is_exiting: '0',
            child_alive: 'yes',
            _new_pbwg_status: 'breastfeeding',
            _cal_reasons_for_not_continuing: 'Other',
        }),
        at('wfp_coda_pbwg_luctating_followup_anthro', '2026-12-31', {
            programme: 'NONE',
            _new_is_exiting: '1',
            child_alive: 'no',
            _new_pbwg_status: 'exited_child_death',
        }),
    ],
};
const childDiedInPeriod = (
    start: string,
    end: string,
    entity: any = childDied,
) => {
    const startDate = new Date(`${start}T00:00:00`);
    const endDate = new Date(`${end}T00:00:00`);
    return {
        startDate,
        endDate,
        entities: entitiesWithVisits([entity], startDate, endDate),
    };
};
// The rows of the PBWG main report with a count, [pregnant, breastfeeding]
// over 19.
const mainRows = (start: string, end: string, entity: any = childDied) => {
    const { entities, startDate, endDate } = childDiedInPeriod(
        start,
        end,
        entity,
    );
    return Object.fromEntries(
        dataCategory(entities, 'TSFP', startDate, endDate, 'PBWG')
            .flatMap(({ category, rows }: any) =>
                (rows ?? []).map((row: any) => [
                    `${category}/${row.key}`,
                    row.over19,
                ]),
            )
            .filter(([, over19]: any) => over19.some(Boolean)),
    );
};

describe('a woman whose child is no longer alive', () => {
    it.each([
        [
            'the status her follow up records',
            {
                child_alive: 'no',
                _new_is_exiting: '1',
                _new_pbwg_status: 'exited_child_death',
                _cal_reasons_for_not_continuing: 'Other',
            },
        ],
        [
            // QA visit 30642, made before the forms recorded her status.
            'the child_alive answer of an older follow up',
            {
                child_alive: 'no',
                _new_is_exiting: '1',
                _cal_reasons_for_not_continuing: 'Other',
            },
        ],
        [
            'the child_alive answer of the BSFP follow up',
            {
                status_of_woman: 'breastfeeding',
                child_alive: '0',
                _programme: 'NONE',
            },
        ],
    ])('leaves for it, read from %s', (_, values) => {
        expect(exitReasonOf(values)).toBe('exited_child_death');
    });

    it('does not leave while her child is alive', () => {
        expect(
            exitReasonOf({
                child_alive: 'yes',
                _new_is_exiting: '0',
                _new_pbwg_status: 'breastfeeding',
                _cal_reasons_for_not_continuing: 'Other',
            }),
        ).toBe('');
    });

    it('leaves for the reason given on any other exit', () => {
        expect(
            exitReasonOf({
                child_alive: 'yes',
                _new_is_exiting: '1',
                _new_pbwg_status: 'exited_other',
                continuing_at_facility: 'no',
                reason_for_not_continuing: 'transferred_out',
                _cal_reasons_for_not_continuing: 'Transferred out',
            }),
        ).toBe('transferredout');
    });

    it('is still pregnant when her pregnancy ended with a child not alive', () => {
        const { entities, endDate } = childDiedInPeriod(
            '2026-10-01',
            '2026-12-31',
        );
        // Listed in the E-Register's pregnant section.
        expect(physiologyStatusOf(entities[0], endDate)).toBe('pregnant');
        expect(physiologyStatusOf(entities[0])).toBe('pregnant');
    });

    it('is breastfeeding when her child died after it was born', () => {
        const { entities, endDate } = childDiedInPeriod(
            '2026-10-01',
            '2026-12-31',
            bornThenDied,
        );
        expect(physiologyStatusOf(entities[0], endDate)).toBe('breastfeeding');
    });

    it('keeps the status of her visits before the period', () => {
        // Her exit is the only visit of the period.
        const { entities, endDate } = childDiedInPeriod(
            '2026-12-20',
            '2026-12-31',
        );
        expect(physiologyStatusOf(entities[0], endDate)).toBe('pregnant');
        expect(physiologyStatusOf(entities[0])).toBe('pregnant');
    });

    it('is an exit of its own in the main report, not a death', () => {
        const rows = mainRows('2026-10-01', '2026-12-31');
        expect(rows).toMatchObject({
            'Other Exits/exited_child_death': [1, 0],
        });
        expect(rows['Other Exits/other']).toBeUndefined();
        expect(rows['Discharges/death']).toBeUndefined();
    });

    it('counts the exit as breastfeeding when her child was born alive', () => {
        expect(
            mainRows('2026-10-01', '2026-12-31', bornThenDied),
        ).toMatchObject({ 'Other Exits/exited_child_death': [0, 1] });
    });

    it('is a child death exit in the E-Register', () => {
        const { entities, startDate, endDate } = childDiedInPeriod(
            '2026-10-01',
            '2026-12-31',
        );
        const [register] = eRegister(
            entities,
            'TSFP',
            startDate,
            endDate,
            'PBWG',
        );
        expect(register?.exit_type).toBe('exited_child_death');
    });
});

describe('a visit on which the woman continues', () => {
    it('gives no exit reason though its label says Other', () => {
        expect(
            exitReasonOf({
                programme: 'TSFP',
                _new_is_exiting: '0',
                continuing_at_facility: 'yes',
                _cal_reasons_for_not_continuing: 'Other',
            }),
        ).toBe('');
    });
});
