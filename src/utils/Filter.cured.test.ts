import { visitsDataCured } from './Filter';

const entity = (id: string, ...values: any[]) =>
    ({ id, visits: values.map(value => ({ values: value })) } as any);

describe('visitsDataCured', () => {
    it('keeps the visits with cured__bool__ true or _cured "1"', () => {
        const cured = visitsDataCured([
            entity('bool', { cured__bool__: true }),
            entity('string', { _cured: '1' }),
            entity('number', { _cured: 1 }),
            entity('both', { cured__bool__: true, _cured: '1' }, {}),
            entity('not', { cured__bool__: false, _cured: '0' }, {}),
        ]);
        expect(cured.map(row => [row.id, row.visitsNumber])).toEqual([
            ['bool', 1],
            ['string', 1],
            ['number', 1],
            ['both', 1],
        ]);
    });
});

// The forms of QA Bangladesh, as the entities 3642 (Child TSFP), 6595
// (NSEP), 6596 (BSFP PBWG), 3541 and 6424 (PBWG TSFP) record them.
describe('visitsDataCured in a program', () => {
    const visit = (formFormId: string, values: any) => ({ formFormId, values });
    const curedIn = (program: string, ...visits: any[]) =>
        visitsDataCured([{ id: 'one', visits } as any], program).length;

    // TSFP's follow-up meets the discharge criteria: the child goes on in BSFP.
    const tsfpChild = visit('child_antropometric_followUp_tsfp_2', {
        program: 'TSFP',
        _programme: 'BSFP',
        discharge_program: 'TSFP',
        discharge_note__int__: 1,
    });

    it('counts the child discharged from TSFP in TSFP, not in BSFP', () => {
        expect(curedIn('TSFP', tsfpChild)).toBe(1);
        expect(curedIn('BSFP', tsfpChild)).toBe(0);
    });

    it('counts the cure of a follow-up only naming the next programme, NONE', () => {
        const nsep = visit('nsep_child_followup_visit', {
            _programme: 'NONE',
            _cured: '1',
        });
        const bsfpWoman = visit('bsfp_pbwg_followup_visit', {
            _programme: 'NONE',
            _cured: '1',
        });
        expect(curedIn('NSEP', nsep)).toBe(1);
        expect(curedIn('TSFP', nsep)).toBe(0);
        expect(curedIn('BSFP', bsfpWoman)).toBe(1);
    });

    it('does not count the _cured of a woman going on in TSFP', () => {
        const goingOn = visit('wfp_coda_pbwg_followup_anthro', {
            program: 'TSFP',
            programme: 'TSFP',
            _cured: '1',
            _new_is_exiting: '0',
        });
        const leaving = visit('wfp_coda_pbwg_followup_anthro', {
            program: 'TSFP',
            programme: 'NONE',
            _cured: '1',
            _new_is_exiting: '1',
        });
        expect(curedIn('TSFP', goingOn)).toBe(0);
        expect(curedIn('TSFP', leaving)).toBe(1);
    });

    it('does not count the cure the readmission copies', () => {
        const readmission = visit('wfp_coda_pbwg_anthropometric', {
            programme: 'TSFP',
            cured__bool__: true,
            admission_type: 'relapse',
            _new_is_exiting: '0',
        });
        expect(curedIn('TSFP', readmission)).toBe(0);
    });
});
