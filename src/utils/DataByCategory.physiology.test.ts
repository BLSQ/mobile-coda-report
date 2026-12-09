import { physiologyStatusOf } from './DataByCategory';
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
