import { packagingOf } from './FoodPackaging';

describe('packagingOf', () => {
    it.each([
        ['rusf', '', '100 g', '150 sachets'],
        ['rutf', '', '92 g', '150 sachets'],
        ['lns_mq', '', '50 g', '300 sachets'],
        ['lns_sq', '', '20 g', '546 sachets'],
        ['wsbp', '15', '1,500 g', '10 packets'],
        ['wsb', '18', '1,500 g', '12 packets'],
        ['wsbp', '13.5', '1,500 g', '9 packets'],
    ])(
        'packs %s (box size %s) in %s units, %s a carton',
        (commodity, boxSize, unitWeight, unitsPerCarton) => {
            expect(packagingOf(commodity, boxSize)).toEqual({
                unitWeight,
                unitsPerCarton,
            });
        },
    );

    it('has none for oil nor Super Cereal without its box size', () => {
        const none = { unitWeight: '', unitsPerCarton: '' };
        expect(packagingOf('oil', '')).toEqual(none);
        expect(packagingOf('wsbp', '')).toEqual(none);
    });
});
