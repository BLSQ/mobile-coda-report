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
